import express from 'express';
import crypto from 'crypto';
import path from 'path';
import fs from 'fs';
import {
  getSupabaseService,
  assertBandOrEntityOwner,
  stripEntityPrefix,
} from '../lib/supabaseAdmin';
import {
  checkResendConnectivity,
  sendResendEmail,
  emailLogs,
  recordEmailLog,
  getNexusEmailWrapper,
  dataDir,
  getVapidKeys,
  loadPushSubscriptionsAsync,
  getStripeAsync,
} from '../lib/clients';
import {
  fetchPersistentEmailLogs,
  sendOrderShippedEmail,
  isValidEmail,
} from '../services/emailService';
import {
  requireAuth,
  requireAdmin,
} from '../middleware/auth';
import {
  resolveSafeAppOrigin,
  escapeHtml,
  emailLimiter,
  apiMutationLimiter,
  bugReportLimiter,
} from '../middleware/security';

export const authRouter = express.Router();

// ============================================================
// HEALTH & SESSION DIAGNOSTICS
// ============================================================
authRouter.get('/api/health', async (_req, res) => {
  const isResendConfigured = Boolean(process.env.RESEND_API_KEY);
  const isStripeConfigured = Boolean(process.env.STRIPE_SECRET_KEY);
  const isStripePublishableConfigured = Boolean(process.env.VITE_STRIPE_PUBLISHABLE_KEY);
  const isGeminiConfigured = Boolean(process.env.GEMINI_API_KEY);
  const isSupabaseConfigured = Boolean(
    (process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL) &&
      (process.env.VITE_SUPABASE_ANON_KEY || process.env.SUPABASE_ANON_KEY)
  );
  const isSupabaseServiceConfigured = Boolean(process.env.SUPABASE_SERVICE_ROLE_KEY);
  const isPayPalConfigured = Boolean(process.env.PAYPAL_CLIENT_ID);
  const vapidKeys = getVapidKeys();
  const subs = await loadPushSubscriptionsAsync();

  res.json({
    status: 'ok',
    services: {
      resend: isResendConfigured,
      stripe: isStripeConfigured,
      stripePublishable: isStripePublishableConfigured,
      gemini: isGeminiConfigured,
      supabase: isSupabaseConfigured,
      supabaseAdmin: isSupabaseServiceConfigured,
      paypal: isPayPalConfigured,
      webPush: Boolean(vapidKeys?.publicKey),
      webPushSubscribers: subs.length,
    },
  });
});

// ============================================================
// STRIPE & PAYPAL OAUTH CONNECT FLOWS
// ============================================================
const ephemeralOAuthStateSecret = crypto.randomBytes(32).toString('hex');

function getOAuthStateSecret(): string {
  return (
    process.env.OAUTH_STATE_SECRET ||
    process.env.STRIPE_WEBHOOK_SECRET ||
    process.env.STRIPE_SECRET_KEY ||
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    ephemeralOAuthStateSecret
  );
}

function signOAuthState(payload: { userId: string; entityType: string; entityId: string; ts: number }): string {
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', getOAuthStateSecret()).update(encoded).digest('base64url');
  return `${encoded}.${sig}`;
}

