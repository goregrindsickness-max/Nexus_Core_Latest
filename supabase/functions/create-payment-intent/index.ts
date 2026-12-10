import { serve } from "https://deno.land/std@0.190.0/http/server.ts";
import Stripe from "https://esm.sh/stripe@12.9.0?target=deno";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.24.0";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const PLATFORM_PAYOUT_FEE_RATE = 0.0777;

serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  try {
    const authHeader = req.headers.get("authorization") || req.headers.get("Authorization") || "";
    const token = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";
    if (!token) {
      return new Response(
        JSON.stringify({ error: "Authorization bearer token is required" }),
        { headers: { ...corsHeaders, "Content-Type": "application/json" }, status: 401 }
      );
    }

    const supabaseUrl = Deno.env.get("SUPABASE_URL") || "";
    const supabaseServiceKey =
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || Deno.env.get("SUPABASE_ANON_KEY") || "";
    if (supabaseUrl && supabaseServiceKey) {
      const supabaseClient = createClient(supabaseUrl, supabaseServiceKey);
      const { data: userData, error: authErr } = await supabaseClient.auth.getUser(token);
      if (authErr || !userData?.user?.id) {
        return new Response(
          JSON.stringify({ error: "Invalid or expired authentication token" }),
          { headers: { ...corsHeaders, "Content-Type": "application/json" }, status: 401 }
        );
      }
    }

    const stripeSecret = Deno.env.get("STRIPE_SECRET_KEY") || "";
    if (!stripeSecret) {
      return new Response(
        JSON.stringify({ error: "Stripe is not configured on this edge environment." }),
        { headers: { ...corsHeaders, "Content-Type": "application/json" }, status: 503 }
      );
    }

    const body = await req.json();
    const amount = Number(body.amount);
    const currency = String(body.currency || "usd").toLowerCase();
    const stripeAccountId = body.stripeAccountId || body.destinationAccountId || "";
    const transferGroup = body.transferGroup || body.transfer_group || undefined;
    const metadata = body.metadata && typeof body.metadata === "object" ? body.metadata : {};

    if (!Number.isFinite(amount) || amount <= 0) {
      return new Response(
        JSON.stringify({ error: "A positive payment amount is required." }),
        { headers: { ...corsHeaders, "Content-Type": "application/json" }, status: 400 }
      );
    }

    const stripe = new Stripe(stripeSecret, {
      apiVersion: "2022-11-15",
      httpClient: Stripe.createFetchHttpClient(),
    });

    const amountCents = Math.round(amount * 100);
    const platformFeeCents = Math.round(amountCents * PLATFORM_PAYOUT_FEE_RATE);

    const intentParams: Stripe.PaymentIntentCreateParams = {
      amount: amountCents,
      currency,
      automatic_payment_methods: { enabled: true },
      metadata: {
        ...metadata,
        platformFeeCents: String(platformFeeCents),
        platformFeeRate: String(PLATFORM_PAYOUT_FEE_RATE),
      },
    };

    if (transferGroup) {
      intentParams.transfer_group = String(transferGroup);
    }

    if (typeof stripeAccountId === "string" && stripeAccountId.startsWith("acct_")) {
      intentParams.application_fee_amount = platformFeeCents;
      intentParams.transfer_data = { destination: stripeAccountId };
    }

    const paymentIntent = await stripe.paymentIntents.create(intentParams);

    return new Response(
      JSON.stringify({
        clientSecret: paymentIntent.client_secret,
        paymentIntentId: paymentIntent.id,
        amountCents,
        platformFeeCents,
        netPayoutCents: amountCents - platformFeeCents,
      }),
      {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
        status: 200,
      }
    );
  } catch (error: any) {
    return new Response(JSON.stringify({ error: error.message || "PaymentIntent creation failed" }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
      status: 400,
    });
  }
});
