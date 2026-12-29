import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import {defineConfig, type Plugin} from 'vite';

const BUILD_VERSION = String(Date.now());

function nexusBuildVersionPlugin(version: string): Plugin {
  const versionPayload = JSON.stringify(
    {
      version,
      builtAt: new Date(Number(version)).toISOString(),
    },
    null,
    2
  );

  const writePublicVersionFile = () => {
    try {
      const publicDir = path.resolve(__dirname, 'public');
      if (fs.existsSync(publicDir)) {
        fs.writeFileSync(path.join(publicDir, 'version.json'), versionPayload, 'utf-8');
      }
    } catch (_) {}
  };

  return {
    name: 'nexus-build-version-plugin',
    buildStart() {
      writePublicVersionFile();
    },
    configureServer(server) {
      writePublicVersionFile();
      server.middlewares.use((req, res, next) => {
        const cleanPath = req.url ? req.url.split('?')[0] : '';
        if (cleanPath === '/version.json' || cleanPath.endsWith('/version.json')) {
          res.statusCode = 200;
          res.setHeader('Content-Type', 'application/json; charset=utf-8');
          res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate, max-age=0');
          res.setHeader('Pragma', 'no-cache');
          res.setHeader('Expires', '0');
          res.end(versionPayload);
          return;
        }
        if (cleanPath === '/sw.js' || cleanPath === '/' || cleanPath === '/index.html') {
          res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate, max-age=0');
          res.setHeader('Pragma', 'no-cache');
          res.setHeader('Expires', '0');
        }
        next();
      });
    },
    generateBundle() {
      this.emitFile({
        type: 'asset',
        fileName: 'version.json',
        source: versionPayload,
      });
    },
    closeBundle() {
      try {
        const distDir = path.resolve(__dirname, 'dist');
        if (!fs.existsSync(distDir)) {
          fs.mkdirSync(distDir, { recursive: true });
        }
        fs.writeFileSync(path.join(distDir, 'version.json'), versionPayload, 'utf-8');

        // Stamp dist/sw.js with the current build version so every deploy produces a byte-distinct sw.js
        // and immediately triggers the Service Worker install -> skipWaiting -> clientsClaim update flow on iOS.
        const distSwPath = path.join(distDir, 'sw.js');
        if (fs.existsSync(distSwPath)) {
          const swContent = fs.readFileSync(distSwPath, 'utf-8');
          const stampedSw = `// __APP_BUILD_VERSION__: ${version}\n${swContent.replace(/^\/\/ __APP_BUILD_VERSION__:.*\n?/m, '')}`;
          fs.writeFileSync(distSwPath, stampedSw, 'utf-8');
        }
      } catch (_) {}
    },
  };
}

export default defineConfig(({ command }) => {
  const isBuild = command === 'build';

  return {
    define: {
      'process.env.GOOGLE_MAPS_PLATFORM_KEY': JSON.stringify(process.env.GOOGLE_MAPS_PLATFORM_KEY || ''),
      __APP_BUILD_VERSION__: JSON.stringify(BUILD_VERSION),
    },
    // In production builds, Vite's native Go esbuild handles React 19 automatic JSX
    // without loading @babel/core over ~17MB of TSX, cutting peak V8 heap usage dramatically.
    esbuild: {
      jsx: 'automatic',
      jsxDev: !isBuild,
      legalComments: 'none',
    },
    plugins: [
      ...(isBuild ? [] : [react()]),
      tailwindcss(),
      nexusBuildVersionPlugin(BUILD_VERSION),
    ],
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
      dedupe: ['react', 'react-dom'],
    },
    build: {
      minify: 'esbuild',
      sourcemap: false,
      reportCompressedSize: false,
      chunkSizeWarningLimit: 5000,
      target: ['es2020', 'chrome87', 'safari14', 'firefox78', 'edge88'],
      rollupOptions: {
        cache: false,
        maxParallelFileOps: 2,
        onwarn(warning, defaultHandler) {
          if (
            warning.code === 'MODULE_LEVEL_DIRECTIVE' &&
            typeof warning.message === 'string' &&
            warning.message.includes('"use client"')
          ) {
            return;
          }
          defaultHandler(warning);
        },
        output: {
          compact: true,
          manualChunks(id) {
            const normalized = id.replace(/\\/g, '/');
            if (!normalized.includes('/node_modules/')) return undefined;
            if (normalized.includes('/node_modules/mapbox-gl/')) return 'vendor-mapbox';
            if (normalized.includes('/node_modules/@vis.gl/react-google-maps/')) return 'vendor-maps';
            if (
              normalized.includes('/node_modules/recharts/') ||
              normalized.includes('/node_modules/d3-') ||
              normalized.includes('/node_modules/victory-vendor/') ||
              normalized.includes('/node_modules/topojson-client/') ||
              normalized.includes('/node_modules/us-atlas/')
            ) {
              return 'vendor-charts';
            }
            if (
              normalized.includes('/node_modules/jspdf/') ||
              normalized.includes('/node_modules/html2canvas/') ||
              normalized.includes('/node_modules/canvg/') ||
              normalized.includes('/node_modules/fflate/')
            ) {
              return 'vendor-pdf';
            }
            if (
              normalized.includes('/node_modules/@stripe/') ||
              normalized.includes('/node_modules/@paypal/')
            ) {
              return 'vendor-payments';
            }
            if (normalized.includes('/node_modules/@supabase/')) return 'vendor-supabase';
            if (
              normalized.includes('/node_modules/motion/') ||
              normalized.includes('/node_modules/framer-motion/')
            ) {
              return 'vendor-motion';
            }
            if (normalized.includes('/node_modules/lucide-react/')) return 'vendor-icons';
            if (normalized.includes('/node_modules/@capacitor/')) return 'vendor-capacitor';
            if (
              normalized.includes('/node_modules/react/') ||
              normalized.includes('/node_modules/react-dom/') ||
              normalized.includes('/node_modules/scheduler/')
            ) {
              return 'vendor-react';
            }
            return undefined;
          },
        },
      },
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modifyâfile watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
