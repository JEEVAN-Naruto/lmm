import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import { defineConfig, Plugin } from 'vite';

/** Emits dist/asset-manifest.json and stamps dist/sw.js so every compiled asset + local WASM OCR file is pre-cached offline. */
function offlineAssetManifestPlugin(): Plugin {
  return {
    name: 'offline-asset-manifest',
    writeBundle(options, bundle) {
      const outDir = options.dir || path.resolve(__dirname, 'dist');
      const bundleAssets = Object.keys(bundle)
        .filter((f) => /\.(js|css|html|svg|png|woff2?)$/i.test(f) && !f.endsWith('.map'))
        .map((f) => '/' + f.replace(/\\/g, '/'));

      const ocrPrecache = [
        '/ocr/worker.min.js',
        '/ocr/eng.traineddata.gz',
        '/ocr/tesseract-core-relaxedsimd-lstm.wasm.js',
        '/ocr/tesseract-core-relaxedsimd-lstm.wasm',
        '/ocr/tesseract-core-simd-lstm.wasm.js',
        '/ocr/tesseract-core-simd-lstm.wasm',
        '/ocr/tesseract-core-lstm.wasm.js',
        '/ocr/tesseract-core-lstm.wasm',
      ];

      const allPrecache = Array.from(
        new Set([
          '/',
          '/index.html',
          '/manifest.webmanifest',
          '/icon.svg',
          '/icon-192.png',
          '/icon-512.png',
          '/icon-maskable-512.png',
          '/logo.png',
          ...bundleAssets,
          ...ocrPrecache,
        ])
      );

      const generatedAt = new Date().toISOString();
      const cacheName = `lm-scanner-offline-v3-${Date.now()}`;

      fs.writeFileSync(
        path.join(outDir, 'asset-manifest.json'),
        JSON.stringify({ generatedAt, cacheName, assets: allPrecache }, null, 2)
      );

      const swPath = path.join(outDir, 'sw.js');
      if (fs.existsSync(swPath)) {
        let swSource = fs.readFileSync(swPath, 'utf8');
        swSource = swSource.replace('__SW_CACHE_NAME__', cacheName);
        swSource = swSource.replace(
          /\/\* __SW_PRECACHE_URLS__ \*\/[\s\S]*?\/\* __END_SW_PRECACHE_URLS__ \*\//,
          JSON.stringify(allPrecache, null, 2)
        );
        fs.writeFileSync(swPath, swSource, 'utf8');
      }
    },
  };
}

export default defineConfig(() => {
  return {
    plugins: [react(), tailwindcss(), offlineAssetManifestPlugin()],
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
    build: {
      rollupOptions: {
        output: {
          manualChunks(id) {
            if (!id.includes('node_modules')) return;
            const normalized = id.replace(/\\/g, '/');
            if (
              normalized.includes('/node_modules/react/') ||
              normalized.includes('/node_modules/react-dom/') ||
              normalized.includes('/node_modules/scheduler/')
            ) {
              return 'react-vendor';
            }
            if (normalized.includes('/node_modules/@supabase/')) {
              return 'supabase-vendor';
            }
            if (
              normalized.includes('/node_modules/lucide-react/') ||
              normalized.includes('/node_modules/motion/')
            ) {
              return 'ui-vendor';
            }
            if (
              normalized.includes('/node_modules/jspdf/') ||
              normalized.includes('/node_modules/jspdf-autotable/')
            ) {
              return 'pdf-vendor';
            }
            if (
              normalized.includes('/node_modules/docx/') ||
              normalized.includes('/node_modules/jszip/')
            ) {
              return 'docx-vendor';
            }
            if (normalized.includes('/node_modules/tesseract.js')) {
              return 'ocr-offline-vendor';
            }
          },
        },
      },
    },
  };
});
