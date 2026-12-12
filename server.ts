import dotenv from 'dotenv';
dotenv.config();

import express from 'express';
import path from 'path';
import {
  configureServerApp,
  registerProcessErrorGuards,
} from './server/index';

// Prevent unhandled exceptions from crashing the Node process
registerProcessErrorGuards();

async function startServer() {
  const app = express();
  const PORT = Number(process.env.PORT) || 3000;
  let vite: import('vite').ViteDevServer | null = null;

  // Register shared middleware, domain routers, and background services
  const { stopBackgroundServices } = await configureServerApp(app);

  // Vite middleware for development or static bundle serving for production
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), 'dist');
    app.use(
      express.static(distPath, {
        index: false,
        setHeaders: (res, filePath) => {
          if (filePath.endsWith('sw.js')) {
            res.setHeader(
              'Cache-Control',
              'no-cache, no-store, must-revalidate, max-age=0'
            );
            res.setHeader('Service-Worker-Allowed', '/');
          } else if (filePath.includes('/assets/')) {
            res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
          } else {
            res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
          }
        },
      })
    );

    app.all(/.*/, (req, res) => {
      const reqPath = req.path || '';
      if (
        reqPath.startsWith('/assets/') ||
        /\.(?:mjs|js|css|map|wasm)$/i.test(reqPath)
      ) {
        res.status(404);
        res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
        res.setHeader('Content-Type', 'text/plain; charset=utf-8');
        res.end('Asset chunk not found');
        return;
      }
      res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
      res.setHeader('Pragma', 'no-cache');
      res.setHeader('Expires', '0');
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  const httpServer = app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server running on http://0.0.0.0:${PORT}`);
  });

  httpServer.on('error', (err: NodeJS.ErrnoException) => {
    console.error(`[HTTP SERVER ERROR] Failed on port ${PORT}:`, err?.message || err);
    if (err?.code === 'EADDRINUSE' || err?.code === 'EACCES') {
      stopBackgroundServices();
      process.exit(1);
    }
  });

  let shuttingDown = false;
  const shutdown = async (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    stopBackgroundServices();
    try {
      await Promise.allSettled([
        new Promise<void>((resolve) => httpServer.close(() => resolve())),
        vite ? vite.close() : Promise.resolve(),
      ]);
    } catch (err) {
      console.warn(`[SERVER SHUTDOWN NOTICE] (${signal}):`, err);
    } finally {
      process.exit(0);
    }
  };

  process.once('SIGTERM', () => {
    void shutdown('SIGTERM');
  });
  process.once('SIGINT', () => {
    void shutdown('SIGINT');
  });
}

startServer().catch((err) => {
  console.error(
    '[CRITICAL SERVER STARTUP ERROR STACK]:',
    err && err.stack ? err.stack : err
  );
  process.exit(1);
});
