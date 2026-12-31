// Vercel Node serverless function: POST /api/ai/analyze-labels
// The full OCR pipeline (provider fallback, prompts, normalization) lives in
// api/_lib/vision.ts and is shared with the local Express server (server.ts).
import { runLabelAnalysis } from '../_lib/vision.js';
import { shutdownOcr } from '../_lib/tesseractOcr.js';

export default async function handler(req: any, res: any) {
  if (req.method !== 'POST') {
    res.status(405).json({ error: 'Method not allowed', message: 'Use POST.' });
    return;
  }

  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : req.body || {};
    const result = await Promise.race([
      runLabelAnalysis(body, req.headers || {}),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error('Label analysis timed out on serverless runtime (50s limit)')), 50_000);
        timer.unref?.();
      }),
    ]);
    res.status(result.status).json(result.body);
  } catch (error: any) {
    console.error('AI Analysis Pipeline Error:', error);
    if (String(error?.message || '').includes('timed out')) {
      await shutdownOcr().catch(() => {});
    }
    res.status(500).json({
      error: 'Internal server error during label analysis',
      message: error?.message || 'An unexpected error occurred.',
    });
  } finally {
    if (timer) clearTimeout(timer);
  }
}
