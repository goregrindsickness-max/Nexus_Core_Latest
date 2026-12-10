import { serve } from "https://deno.land/std@0.190.0/http/server.ts";
import Stripe from "https://esm.sh/stripe@12.9.0?target=deno";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.24.0";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const ENTITY_TABLE_MAP: Record<string, { table: string; ownerCols: string[] }> = {
  profile: { table: "profiles", ownerCols: ["id"] },
  band: { table: "bands", ownerCols: ["owner_id", "user_id", "admin_id", "created_by"] },
  promoter: { table: "promoters", ownerCols: ["profile_id", "user_id", "owner_id", "id"] },
  label: { table: "labels", ownerCols: ["owner_id", "user_id", "profile_id", "id"] },
  creative: { table: "creatives", ownerCols: ["profile_id", "user_id", "owner_id", "id"] },
};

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
    const supabaseAdmin =
      supabaseUrl && supabaseServiceKey ? createClient(supabaseUrl, supabaseServiceKey) : null;

    let authenticatedUserId = "";
    if (supabaseAdmin) {
      const { data: userData, error: authErr } = await supabaseAdmin.auth.getUser(token);
      if (authErr || !userData?.user?.id) {
        return new Response(
          JSON.stringify({ error: "Invalid or expired authentication token" }),
          { headers: { ...corsHeaders, "Content-Type": "application/json" }, status: 401 }
        );
      }
      authenticatedUserId = userData.user.id;
    }

    const stripeSecret = Deno.env.get("STRIPE_SECRET_KEY") || "";
    if (!stripeSecret) {
      return new Response(
        JSON.stringify({
          error: "Stripe Connect is not configured on this edge environment (missing STRIPE_SECRET_KEY).",
        }),
        { headers: { ...corsHeaders, "Content-Type": "application/json" }, status: 503 }
      );
    }

    const body = await req.json();
    const userId = authenticatedUserId || body.userId || body.user_id || "";
    const email = body.email || undefined;
    const country = body.country || "US";
    const businessType = body.businessType || body.business_type || "individual";
    const entityType = String(body.entityType || body.entity_type || "profile").toLowerCase();
    const entityId = String(body.entityId || body.entity_id || userId || "");
    const existingAccountId = body.accountId || body.account_id || body.existingAccountId || "";
    const returnUrl = body.returnUrl || body.return_url;
    const refreshUrl = body.refreshUrl || body.refresh_url;

    const appOrigin = returnUrl ? new URL(returnUrl).origin : "https://localhost:3000";
    const finalReturnUrl =
      returnUrl ||
      `${appOrigin}/?stripe_connect=return&entity_type=${encodeURIComponent(entityType)}&entity_id=${encodeURIComponent(entityId)}`;
    const finalRefreshUrl =
      refreshUrl ||
      `${appOrigin}/?stripe_connect=refresh&entity_type=${encodeURIComponent(entityType)}&entity_id=${encodeURIComponent(entityId)}`;

    const stripe = new Stripe(stripeSecret, {
      apiVersion: "2022-11-15",
      httpClient: Stripe.createFetchHttpClient(),
    });

    let targetAccountId = typeof existingAccountId === "string" ? existingAccountId : "";

    if (!targetAccountId || !targetAccountId.startsWith("acct_")) {
      const account = await stripe.accounts.create({
        type: "express",
        country,
        email,
        capabilities: {
          card_payments: { requested: true },
          transfers: { requested: true },
        },
        business_type: businessType === "company" ? "company" : "individual",
        metadata: {
          userId,
          entityType,
          entityId,
          platform: "nexus_core",
        },
      });
      targetAccountId = account.id;
    }

    // Persist stripe_account_id onto the target entity table when service client is available
    if (supabaseAdmin && entityId && ENTITY_TABLE_MAP[entityType]) {
      const mapping = ENTITY_TABLE_MAP[entityType];
      const { data: row } = await supabaseAdmin
        .from(mapping.table)
        .select("*")
        .eq("id", entityId)
        .maybeSingle();

      if (row) {
        const isOwner =
          !authenticatedUserId ||
          row.id === authenticatedUserId ||
          mapping.ownerCols.some((col) => row[col] === authenticatedUserId);
        if (isOwner) {
          await supabaseAdmin
            .from(mapping.table)
            .update({
              stripe_account_id: targetAccountId,
              payout_method: "stripe",
              updated_at: new Date().toISOString(),
            })
            .eq("id", entityId);
        }
      }
    }

    const sep = finalReturnUrl.includes("?") ? "&" : "?";
    const accountLink = await stripe.accountLinks.create({
      account: targetAccountId,
      refresh_url: finalRefreshUrl,
      return_url: `${finalReturnUrl}${finalReturnUrl.includes("account_id=") ? "" : `${sep}account_id=${encodeURIComponent(targetAccountId)}`}`,
      type: "account_onboarding",
    });

    return new Response(
      JSON.stringify({
        url: accountLink.url,
        onboardingUrl: accountLink.url,
        accountId: targetAccountId,
        entityType,
        entityId,
        status: "pending_onboarding",
      }),
      {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
        status: 200,
      }
    );
  } catch (error: any) {
    return new Response(
      JSON.stringify({ error: error.message || "Failed to create Stripe Connect link" }),
      {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
        status: 400,
      }
    );
  }
});
