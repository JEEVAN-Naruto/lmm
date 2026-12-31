import express from 'express';
import path from 'path';
import dotenv from 'dotenv';
import { getHealthPayload, runLabelAnalysis } from './api/_lib/vision';
import { createLocalApiRouter, DATA_DIR, getLocalDbStats } from './api/_lib/localDb';

// override: true so edits to .env always win over stale shell variables after restart
dotenv.config({ override: true });

// Default to strict 100% offline mode unless explicitly overridden with OFFLINE_MODE=false
if (!process.env.OFFLINE_MODE) {
  process.env.OFFLINE_MODE = 'true';
}

const PORT = Number(process.env.PORT) || 3000;
const HOST = process.env.HOST || '127.0.0.1';
const app = express();

// Enable large JSON payloads for base64 inspection images & local PDF/DOCX report archiving
app.use(express.json({ limit: '50mb' }));
app.use(express.urlencoded({ extended: true, limit: '50mb' }));

// Serve locally persisted inspection images & generated PDF/DOCX reports from disk
app.use('/uploads', express.static(path.join(DATA_DIR, 'uploads')));

// Local SQLite Persistence & Auth REST API (100% offline)
app.use('/api/local', createLocalApiRouter());

// GET /api/health — reports offline status, local OCR engine, and SQLite DB diagnostics
app.get('/api/health', (_req, res) => {
  res.json({
    ...getHealthPayload(),
    local_db: getLocalDbStats(),
  });
});

// POST /api/ai/analyze-labels — offline local OCR / local Vision LLM pipeline
app.post('/api/ai/analyze-labels', async (req, res) => {
  try {
    const result = await runLabelAnalysis(req.body || {}, req.headers as Record<string, any>);
    res.status(result.status).json(result.body);
  } catch (error: any) {
    console.error('AI Analysis Pipeline Error:', error);
    res.status(500).json({
      error: 'Internal server error during label analysis',
      message: error?.message || 'An unexpected error occurred.',
    });
  }
});

// Vite Middleware & Static Serving Setup
async function startServer() {
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), 'dist');
    // Ensure sw.js and index.html are never served stale by browser HTTP cache across rebuilds
    app.get(['/sw.js', '/asset-manifest.json'], (req, res, next) => {
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
      next();
    });
    app.use(express.static(distPath));
    app.get('*', (req, res) => {
      const isStaticAsset =
        req.path.startsWith('/assets/') ||
        req.path.startsWith('/ocr/') ||
        req.path.startsWith('/api/') ||
        /\.(js|mjs|css|wasm|gz|map|json|png|jpg|jpeg|svg|webp|ico|woff2?)$/i.test(req.path);

      if (isStaticAsset) {
        // If user opened or refreshed an old /assets/*.js URL directly in the browser address bar, redirect to '/'
        const isTopDocumentNav =
          req.headers['sec-fetch-dest'] === 'document' ||
          (req.headers['sec-fetch-mode'] === 'navigate' && (req.headers.accept || '').includes('text/html'));
        if (isTopDocumentNav && !req.path.startsWith('/api/')) {
          res.redirect(302, '/');
          return;
        }
        res.status(404).type('text/plain').send('Static asset not found');
        return;
      }

      res.setHeader('Cache-Control', 'no-cache');
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, HOST, () => {
    const health = getHealthPayload();
    const dbStats = getLocalDbStats();
    const providers = health.providers_configured
      .map((p) => `${p.provider}:${p.model}`)
      .join(' -> ');
    console.log(`Truth_in Offline Server running on http://localhost:${PORT}`);
    console.log(`Offline Mode: ${health.offline_mode ? 'ENABLED (100% Local)' : 'HYBRID'}`);
    console.log(`Local SQLite DB: ${dbStats.db_path}`);
    console.log(`Vision / OCR Pipeline: ${providers}`);
  });
}

startServer();
