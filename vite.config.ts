import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import {readFileSync} from 'node:fs';
import path from 'path';
import {defineConfig, type Plugin} from 'vite';
import {VitePWA} from 'vite-plugin-pwa';

// Hallmark gate 20: the Hallmark stamp must be CSS line 1. The source
// `src/index.css` already has it on line 1, but the Tailwind build prepends
// its own license comment, so the stamp lands on line 2 of the built CSS.
// This plugin moves the stamp (read from the source file, single source of
// truth) to the very start of every emitted CSS asset that contains it,
// leaving all other content — including the Tailwind license — intact.
function hallmarkStampFirst(): Plugin {
  return {
    name: 'hallmark-stamp-first',
    generateBundle(_options, bundle) {
      const stamp = readFileSync('src/index.css', 'utf8').split('\n')[0];
      if (!stamp.startsWith('/*! Hallmark:') && !stamp.startsWith('/* Hallmark:')) return;
      for (const chunk of Object.values(bundle)) {
        if (chunk.type !== 'asset' || !chunk.fileName.endsWith('.css')) continue;
        if (typeof chunk.source !== 'string') continue;
        const source = chunk.source as string;
        if (!source.includes(stamp) || source.startsWith(stamp)) continue;
        const index = source.indexOf(stamp);
        chunk.source = `${stamp}\n${source.slice(0, index)}${source.slice(index + stamp.length)}`;
      }
    },
  };
}

export default defineConfig(() => {
  return {
    plugins: [
      react(),
      tailwindcss(),
      hallmarkStampFirst(),
      VitePWA({
        registerType: 'autoUpdate',
        injectRegister: false,
        manifest: false,
        includeAssets: ['favicon.svg'],
        workbox: {
          globPatterns: ['**/*.{js,css,html,svg,png,ico,woff2}'],
          navigateFallback: '/index.html',
          navigateFallbackDenylist: [/\/api\//],
          cleanupOutdatedCaches: true,
          // W-M12: autoUpdate (skipWaiting+clientsClaim) let a NEW service
          // worker take over mid-session while React.lazy boards were still
          // requesting OLD chunks → "Failed to fetch dynamically imported
          // module" after every deploy. With skipWaiting:false the old SW
          // serves a consistent old bundle until every tab closes; the
          // chunk-error reload handler in src/main.tsx is the safety net.
          skipWaiting: false,
          clientsClaim: false,
          maximumFileSizeToCacheInBytes: 3 * 1024 * 1024,
          // API requests go to the network so responses cannot be reused across sessions.
        },
      }),
    ],
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify-file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
    build: {
      chunkSizeWarningLimit: 600,
      rollupOptions: {
        output: {
          manualChunks(id: string) {
            if (id.includes('node_modules/leaflet')) {
              return 'leaflet';
            }
            if (id.includes('node_modules/@sentry')) {
              return 'sentry';
            }
            if (id.includes('node_modules')) {
              return 'vendor';
            }
            return undefined;
          },
        },
      },
    },
  };
});
