import { serve } from "https://deno.land/std@0.190.0/http/server.ts";
import Stripe from "https://esm.sh/stripe@12.9.0?target=deno";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.24.0";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

function resolveTierFromPriceId(priceId: string): string {
  const priceLower = priceId.toLowerCase();
  if (priceLower.includes("pro_plus") || priceLower.includes("pro-plus") || priceLower.includes("band_pro_plus")) {
    return "touring_pro_plus";
  }
  if (priceLower.includes("touring_pro") || priceLower.includes("band_pro")) {
    return "touring_pro";
  }
  if (priceLower.includes("enterprise") || priceLower.includes("circuit")) {
    return "enterprise_network";
  }
  if (priceLower.includes("power") || priceLower.includes("regional")) {
    return "regional_talent_buyer";
  }
  if (priceLower.includes("local_booking")) {
    return "local_booking_agent";
  }
  return "touring_pro";
}

serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  const stripeSecret = Deno.env.get("STRIPE_SECRET_KEY") || Deno.env.get("stripe_secret_key") || "";
  const webhookSecret = Deno.env.get("STRIPE_WEBHOOK_SECRET") || Deno.env.get("stripe_webhook_secret") || "";
  const supabaseUrl = Deno.env.get("SUPABASE_URL") || "";
  const supabaseServiceKey =
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || Deno.env.get("SUPABASE_ANON_KEY") || "";

  if (!stripeSecret || !webhookSecret) {
    return new Response(
      JSON.stringify({ error: "Stripe webhook secrets are not configured." }),
      { status: 503, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  }

  const stripe = new Stripe(stripeSecret, {
    apiVersion: "2022-11-15",
    httpClient: Stripe.createFetchHttpClient(),
  });
  const cryptoProvider = Stripe.createSubtleCryptoProvider();
  const supabase = createClient(supabaseUrl, supabaseServiceKey);

  const signature = req.headers.get("stripe-signature") || req.headers.get("Stripe-Signature");
  if (!signature) {
    return new Response(JSON.stringify({ error: "Missing stripe-signature header" }), {
      status: 400,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }

  const body = await req.text();
  let event: Stripe.Event;
  try {
    event = await stripe.webhooks.constructEventAsync(
      body,
      signature,
      webhookSecret,
      undefined,
      cryptoProvider
    );
  } catch (err: any) {
    return new Response(JSON.stringify({ error: `Webhook signature verification failed: ${err.message}` }), {
      status: 400,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }

  // Persistent deduplication via public.stripe_webhook_events
  const { data: existingEvt } = await supabase
    .from("stripe_webhook_events")
    .select("event_id")
    .eq("event_id", event.id)
    .maybeSingle();

  if (existingEvt) {
    return new Response(JSON.stringify({ received: true, duplicate: true }), {
      status: 200,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }

  await supabase.from("stripe_webhook_events").insert({
    event_id: event.id,
    event_type: event.type,
    payload: { id: event.id, type: event.type },
    processed_at: new Date().toISOString(),
  });

  try {
    switch (event.type) {
      case "account.updated": {
        const account = event.data.object as Stripe.Account;
        const patch = {
          stripe_charges_enabled: Boolean(account.charges_enabled),
          stripe_payouts_enabled: Boolean(account.payouts_enabled),
          stripe_details_submitted: Boolean(account.details_submitted),
          updated_at: new Date().toISOString(),
        };
        for (const table of ["profiles", "bands", "promoters", "labels", "creatives"]) {
          await supabase.from(table).update(patch).eq("stripe_account_id", account.id);
        }
        break;
      }

      case "checkout.session.completed": {
        const session = event.data.object as Stripe.Checkout.Session;
        const metadata = session.metadata || {};
        if (metadata.orderId) {
          await supabase
            .from("orders")
            .update({
              status: "paid",
              stripe_session_id: session.id,
              payment_intent_id:
                typeof session.payment_intent === "string" ? session.payment_intent : null,
              updated_at: new Date().toISOString(),
            })
            .eq("id", metadata.orderId);

          await supabase
            .from("payout_ledger_entries")
            .update({
              payout_status: "clearing",
              stripe_payment_intent_id:
                typeof session.payment_intent === "string" ? session.payment_intent : null,
              unlocks_at: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString(),
              updated_at: new Date().toISOString(),
            })
            .eq("order_id", metadata.orderId)
            .in("payout_status", ["pending", "pending_confirmation"]);
        }
        if (metadata.userId && metadata.tierId) {
          await supabase
            .from("profiles")
            .update({
              subscription_status: "active",
              subscription_tier: metadata.tierId,
              stripe_customer_id:
                typeof session.customer === "string" ? session.customer : undefined,
              updated_at: new Date().toISOString(),
            })
            .eq("id", metadata.userId);
        }
        break;
      }

      case "payment_intent.succeeded": {
        const pi = event.data.object as Stripe.PaymentIntent;
        const contractId = pi.metadata?.contractId;
        if (contractId) {
          await supabase
            .from("creative_contracts_v1")
            .update({ status: "escrow_funded", updated_at: new Date().toISOString() })
            .eq("id", contractId);
        }
        if (pi.metadata?.orderId) {
          await supabase
            .from("orders")
            .update({
              status: "paid",
              payment_intent_id: pi.id,
              updated_at: new Date().toISOString(),
            })
            .eq("id", pi.metadata.orderId);
        }
        break;
      }

      case "invoice.paid": {
        const invoice = event.data.object as Stripe.Invoice;
        const customerId = typeof invoice.customer === "string" ? invoice.customer : "";
        if (!customerId) break;
        const priceId = invoice.lines?.data?.[0]?.price?.id || "";
        const targetTier = resolveTierFromPriceId(priceId);
        await supabase
          .from("profiles")
          .update({
            subscription_status: "active",
            subscription_tier: targetTier,
            updated_at: new Date().toISOString(),
          })
          .eq("stripe_customer_id", customerId);
        break;
      }

      case "customer.subscription.updated": {
        const subscription = event.data.object as Stripe.Subscription;
        const customerId = typeof subscription.customer === "string" ? subscription.customer : "";
        if (!customerId) break;
        const priceId = subscription.items?.data?.[0]?.price?.id || "";
        const targetTier = subscription.metadata?.tierId || resolveTierFromPriceId(priceId);
        await supabase
          .from("profiles")
          .update({
            subscription_status: subscription.status || "active",
            subscription_tier: targetTier,
            updated_at: new Date().toISOString(),
          })
          .eq("stripe_customer_id", customerId);
        break;
      }

      case "customer.subscription.deleted": {
        const subscription = event.data.object as Stripe.Subscription;
        const customerId = typeof subscription.customer === "string" ? subscription.customer : "";
        if (!customerId) break;
        await supabase
          .from("profiles")
          .update({
            subscription_status: "canceled",
            subscription_tier: "free",
            updated_at: new Date().toISOString(),
          })
          .eq("stripe_customer_id", customerId);
        break;
      }

      case "transfer.created": {
        const transfer = event.data.object as Stripe.Transfer;
        if (transfer.metadata?.ledgerEntryId) {
          await supabase
            .from("payout_ledger_entries")
            .update({
              payout_status: "paid",
              stripe_transfer_id: transfer.id,
              paid_at: new Date().toISOString(),
              paid_out_at: new Date().toISOString(),
              updated_at: new Date().toISOString(),
            })
            .eq("id", transfer.metadata.ledgerEntryId);
        }
        break;
      }

      case "payout.paid": {
        const payout = event.data.object as Stripe.Payout;
        if (payout.metadata?.ledgerEntryId) {
          await supabase
            .from("payout_ledger_entries")
            .update({
              payout_status: "paid",
              paid_at: new Date().toISOString(),
              paid_out_at: new Date().toISOString(),
              updated_at: new Date().toISOString(),
            })
            .eq("id", payout.metadata.ledgerEntryId);
        }
        break;
      }

      case "charge.dispute.created": {
        const dispute = event.data.object as Stripe.Dispute;
        const piId = typeof dispute.payment_intent === "string" ? dispute.payment_intent : "";
        if (piId) {
          await supabase
            .from("orders")
            .update({ status: "disputed", updated_at: new Date().toISOString() })
            .eq("payment_intent_id", piId);
          await supabase
            .from("payout_ledger_entries")
            .update({ payout_status: "disputed", updated_at: new Date().toISOString() })
            .eq("stripe_payment_intent_id", piId);
        }
        break;
      }

      case "charge.refunded": {
        const charge = event.data.object as Stripe.Charge;
        const piId = typeof charge.payment_intent === "string" ? charge.payment_intent : "";
        if (piId) {
          await supabase
            .from("orders")
            .update({ status: "refunded", updated_at: new Date().toISOString() })
            .eq("payment_intent_id", piId);
          await supabase
            .from("payout_ledger_entries")
            .update({ payout_status: "refunded", updated_at: new Date().toISOString() })
            .eq("stripe_payment_intent_id", piId);
        }
        break;
      }

      default:
        break;
    }
  } catch (handlerError: any) {
    console.error(`[WEBHOOK HANDLER EXCEPTION] ${handlerError.message}`);
  }

  return new Response(JSON.stringify({ received: true }), {
    status: 200,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
});