function verifyOAuthState(stateToken: string): { userId: string; entityType: string; entityId: string; ts: number } | null {
  try {
    const [encoded, sig] = String(stateToken || '').split('.');
    if (!encoded || !sig) return null;
    const expected = crypto.createHmac('sha256', getOAuthStateSecret()).update(encoded).digest('base64url');
    if (sig.length !== expected.length || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) {
      return null;
    }
    const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8'));
    if (!parsed?.userId || Date.now() - Number(parsed.ts || 0) > 15 * 60 * 1000) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

const OAUTH_ENTITY_TABLES: Record<string, string> = {
  profile: 'profiles',
  band: 'bands',
  promoter: 'promoters',
  label: 'labels',
  creative: 'creatives',
};

authRouter.get('/api/auth/stripe/url', requireAuth, async (req, res) => {
  const clientId = process.env.STRIPE_CONNECT_CLIENT_ID || process.env.STRIPE_CLIENT_ID;
  const appUrl = resolveSafeAppOrigin(req);

  if (!clientId) {
    return res.status(503).json({
      error: 'Stripe Connect OAuth is not configured on this server (missing STRIPE_CONNECT_CLIENT_ID). Use Express onboarding via /api/stripe/connect/create-account.',
    });
  }

  const user = req.authUser!;
  const entityType = String(req.query.entityType || req.query.entity_type || 'profile').toLowerCase();
  const entityId = String(req.query.entityId || req.query.entity_id || user.id);

  if (entityId !== user.id && entityType !== 'profile') {
    const owns = await assertBandOrEntityOwner(getSupabaseService(), user, entityId);
    if (!owns && !user.isAdmin) {
      return res.status(403).json({ error: 'Forbidden: Not authorized for target entity.' });
    }
  }

  const state = signOAuthState({
    userId: user.id,
    entityType: OAUTH_ENTITY_TABLES[entityType] ? entityType : 'profile',
    entityId: stripEntityPrefix(entityId) || user.id,
    ts: Date.now(),
  });

  const redirectUri = `${appUrl}/auth/stripe/callback`;
  const params = new URLSearchParams({
    response_type: 'code',
    client_id: clientId,
    scope: 'read_write',
    redirect_uri: redirectUri,
    state,
  });

  res.json({ url: `https://connect.stripe.com/oauth/authorize?${params.toString()}` });
});

authRouter.get(['/auth/stripe/callback', '/auth/stripe/callback/'], async (req, res) => {
  const { code, state, error, error_description } = req.query;
  const safeError = escapeHtml(error_description || error || '');

  if (error || !code || typeof code !== 'string') {
    return res.status(400).send(`
      <html>
        <body style="background: #09090b; color: #fff; font-family: monospace; padding: 2rem; text-align: center;">
          <h2 style="color: #ef4444;">Stripe Connection Failed</h2>
          <p>${safeError || 'Authorization code missing.'}</p>
          <script>setTimeout(() => window.close(), 3000);</script>
        </body>
      </html>
    `);
  }

  const verifiedState = verifyOAuthState(String(state || ''));
  if (!verifiedState) {
    return res.status(400).send(`
      <html>
        <body style="background: #09090b; color: #fff; font-family: monospace; padding: 2rem; text-align: center;">
          <h2 style="color: #ef4444;">Stripe Connection Failed</h2>
          <p>Invalid or expired authorization state. Please restart Stripe linking from your dashboard.</p>
          <script>setTimeout(() => window.close(), 3000);</script>
        </body>
      </html>
    `);
  }

  const stripe = await getStripeAsync();
  if (!stripe) {
    return res.status(503).send(`
      <html>
        <body style="background: #09090b; color: #fff; font-family: monospace; padding: 2rem; text-align: center;">
          <h2 style="color: #ef4444;">Stripe Not Configured</h2>
          <p>Server Stripe configuration is missing.</p>
          <script>setTimeout(() => window.close(), 3000);</script>
        </body>
      </html>
    `);
  }

  try {
    const tokenResponse = await stripe.oauth.token({
      grant_type: 'authorization_code',
      code,
    });
    const stripeAccountId = tokenResponse.stripe_user_id;
    if (!stripeAccountId) {
      throw new Error('Stripe did not return a connected account ID.');
    }

    const supabase = getSupabaseService();
    if (supabase) {
      const targetTable = OAUTH_ENTITY_TABLES[verifiedState.entityType] || 'profiles';
      await supabase
        .from(targetTable)
        .update({
          stripe_account_id: stripeAccountId,
          updated_at: new Date().toISOString(),
        })
        .eq('id', verifiedState.entityId);
    }

    const payloadJson = JSON.stringify({
      type: 'OAUTH_AUTH_SUCCESS',
      provider: 'stripe',
      accountId: stripeAccountId,
      entityType: verifiedState.entityType,
      entityId: verifiedState.entityId,
    }).replace(/</g, '\\u003c');

    res.send(`
      <html>
        <body style="background: #09090b; color: #10b981; font-family: monospace; padding: 2rem; text-align: center; display: flex; flex-direction: column; align-items: center; justify-content: center; height: 100vh; margin: 0;">
          <div style="border: 1px solid #10b981; background: rgba(16, 185, 129, 0.1); padding: 2rem; border-radius: 1rem; max-width: 420px;">
            <h2 style="margin-top: 0;">STRIPE PAYOUT ACCOUNT LINKED</h2>
            <p style="color: #a1a1aa; font-size: 0.875rem;">Account ID: ${escapeHtml(stripeAccountId)}</p>
            <p style="color: #fff; font-size: 0.75rem; margin-top: 1.5rem;">Closing window and syncing with Nexus Core...</p>
          </div>
          <script>
            if (window.opener) {
              window.opener.postMessage(${payloadJson}, window.location.origin);
              setTimeout(() => window.close(), 1500);
            } else {
              window.location.href = '/?stripe_connect=return&account_id=${encodeURIComponent(stripeAccountId)}&entity_type=${encodeURIComponent(verifiedState.entityType)}&entity_id=${encodeURIComponent(verifiedState.entityId)}';
            }
          </script>
        </body>
      </html>
    `);
  } catch (oauthErr: any) {
    return res.status(400).send(`
      <html>
        <body style="background: #09090b; color: #fff; font-family: monospace; padding: 2rem; text-align: center;">
          <h2 style="color: #ef4444;">Stripe Connection Failed</h2>
          <p>${escapeHtml(oauthErr?.message || 'Unable to exchange authorization code.')}</p>
          <script>setTimeout(() => window.close(), 3500);</script>
        </body>
      </html>
    `);
  }
});

authRouter.get('/api/auth/paypal/url', requireAuth, (req, res) => {
  const clientId = process.env.PAYPAL_CLIENT_ID;
  const appUrl = resolveSafeAppOrigin(req);

  if (!clientId) {
    return res.status(503).json({
      error: 'PayPal OAuth is not configured on this server (missing PAYPAL_CLIENT_ID).',
    });
  }

  const user = req.authUser!;
  const state = signOAuthState({
    userId: user.id,
    entityType: String(req.query.entityType || 'profile'),
    entityId: stripEntityPrefix(String(req.query.entityId || user.id)),
    ts: Date.now(),
  });

  const redirectUri = `${appUrl}/auth/paypal/callback`;
  const params = new URLSearchParams({
    flowEntry: 'static',
    client_id: clientId,
    scope: 'openid profile email',
    redirect_uri: redirectUri,
    state,
  });

  res.json({ url: `https://www.paypal.com/signin/authorize?${params.toString()}` });
});

authRouter.get(['/auth/paypal/callback', '/auth/paypal/callback/'], async (req, res) => {
  const { code, state, error, error_description } = req.query;
  const safeError = escapeHtml(error_description || error || '');

  if (error || !code || typeof code !== 'string') {
    return res.status(400).send(`
      <html>
        <body style="background: #09090b; color: #fff; font-family: monospace; padding: 2rem; text-align: center;">
          <h2 style="color: #ef4444;">PayPal Connection Failed</h2>
          <p>${safeError || 'Authorization code missing.'}</p>
          <script>setTimeout(() => window.close(), 3000);</script>
        </body>
      </html>
    `);
  }

  const verifiedState = verifyOAuthState(String(state || ''));
  if (!verifiedState) {
    return res.status(400).send(`
      <html>
        <body style="background: #09090b; color: #fff; font-family: monospace; padding: 2rem; text-align: center;">
          <h2 style="color: #ef4444;">PayPal Connection Failed</h2>
          <p>Invalid or expired authorization state.</p>
          <script>setTimeout(() => window.close(), 3000);</script>
        </body>
      </html>
    `);
  }

  const clientId = process.env.PAYPAL_CLIENT_ID;
  const clientSecret = process.env.PAYPAL_CLIENT_SECRET;
  if (!clientId || !clientSecret) {
    return res.status(503).send(`
      <html>
        <body style="background: #09090b; color: #fff; font-family: monospace; padding: 2rem; text-align: center;">
          <h2 style="color: #ef4444;">PayPal Not Configured</h2>
          <p>Server PayPal OAuth credentials are not configured.</p>
          <script>setTimeout(() => window.close(), 3000);</script>
        </body>
      </html>
    `);
  }

  try {
    const authBasic = Buffer.from(`${clientId}:${clientSecret}`).toString('base64');
    const tokenRes = await fetch('https://api-m.paypal.com/v1/oauth2/token', {
      method: 'POST',
      headers: {
        Authorization: `Basic ${authBasic}`,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: new URLSearchParams({ grant_type: 'authorization_code', code }),
    });
    const tokenData: any = await tokenRes.json();
    if (!tokenRes.ok || !tokenData?.access_token) {
      throw new Error(tokenData?.error_description || 'PayPal token exchange failed.');
    }

    const userInfoRes = await fetch('https://api-m.paypal.com/v1/identity/oauth2/userinfo?schema=paypalv1.1', {
      headers: { Authorization: `Bearer ${tokenData.access_token}` },
    });
    const userInfo: any = userInfoRes.ok ? await userInfoRes.json() : {};
    const merchantEmail = userInfo?.emails?.[0]?.value || userInfo?.email || '';
    const payerId = userInfo?.payer_id || userInfo?.user_id || '';

    const payloadJson = JSON.stringify({
      type: 'OAUTH_AUTH_SUCCESS',
      provider: 'paypal',
      accountId: payerId || merchantEmail,
      email: merchantEmail,
      entityType: verifiedState.entityType,
      entityId: verifiedState.entityId,
    }).replace(/</g, '\\u003c');

    res.send(`
      <html>
        <body style="background: #09090b; color: #3b82f6; font-family: monospace; padding: 2rem; text-align: center; display: flex; flex-direction: column; align-items: center; justify-content: center; height: 100vh; margin: 0;">
          <div style="border: 1px solid #3b82f6; background: rgba(59, 130, 246, 0.1); padding: 2rem; border-radius: 1rem; max-width: 420px;">
            <h2 style="margin-top: 0;">PAYPAL PAYOUT ACCOUNT LINKED</h2>
            <p style="color: #a1a1aa; font-size: 0.875rem;">Account: ${escapeHtml(merchantEmail || payerId)}</p>
            <p style="color: #fff; font-size: 0.75rem; margin-top: 1.5rem;">Closing window and syncing with Nexus Core...</p>
          </div>
          <script>
            if (window.opener) {
              window.opener.postMessage(${payloadJson}, window.location.origin);
              setTimeout(() => window.close(), 1500);
            } else {
              window.location.href = '/';
            }
          </script>
        </body>
      </html>
    `);
  } catch (ppErr: any) {
    return res.status(400).send(`
      <html>
        <body style="background: #09090b; color: #fff; font-family: monospace; padding: 2rem; text-align: center;">
          <h2 style="color: #ef4444;">PayPal Connection Failed</h2>
          <p>${escapeHtml(ppErr?.message || 'Unable to verify PayPal account.')}</p>
          <script>setTimeout(() => window.close(), 3500);</script>
        </body>
      </html>
    `);
  }
});

// ============================================================
// RESEND EMAIL DISPATCH & INVITE ROUTES
// ============================================================
authRouter.get('/api/emails/test-connectivity', requireAdmin, async (_req, res) => {
  try {
    const status = await checkResendConnectivity();
    return res.json(status);
  } catch (e: any) {
    return res.status(500).json({
      connected: false,
      resend_enabled: false,
      apiKeyPresent: false,
      apiKeyMasked: 'Not configured',
      apiKeyLength: 0,
      error: e.message,
    });
  }
});

authRouter.get('/api/emails/dispatch-logs', requireAdmin, async (_req, res) => {
  try {
    const logs = await fetchPersistentEmailLogs(80);
    res.json({ logs });
  } catch {
    res.json({ logs: emailLogs });
  }
});

authRouter.post('/api/emails/order-shipped', requireAuth, emailLimiter, async (req, res) => {
  try {
    const {
      toEmail,
      orderId,
      carrier,
      trackingNumber,
      trackingUrl,
      sellerName,
      entityId,
    } = req.body || {};

    if (!isValidEmail(toEmail) || !orderId || !trackingNumber) {
      return res.status(400).json({
        error: 'Valid toEmail, orderId, and trackingNumber are required.',
      });
    }

    if (!req.authUser!.isAdmin) {
      const targetEntity = String(entityId || '').trim();
      if (!targetEntity) {
        return res.status(403).json({
          error: 'Forbidden: A verified entityId is required to send shipping confirmations.',
        });
      }
      const ownsEntity = await assertBandOrEntityOwner(getSupabaseService(), req.authUser!, targetEntity);
      if (!ownsEntity) {
        return res.status(403).json({
          error: 'Forbidden: You are not authorized to send shipping updates for this entity.',
        });
      }
    }

    const result = await sendOrderShippedEmail({
      to: String(toEmail).trim(),
      orderId: String(orderId).trim(),
      carrier: typeof carrier === 'string' ? carrier.trim().slice(0, 80) : undefined,
      trackingNumber: String(trackingNumber).trim().slice(0, 120),
      trackingUrl: typeof trackingUrl === 'string' ? trackingUrl.trim().slice(0, 500) : undefined,
      sellerName: typeof sellerName === 'string' ? sellerName.trim().slice(0, 120) : undefined,
      appUrl: resolveSafeAppOrigin(req),
    });

    if (result.status === 'FAILED') {
      return res.status(502).json({ success: false, error: result.error });
    }
    return res.json({
      success: true,
      status: result.status,
      simulated: Boolean(result.simulated),
      skipped: Boolean(result.skipped),
      data: result.data,
    });
  } catch (err: any) {
    return res.status(500).json({ error: err?.message || 'Failed to dispatch shipping email.' });
  }
});

authRouter.post('/api/emails/send-test', requireAdmin, emailLimiter, async (req, res) => {
  const { toEmail, fromDomain = 'thenexuscoreapp.com', fromEmail } = req.body || {};
  const cleanFromEmail = typeof fromEmail === 'string' ? fromEmail.trim() : '';
  const isAllowedFromEmail =
    /^[^\s@]+@(thenexuscoreapp\.com|resend\.dev)$/i.test(cleanFromEmail);
  const fromLine = isAllowedFromEmail
    ? `Nexus Core App <${cleanFromEmail}>`
    : fromDomain === 'onboarding'
      ? 'Nexus Core <onboarding@resend.dev>'
      : 'Nexus Core App <system@thenexuscoreapp.com>';
  const subject = 'Nexus Core // Live Email Diagnostic Test';
  const appUrl = resolveSafeAppOrigin(req);

  try {
    if (!toEmail) {
      return res.status(400).json({ error: 'Recipient email (toEmail) is required.' });
    }

    const rawBody = `
      <div style="font-family: 'SFMono-Regular', Consolas, Menlo, monospace; font-size: 10.5px; font-weight: 700; color: #34d399; text-transform: uppercase; letter-spacing: 1.6px; margin-bottom: 8px;">DELIVERY VERIFIED</div>
      <h1 style="margin: 0 0 10px 0; font-size: 21px; font-weight: 800; color: #ffffff; letter-spacing: -0.3px;">
        Resend Email Gateway Operational
      </h1>
      <p style="margin: 0 0 20px 0; color: #a1a1aa; font-size: 14px; line-height: 1.55;">
        If you're reading this, your <strong style="color: #f4f4f5;">Resend API integration</strong> on <strong style="color: #f4f4f5;">Nexus Core</strong> is active and routing properly through your verified domain DNS records.
      </p>

      <table border="0" cellpadding="0" cellspacing="0" width="100%" style="background-color: #111116; border: 1px solid #23232e; border-left: 3px solid #a855f7; border-radius: 10px; margin-bottom: 20px;">
        <tr>
          <td style="padding: 16px 18px; font-family: 'SFMono-Regular', Consolas, monospace; font-size: 11.5px; color: #e4e4e7; line-height: 1.7;">
            <div><strong style="color: #71717a; text-transform: uppercase; letter-spacing: 0.7px;">Origin:</strong> ${fromLine.replace(/</g, '&lt;').replace(/>/g, '&gt;')}</div>
            <div><strong style="color: #71717a; text-transform: uppercase; letter-spacing: 0.7px;">Recipient:</strong> ${escapeHtml(toEmail)}</div>
            <div><strong style="color: #71717a; text-transform: uppercase; letter-spacing: 0.7px;">Timestamp (UTC):</strong> ${new Date().toISOString()}</div>
          </td>
        </tr>
      </table>

      <p style="margin: 0; font-size: 12.5px; color: #71717a; line-height: 1.55;">
        Order receipts, show reminders, guestlist passes, crew invites, and VIP updates all share this Obsidian 2.0 layout.
      </p>
    `;

    const { data, error, simulated } = await sendResendEmail({
      from: fromLine,
      to: toEmail,
      subject,
      html: getNexusEmailWrapper(rawBody, 'Resend diagnostic test transmission successful.', appUrl),
    });

    if (simulated) {
      recordEmailLog('send-test', toEmail, fromLine, subject, 'SIMULATED', {
        error: 'No RESEND_API_KEY in environment',
      });
      return res.json({
        success: true,
        simulated: true,
        message: 'Simulated email (RESEND_API_KEY missing in server environment).',
      });
    }

    if (error) {
      recordEmailLog('send-test', toEmail, fromLine, subject, 'FAILED', error);
      return res.status(400).json({
        success: false,
        error: error.message || 'Resend rejected the email dispatch.',
        resendError: error,
      });
    }

    recordEmailLog('send-test', toEmail, fromLine, subject, 'SUCCESS', data);
    res.json({
      success: true,
      data,
      fromUsed: fromLine,
    });
  } catch (e: any) {
    recordEmailLog('send-test', toEmail || '', fromLine, subject, 'FAILED', {
      message: e.message,
      stack: e.stack,
    });
    res.status(500).json({
      success: false,
      error: e.message || 'An exception occurred while invoking the Resend client.',
    });
  }
});

authRouter.post('/api/emails/invite', requireAuth, emailLimiter, async (req, res) => {
  const { email, role, bandName, bandId } = req.body;
  const inviterEmail = req.authUser!.email || req.body.inviterEmail || 'A team manager';
  const fromLine = 'Nexus Core App <invites@thenexuscoreapp.com>';
  const subject = `You have been invited to join ${String(bandName || 'a team').replace(/[\r\n]/g, '')} on Nexus Core`;
  const appUrl = resolveSafeAppOrigin(req);

  try {
    if (!email || typeof email !== 'string' || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      return res.status(400).json({ error: 'A valid email address is required' });
    }

    const targetEntityId = bandId || req.body?.entityId;
    if (!req.authUser!.isAdmin) {
      if (!targetEntityId) {
        return res.status(403).json({
          error: 'Forbidden: A verified bandId or entityId is required to send team invites.',
        });
      }
      const ownsBand = await assertBandOrEntityOwner(getSupabaseService(), req.authUser!, String(targetEntityId));
      if (!ownsBand) {
        return res.status(403).json({
          error: 'Forbidden: You are not authorized to send team invites for this entity.',
        });
      }
    }

    const cleanEmail = email.trim();
    const inviteUrl = `${appUrl}/dev/dashboard?accept_invite=1&email=${encodeURIComponent(cleanEmail)}&role=${encodeURIComponent(role || '')}&band=${encodeURIComponent(bandName || '')}&band_id=${encodeURIComponent(bandId || '')}`;

    const safeInviter = escapeHtml(inviterEmail);
    const safeBandName = escapeHtml(bandName || 'Touring Group');
    const safeRole = escapeHtml(role || 'Staff Operator');
    const safeRecipient = escapeHtml(cleanEmail);

    const rawHtml = `
      <div style="font-family: 'SFMono-Regular', Consolas, Menlo, monospace; font-size: 10.5px; font-weight: 700; color: #c084fc; text-transform: uppercase; letter-spacing: 1.6px; margin-bottom: 8px;">CREW INVITATION</div>
      <h1 style="margin: 0 0 12px 0; font-size: 21px; font-weight: 800; color: #ffffff; letter-spacing: -0.3px;">Join ${safeBandName} on Nexus Core</h1>
      <p style="margin: 0 0 18px 0; color: #a1a1aa; font-size: 14px; line-height: 1.55;">
        <strong style="color: #f4f4f5;">${safeInviter}</strong> invited you to collaborate in the <strong style="color: #f4f4f5;">${safeBandName}</strong> workspace as <strong style="color: #c084fc;">${safeRole}</strong>.
      </p>

      <table border="0" cellpadding="0" cellspacing="0" width="100%" style="background-color: #111116; border: 1px solid #23232e; border-radius: 10px; margin-bottom: 24px; border-collapse: collapse;">
        <tr>
          <td style="padding: 16px 18px;">
            <div style="font-size: 10px; font-weight: 700; color: #71717a; text-transform: uppercase; font-family: 'SFMono-Regular', Consolas, monospace; margin-bottom: 4px; letter-spacing: 1px;">Recipient</div>
            <div style="font-size: 14px; font-weight: 700; color: #ffffff; margin-bottom: 12px;">${safeRecipient}</div>
            
            <div style="font-size: 10px; font-weight: 700; color: #71717a; text-transform: uppercase; font-family: 'SFMono-Regular', Consolas, monospace; margin-bottom: 4px; letter-spacing: 1px;">Assigned Role</div>
            <div style="font-size: 13px; font-weight: 700; color: #c084fc;">${safeRole}</div>
          </td>
        </tr>
      </table>

      <div style="margin: 22px 0; text-align: center;">
        <a href="${escapeHtml(inviteUrl)}" target="_blank" style="display: inline-block; background-color: #9333ea; color: #ffffff; font-family: 'SFMono-Regular', Consolas, Menlo, monospace; font-size: 11.5px; font-weight: 800; line-height: 1.2; text-decoration: none; padding: 14px 28px; border-radius: 8px; text-transform: uppercase; letter-spacing: 1.2px;">
          Accept Crew Invite
        </a>
      </div>

      <p style="margin: 0; font-size: 11.5px; color: #71717a;">
        If you weren't expecting an invite from ${safeBandName}, you can safely ignore this email.
      </p>
    `;

    const { data, error, simulated } = await sendResendEmail({
      from: fromLine,
      to: cleanEmail,
      subject,
      html: getNexusEmailWrapper(rawHtml, `Authorized invitation to join ${safeBandName} as ${safeRole}.`, appUrl),
    });

    if (simulated) {
      recordEmailLog('invite', cleanEmail, fromLine, subject, 'SIMULATED', {
        error: 'No RESEND_API_KEY config',
      });
      return res.json({ simulated: true, message: 'Email simulation successful (no RESEND_API_KEY)' });
    }

    if (error) {
      recordEmailLog('invite', cleanEmail, fromLine, subject, 'FAILED', error);
      return res.status(400).json({ error });
    }

    recordEmailLog('invite', cleanEmail, fromLine, subject, 'SUCCESS', data);
    res.json({ success: true, data });
  } catch (e: any) {
    console.error('Invite Email Error:', e);
    recordEmailLog('invite', email || '', fromLine, subject, 'FAILED', { message: e.message });
    res.status(500).json({ error: e.message });
  }
});

const GUESTLIST_PLACEHOLDER_DOMAINS = new Set([
  'example.com',
  'example.org',
  'example.net',
  'test.com',
  'placeholder.com',
]);

function isPlaceholderEmailDomain(email: string): boolean {
  const clean = email.trim().toLowerCase();
  const atIdx = clean.lastIndexOf('@');
  if (atIdx < 0) return false;
  const domain = clean.slice(atIdx + 1);
  return (
    GUESTLIST_PLACEHOLDER_DOMAINS.has(domain) ||
    domain.endsWith('.example') ||
    domain.endsWith('.invalid')
  );
}

authRouter.post('/api/emails/guestlist', requireAuth, emailLimiter, async (req, res) => {
  const {
    email,
    guestId,
    showId,
    passToken: rawPassToken,
    guestName,
    bandName,
    bandId,
    showDate,
    venueName,
    passType = 'COMP',
    additionalCount = 0,
  } = req.body;
  const fromLine = 'Nexus Core App <guestlist@thenexuscoreapp.com>';
  const subject = `Your Guestlist Pass for ${String(bandName || 'the show').replace(/[\r\n]/g, '')}`;
  const appUrl = resolveSafeAppOrigin(req);

  const normalizedPassType = String(passType || '').trim().toLowerCase();
  let displayPassType = 'Complimentary Entry Pass';
  if (normalizedPassType.includes('vip') || normalizedPassType.includes('aaa')) {
    displayPassType = 'VIP / AAA Access Pass';
  } else if (normalizedPassType.includes('crew')) {
    displayPassType = 'Crew Member All-Access';
  } else if (normalizedPassType.includes('media') || normalizedPassType.includes('press') || normalizedPassType.includes('photo')) {
    displayPassType = 'Media & Press Credential';
  }

  const safeAddCount = Math.max(0, Math.min(20, Number(additionalCount) || 0));
  const headcountText =
    safeAddCount > 0
      ? `${displayPassType} (+${safeAddCount} Additional Guests)`
      : `${displayPassType} (1x)`;

  try {
    if (!email || typeof email !== 'string' || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      return res.status(400).json({ error: 'A valid email address is required' });
    }
    if (isPlaceholderEmailDomain(email)) {
      return res.status(400).json({
        error: 'Placeholder email addresses (e.g., @example.com) are not allowed. Enter the guest’s real email.',
      });
    }

    const targetEntityId = bandId || req.body?.entityId;
    if (!req.authUser!.isAdmin) {
      if (!targetEntityId) {
        return res.status(403).json({
          error: 'Forbidden: A verified bandId or entityId is required to send guestlist passes.',
        });
      }
      const ownsBand = await assertBandOrEntityOwner(getSupabaseService(), req.authUser!, String(targetEntityId));
      if (!ownsBand) {
        return res.status(403).json({
          error: 'Forbidden: You are not authorized to send guestlist passes for this entity.',
        });
      }
    }

    const cleanEmail = email.trim();
    const cleanGuestId = String(guestId || '').trim();
    const cleanShowId = String(showId || '').trim();
    const passToken =
      typeof rawPassToken === 'string' && rawPassToken.trim()
        ? rawPassToken.trim()
        : `NXG-${crypto.randomBytes(6).toString('hex').toUpperCase()}`;
    const passSentAt = new Date().toISOString();

    // Persist pass_token, pass_sent_at, and status to Supabase guestlists table when linked to a show
    const sb = getSupabaseService();
    if (sb && cleanGuestId && cleanShowId && cleanShowId !== '__master_vip__') {
      const fullUpdate: Record<string, any> = {
        email: cleanEmail,
        pass_token: passToken,
        pass_sent_at: passSentAt,
        status: 'sent',
        confirmed_sent: true,
        confirmed_sent_at: passSentAt,
        confirmed_sent_via: 'email',
      };
      const { error: updateErr } = await sb
        .from('guestlists')
        .update(fullUpdate)
        .eq('id', cleanGuestId);

      if (updateErr && (updateErr.code === '42703' || String(updateErr.message || '').includes('column'))) {
        await sb
          .from('guestlists')
          .update({
            email: cleanEmail,
            confirmed_sent: true,
            confirmed_sent_at: passSentAt,
            confirmed_sent_via: 'email',
          })
          .eq('id', cleanGuestId);
      }
    }

    const confirmSearch = new URLSearchParams({
      guest_confirm: '1',
      ...(cleanGuestId ? { guest_id: cleanGuestId } : {}),
      ...(cleanShowId ? { show_id: cleanShowId } : {}),
      token: passToken,
      email: cleanEmail,
      guestName: String(guestName || ''),
      band: String(bandName || ''),
      date: String(showDate || ''),
      venue: String(venueName || ''),
      pass_type: String(passType || 'COMP'),
    });
    const confirmationUrl = `${appUrl}/?${confirmSearch.toString()}`;

    const safeGuest = escapeHtml(guestName || 'VIP Guest');
    const safeBand = escapeHtml(bandName || 'the concert');
    const safeVenue = escapeHtml(venueName || '');
    const safeDate = escapeHtml(showDate || '');

    const rawHtml = `
      <div style="text-align: center;">
        <div style="font-family: 'SFMono-Regular', Consolas, Menlo, monospace; font-size: 10.5px; font-weight: 700; color: #c084fc; text-transform: uppercase; letter-spacing: 1.6px; margin-bottom: 8px;">GUESTLIST PASS CONFIRMED</div>
        <h1 style="margin: 0 0 10px 0; font-size: 22px; font-weight: 800; color: #ffffff; letter-spacing: -0.3px;">${safeBand}</h1>
      </div>
      <p style="margin: 0 0 20px 0; color: #a1a1aa; font-size: 14px; line-height: 1.55; text-align: center;">
        Hey <strong style="color: #f4f4f5;">${safeGuest}</strong>, you're officially on the artist guestlist. Keep this pass handy for check-in.
      </p>

      <table border="0" cellpadding="0" cellspacing="0" width="100%" style="background-color: #111116; border: 1px solid #23232e; border-radius: 10px; margin-bottom: 22px; border-collapse: collapse;">
        <tr>
          <td style="padding: 20px; text-align: center;" align="center">
            <table border="0" cellpadding="0" cellspacing="0" width="100%" style="border-collapse: collapse;">
              ${
                safeVenue
                  ? `
              <tr>
                <td style="padding-bottom: 12px; text-align: center;" align="center">
                  <div style="font-size: 10px; font-weight: 700; color: #71717a; text-transform: uppercase; font-family: 'SFMono-Regular', Consolas, monospace; letter-spacing: 1px;">Venue</div>
                  <div style="font-size: 14px; font-weight: 700; color: #ffffff; margin-top: 3px;">${safeVenue}</div>
                </td>
              </tr>
              `
                  : ''
              }
              ${
                safeDate
                  ? `
              <tr>
                <td style="padding-bottom: 12px; text-align: center;" align="center">
                  <div style="font-size: 10px; font-weight: 700; color: #71717a; text-transform: uppercase; font-family: 'SFMono-Regular', Consolas, monospace; letter-spacing: 1px;">Event Date</div>
                  <div style="font-size: 14px; font-weight: 700; color: #ffffff; margin-top: 3px;">${safeDate}</div>
                </td>
              </tr>
              `
                  : ''
              }
              <tr>
                <td style="padding-bottom: 12px; text-align: center;" align="center">
                  <div style="font-size: 10px; font-weight: 700; color: #71717a; text-transform: uppercase; font-family: 'SFMono-Regular', Consolas, monospace; letter-spacing: 1px;">Pass Type</div>
                  <div style="font-size: 14px; font-weight: 700; color: #c084fc; margin-top: 3px; text-transform: uppercase;">${escapeHtml(headcountText)}</div>
                </td>
              </tr>
              <tr>
                <td style="font-family: 'SFMono-Regular', Consolas, monospace; text-align: center;" align="center">
                  <div style="font-size: 10px; font-weight: 700; color: #71717a; text-transform: uppercase; letter-spacing: 1px;">Door Pass Token</div>
                  <div style="font-size: 13px; font-weight: 800; color: #34d399; margin-top: 3px;">${escapeHtml(passToken)}</div>
                </td>
              </tr>
            </table>
          </td>
        </tr>
      </table>

      <div style="margin: 22px 0; text-align: center;">
        <a href="${escapeHtml(confirmationUrl)}" target="_blank" style="display: block; text-decoration: none; padding: 15px 14px; background-color: #151022; border: 1px dashed #a855f7; text-align: center; border-radius: 10px;">
          <div style="font-size: 9px; font-family: 'SFMono-Regular', Consolas, monospace; color: #a1a1aa; margin-bottom: 5px; letter-spacing: 1.8px; text-transform: uppercase;">Tap to open digital pass</div>
          <div style="font-size: 12px; font-weight: 800; letter-spacing: 1.4px; color: #c084fc; font-family: 'SFMono-Regular', Consolas, monospace; text-transform: uppercase;">Open QR Access Pass</div>
        </a>
      </div>

      <p style="margin: 0; font-size: 12px; color: #71717a; line-height: 1.5; text-align: center;">
        Present the QR pass and a valid photo ID at the door. Token: <strong style="color: #d4d4d8;">${escapeHtml(passToken)}</strong>.
      </p>
    `;

    const { data, error, simulated } = await sendResendEmail({
      from: fromLine,
      to: cleanEmail,
      subject,
      html: getNexusEmailWrapper(rawHtml, `Your guestlist credentials for ${safeBand} are confirmed.`, appUrl),
    });

    if (simulated) {
      recordEmailLog('guestlist', cleanEmail, fromLine, subject, 'SIMULATED', {
        error: 'No RESEND_API_KEY config',
      });
      return res.json({
        simulated: true,
        passToken,
        passSentAt,
        status: 'sent',
        confirmationUrl,
        message: 'Access pass saved; email delivery simulated (no RESEND_API_KEY configured).',
      });
    }

    if (error) {
      recordEmailLog('guestlist', cleanEmail, fromLine, subject, 'FAILED', error);
      return res.status(400).json({ error });
    }

    recordEmailLog('guestlist', cleanEmail, fromLine, subject, 'SUCCESS', data);
    res.json({
      success: true,
      passToken,
      passSentAt,
      status: 'sent',
      confirmationUrl,
      data,
    });
  } catch (e: any) {
    console.error('Guestlist Email Error:', e);
    recordEmailLog('guestlist', email || '', fromLine, subject, 'FAILED', { message: e.message });
    res.status(500).json({ error: e.message });
  }
});

authRouter.post('/api/emails/vip-loyalty', requireAuth, emailLimiter, async (req, res) => {
  const { email, fanName, bandName, bandId, discountCode } = req.body;
  const fromLine = 'Nexus Core App <vip@thenexuscoreapp.com>';
  const subject = `Welcome to the VIP List, ${String(fanName || 'Fan').replace(/[\r\n]/g, '')}!`;
  const appUrl = resolveSafeAppOrigin(req);

  try {
    if (!email || typeof email !== 'string' || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      return res.status(400).json({ error: 'A valid email address is required' });
    }

    const targetEntityId = bandId || req.body?.entityId;
    if (!req.authUser!.isAdmin) {
      if (!targetEntityId) {
        return res.status(403).json({
          error: 'Forbidden: A verified bandId or entityId is required to dispatch VIP emails.',
        });
      }
      const ownsBand = await assertBandOrEntityOwner(getSupabaseService(), req.authUser!, String(targetEntityId));
      if (!ownsBand) {
        return res.status(403).json({
          error: 'Forbidden: You are not authorized to dispatch VIP emails for this entity.',
        });
      }
    }

    const cleanEmail = email.trim();
    const safeFanName = escapeHtml(fanName || 'VIP Fan');
    const safeBandName = escapeHtml(bandName || 'our touring group');
    const safeDiscountCode = escapeHtml(discountCode || 'VIP10OFF');

    const rawHtml = `
      <div style="font-family: 'SFMono-Regular', Consolas, Menlo, monospace; font-size: 10.5px; font-weight: 700; color: #c084fc; text-transform: uppercase; letter-spacing: 1.6px; margin-bottom: 8px;">VIP ACCESS GRANTED</div>
      <h1 style="margin: 0 0 12px 0; font-size: 21px; font-weight: 800; color: #ffffff; letter-spacing: -0.3px;">Welcome to ${safeBandName} VIP</h1>
      <p style="margin: 0 0 16px 0; color: #a1a1aa; font-size: 14px; line-height: 1.55;">
        Hey <strong style="color: #f4f4f5;">${safeFanName}</strong>, you're officially on the VIP list. You'll get early word on tour dates, merch drops, and pre-sale codes.
      </p>

      <table border="0" cellpadding="0" cellspacing="0" width="100%" style="background-color: #111116; border: 1px solid #23232e; border-radius: 10px; margin-bottom: 20px; border-collapse: collapse;">
        <tr>
          <td align="center" style="padding: 24px 16px;">
            <div style="font-size: 10px; font-family: 'SFMono-Regular', Consolas, monospace; color: #71717a; margin-bottom: 8px; letter-spacing: 1.8px; text-transform: uppercase;">Your Exclusive Merch Discount Code</div>
            <div style="font-size: 28px; font-weight: 900; letter-spacing: 3px; color: #c084fc; font-family: 'SFMono-Regular', Consolas, monospace; margin: 6px 0 14px 0;">
              ${safeDiscountCode}
            </div>
            <div style="height: 1px; width: 110px; background-color: #23232e; margin: 0 auto 12px auto;"></div>
            <p style="margin: 0; font-size: 11.5px; color: #a1a1aa;">
              Show this at the merch booth or enter it during online checkout.
            </p>
          </td>
        </tr>
      </table>

      <p style="margin: 0; font-size: 11px; color: #71717a;">
        You signed up via the Nexus Core Fan Kiosk. Reply anytime if you'd like to update your preferences.
      </p>
    `;

    const { data, error, simulated } = await sendResendEmail({
      from: fromLine,
      to: cleanEmail,
      subject,
      html: getNexusEmailWrapper(rawHtml, `Welcome to the exclusive VIP List for ${safeBandName}!`, appUrl),
    });

    if (simulated) {
      recordEmailLog('vip-loyalty', cleanEmail, fromLine, subject, 'SIMULATED', {
        error: 'No RESEND_API_KEY config',
      });
      return res.json({ simulated: true, message: 'Email simulation successful (no RESEND_API_KEY)' });
    }

    if (error) {
      recordEmailLog('vip-loyalty', cleanEmail, fromLine, subject, 'FAILED', error);
      return res.status(400).json({ error });
    }

    recordEmailLog('vip-loyalty', cleanEmail, fromLine, subject, 'SUCCESS', data);
    res.json({ success: true, data });
  } catch (e: any) {
    console.error('VIP Email Error:', e);
    recordEmailLog('vip-loyalty', email || '', fromLine, subject, 'FAILED', { message: e.message });
    res.status(500).json({ error: e.message });
  }
});

authRouter.post('/api/emails/financial-report', requireAuth, emailLimiter, async (req, res) => {
  const {
    email,
    subject: customSubject,
    bandName,
    bandId,
    reportType = 'full_tour',
    exportFormat = 'PDF',
    currency = 'USD',
    summaryLines = [],
    footerText = 'Confidential - For Internal Use Only',
  } = req.body || {};

  const fromLine = 'Nexus Core App <reports@thenexuscoreapp.com>';
  const safeBandLabel = String(bandName || 'Touring Artist').replace(/[\r\n]/g, '').trim();
  const subject = String(customSubject || `${safeBandLabel} Financial Report (${String(exportFormat).toUpperCase()})`).replace(/[\r\n]/g, '');
  const appUrl = resolveSafeAppOrigin(req);

  try {
    if (!email || typeof email !== 'string' || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      return res.status(400).json({ error: 'A valid recipient email address is required.' });
    }

    const targetEntityId = bandId || req.body?.entityId;
    if (!req.authUser!.isAdmin) {
      if (!targetEntityId) {
        return res.status(403).json({
          error: 'Forbidden: A verified bandId or entityId is required to send financial reports.',
        });
      }
      const ownsBand = await assertBandOrEntityOwner(getSupabaseService(), req.authUser!, String(targetEntityId));
      if (!ownsBand) {
        return res.status(403).json({
          error: 'Forbidden: You are not authorized to dispatch financial reports for this entity.',
        });
      }
    }

    const cleanEmail = email.trim();
    const safeLines = Array.isArray(summaryLines)
      ? summaryLines.slice(0, 25).map((line: any) => escapeHtml(String(line || '')))
      : [];

    const rawHtml = `
      <div style="font-family: 'SFMono-Regular', Consolas, Menlo, monospace; font-size: 10.5px; font-weight: 700; color: #c084fc; text-transform: uppercase; letter-spacing: 1.6px; margin-bottom: 8px;">TOUR FINANCIAL REPORT</div>
      <h1 style="margin: 0 0 12px 0; font-size: 20px; font-weight: 800; color: #ffffff; letter-spacing: -0.3px;">
        ${escapeHtml(safeBandLabel)} Summary
      </h1>
      <p style="margin: 0 0 18px 0; color: #a1a1aa; font-size: 14px; line-height: 1.55;">
        ${escapeHtml(String(reportType).replace(/_/g, ' ').toUpperCase())} &bull; ${escapeHtml(String(exportFormat).toUpperCase())} &bull; ${escapeHtml(String(currency).toUpperCase())}
      </p>
      <table border="0" cellpadding="0" cellspacing="0" width="100%" style="background-color: #111116; border: 1px solid #23232e; border-radius: 10px; margin-bottom: 18px; border-collapse: collapse;">
        <tr>
          <td style="padding: 16px 18px; font-family: 'SFMono-Regular', Consolas, monospace; font-size: 12px; color: #e4e4e7; line-height: 1.65;">
            ${
              safeLines.length > 0
                ? safeLines.map((l) => `<div style="margin-bottom: 6px;">${l}</div>`).join('')
                : '<div>Summary metrics compiled for this reporting period.</div>'
            }
          </td>
        </tr>
      </table>
      <p style="margin: 0; font-size: 11px; color: #71717a;">
        ${escapeHtml(String(footerText || ''))}
      </p>
    `;

    const { data, error, simulated } = await sendResendEmail({
      from: fromLine,
      to: cleanEmail,
      subject,
      html: getNexusEmailWrapper(rawHtml, `${safeBandLabel} financial report summary`, appUrl),
    });

    if (simulated) {
      recordEmailLog('financial-report', cleanEmail, fromLine, subject, 'SIMULATED', {
        error: 'No RESEND_API_KEY config',
      });
      return res.json({
        success: true,
        simulated: true,
        message: 'Financial report email queued in simulated mode (no RESEND_API_KEY configured).',
      });
    }

    if (error) {
      recordEmailLog('financial-report', cleanEmail, fromLine, subject, 'FAILED', error);
      return res.status(400).json({ error: error.message || 'Failed to dispatch financial report email.' });
    }

    recordEmailLog('financial-report', cleanEmail, fromLine, subject, 'SUCCESS', data);
    return res.json({ success: true, data });
  } catch (e: any) {
    console.error('Financial Report Email Error:', e);
    recordEmailLog('financial-report', email || '', fromLine, subject, 'FAILED', { message: e.message });
    return res.status(500).json({ error: e.message || 'Failed to dispatch financial report email.' });
  }
});

// ============================================================
// BUG REPORTS & BETA FEEDBACK PERSISTENCE API
// ============================================================
const primaryBugReportsFile = path.join(dataDir, 'bug_reports_cache.json');

async function loadCachedBugReports(): Promise<any[]> {
  if (fs.existsSync(primaryBugReportsFile)) {
    try {
      const content = await fs.promises.readFile(primaryBugReportsFile, 'utf8');
      if (content && content.trim()) {
        const parsed = JSON.parse(content);
        if (Array.isArray(parsed)) {
          return parsed
            .filter((r) => r && r.id)
            .sort((a, b) => new Date(b.created_at || 0).getTime() - new Date(a.created_at || 0).getTime());
        }
      }
    } catch (err) {
      console.warn('[BUG REPORTS CACHE] Primary read warning:', err);
    }
  }
  return [];
}

async function saveCachedBugReports(reports: any[]): Promise<void> {
  try {
    if (!fs.existsSync(dataDir)) {
      await fs.promises.mkdir(dataDir, { recursive: true });
    }
    const serialized = JSON.stringify(reports, null, 2);
    await fs.promises.writeFile(primaryBugReportsFile, serialized, 'utf8');
  } catch (err) {
    console.warn('[BUG REPORTS CACHE] Write warning:', err);
  }
}

authRouter.get('/api/bug-reports', requireAdmin, async (_req, res) => {
  try {
    const cached = await loadCachedBugReports();
    const supabase = getSupabaseService();
    let dbReports: any[] = [];

    if (supabase) {
      try {
        const { data, error } = await supabase
          .from('bug_reports')
          .select('*')
          .order('created_at', { ascending: false })
          .limit(200);
        if (!error && Array.isArray(data)) {
          dbReports = data;
        }
      } catch (_) {}
    }

    const map = new Map<string, any>();
    cached.forEach((r) => { if (r && r.id) map.set(r.id, r); });
    dbReports.forEach((r) => { if (r && r.id) map.set(r.id, { ...(map.get(r.id) || {}), ...r }); });

    const combined = Array.from(map.values()).sort(
      (a, b) => new Date(b.created_at || 0).getTime() - new Date(a.created_at || 0).getTime()
    );

    if (combined.length !== cached.length) {
      await saveCachedBugReports(combined);
    }

    res.json({ success: true, count: combined.length, reports: combined });
  } catch (err: any) {
    res.status(500).json({ error: err.message || 'Failed to load bug reports' });
  }
});

authRouter.post('/api/bug-reports', bugReportLimiter, express.json({ limit: '15mb' }), async (req, res) => {
  try {
    const payload = req.body;
    if (!payload || !payload.description) {
      return res.status(400).json({ error: 'Bug report description is required' });
    }

    const report = {
      id: crypto.randomUUID(),
      user_id: req.authUser?.id || 'anonymous',
      user_name: String(payload.user_name || req.authUser?.email || 'Anonymous User').slice(0, 120),
      user_role: String(payload.user_role || 'Fan').slice(0, 60),
      category: String(payload.category || 'Bug').slice(0, 60),
      severity: String(payload.severity || 'Medium').slice(0, 40),
      description: String(payload.description).slice(0, 5000),
      current_view: String(payload.current_view || 'unknown').slice(0, 200),
      user_agent: String(payload.user_agent || req.headers['user-agent'] || 'unknown').slice(0, 500),
      status: 'Open',
      screenshot_url: typeof payload.screenshot_url === 'string' ? payload.screenshot_url.slice(0, 2048) : null,
      created_at: new Date().toISOString(),
    };

    const existing = await loadCachedBugReports();
    const updated = [report, ...existing].sort(
      (a, b) => new Date(b.created_at || 0).getTime() - new Date(a.created_at || 0).getTime()
    );
    await saveCachedBugReports(updated);

    const supabase = getSupabaseService();
    if (supabase) {
      try {
        await supabase.from('bug_reports').insert([report]);
      } catch (sbErr) {
        console.warn('[BUG REPORTS] Supabase sync notice (cached locally):', sbErr);
      }
    }

    res.json({ success: true, report });
  } catch (err: any) {
    console.error('[BUG REPORTS POST ERROR]:', err);
    res.status(500).json({ error: err.message || 'Failed to save bug report' });
  }
});

authRouter.patch('/api/bug-reports/:id', requireAdmin, apiMutationLimiter, express.json(), async (req, res) => {
  try {
    const { id } = req.params;
    const { status } = req.body || {};
    if (!status) return res.status(400).json({ error: 'Missing status field' });

    const existing = await loadCachedBugReports();
    const updated = existing.map((r) => (r.id === id ? { ...r, status } : r));
    await saveCachedBugReports(updated);

    const supabase = getSupabaseService();
    if (supabase) {
      try {
        await supabase.from('bug_reports').update({ status }).eq('id', id);
      } catch (_) {}
    }

    res.json({ success: true, id, status });
  } catch (err: any) {
    res.status(500).json({ error: err.message || 'Failed to update bug report' });
  }
});

authRouter.delete('/api/bug-reports/:id', requireAdmin, apiMutationLimiter, async (req, res) => {
  try {
    const { id } = req.params;
    const existing = await loadCachedBugReports();
    const filtered = existing.filter((r) => r.id !== id);
    await saveCachedBugReports(filtered);

    const supabase = getSupabaseService();
    if (supabase) {
      try {
        await supabase.from('bug_reports').delete().eq('id', id);
      } catch (_) {}
    }

    res.json({ success: true, id });
  } catch (err: any) {
    res.status(500).json({ error: err.message || 'Failed to delete bug report' });
  }
});

authRouter.post('/api/bug-reports/clear', requireAdmin, apiMutationLimiter, async (_req, res) => {
  try {
    await saveCachedBugReports([]);
    const supabase = getSupabaseService();
    if (supabase) {
      try {
        await supabase.from('bug_reports').delete().neq('id', '00000000-0000-0000-0000-000000000000');
      } catch (_) {}
    }
    res.json({ success: true });
  } catch (err: any) {
    res.status(500).json({ error: err.message || 'Failed to clear bug reports' });
  }
});
