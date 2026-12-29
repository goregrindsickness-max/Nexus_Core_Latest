import express from 'express';
import path from 'path';
import { createCorsMiddleware } from './middleware/security';
import { optionalAuth } from './middleware/auth';
import { errorHandler, registerProcessErrorGuards } from './middleware/errorHandler';
import {
  uploadsDir,
  SAFE_STATIC_UPLOAD_EXTENSIONS,
  initVapidKeys,
  checkAndSend24hShowReminders,
} from './lib/clients';
import { initFirebaseAdmin } from './lib/pushDispatcher';
import { authRouter } from './routes/auth';
import { bandsRouter } from './routes/bands';
import { showsRouter } from './routes/shows';
import { socialRouter } from './routes/social';
import { paymentsRouter } from './routes/payments';
import { pushRouter } from './routes/push';
import { adminRouter } from './routes/admin';

export {
  registerProcessErrorGuards,
  authRouter,
  bandsRouter,
  showsRouter,
  socialRouter,
  paymentsRouter,
  pushRouter,
  adminRouter,
};

const ROUTE_SCOPED_BODY_PARSER_PREFIXES = [
  '/api/webhooks/stripe',
  '/api/upload',
  '/api/inventory',
  '/api/releases',
  '/api/parse-show-flyer',
  '/api/parse-flyer',
  '/api/routing/parse-flyer',
  '/api/scrape/parse-discography-image',
  '/api/bug-reports',
];

function usesRouteScopedBodyParser(originalUrl: string): boolean {
  const pathOnly = originalUrl.split('?')[0];
  return ROUTE_SCOPED_BODY_PARSER_PREFIXES.some(
    (prefix) => pathOnly === prefix || pathOnly.startsWith(`${prefix}/`)
  );
}

export async function configureServerApp(
  app: express.Express
): Promise<{ stopBackgroundServices: () => void }> {
  // Initialize VAPID Web Push keys & Firebase Admin SDK (Application Default Credentials)
  await initVapidKeys();
  initFirebaseAdmin();

  // Global CORS & optional JWT attachment
  app.use(createCorsMiddleware());
  app.use(optionalAuth);

  // Serve persistent uploaded media files strictly for allowlisted media extensions
  app.use('/uploads', (req, res, next) => {
    const ext = path.extname(req.path || '').toLowerCase();
    if (!ext || !SAFE_STATIC_UPLOAD_EXTENSIONS.has(ext)) {
      return res.status(403).json({ error: 'Forbidden file type' });
    }
    return next();
  });

  app.use(
    '/uploads',
    express.static(uploadsDir, {
      dotfiles: 'deny',
      index: false,
      maxAge: '30d',
      setHeaders: (res) => {
        res.setHeader('X-Content-Type-Options', 'nosniff');
        res.setHeader('Content-Disposition', 'inline');
        res.setHeader('Cache-Control', 'public, max-age=2592000');
      },
    })
  );

  // Parse JSON and URL-encoded bodies globally with a tight 2MB limit,
  // skipping Stripe raw webhook and routes with explicit media body limits
  const jsonParser = express.json({ limit: '2mb' });
  const urlencodedParser = express.urlencoded({ limit: '2mb', extended: true });

  app.use((req, res, next) => {
    if (usesRouteScopedBodyParser(req.originalUrl)) {
      return next();
    }
    return jsonParser(req, res, next);
  });

  app.use((req, res, next) => {
    if (usesRouteScopedBodyParser(req.originalUrl)) {
      return next();
    }
    return urlencodedParser(req, res, next);
  });

  // Mount domain-specific routers
  app.use(authRouter);
  app.use(bandsRouter);
  app.use(showsRouter);
  app.use(socialRouter);
  app.use(paymentsRouter);
  app.use(pushRouter);
  app.use(adminRouter);

  // Centralized API error handler
  app.use(errorHandler);

  // Start background service timer: checks show RSVPs for 24h push reminders every 15 minutes
  const reminderStartupTimer = setTimeout(() => {
    checkAndSend24hShowReminders().catch((err) =>
      console.warn('[BACKGROUND SHOW REMINDERS STARTUP NOTICE]', err)
    );
  }, 5000);
  reminderStartupTimer.unref?.();

  const reminderCronInterval = setInterval(() => {
    checkAndSend24hShowReminders().catch((err) =>
      console.warn('[BACKGROUND SHOW REMINDERS CRON NOTICE]', err)
    );
  }, 15 * 60 * 1000);
  reminderCronInterval.unref?.();

  const stopBackgroundServices = () => {
    clearTimeout(reminderStartupTimer);
    clearInterval(reminderCronInterval);
  };

  return { stopBackgroundServices };
}
