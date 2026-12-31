// Vercel Node serverless function: POST /api/ai/analyze-labels
// The full OCR pipeline (provider fallback, prompts, normalization) lives in
// api/_lib/vision.ts and is shared with the local Express server (server.ts).
import { runLabelAnalysis } from '../_lib/vision.js';

export default async function handler(req: any, res: any) {
  if (req.method !== 'POST') {
    res.status(405).json({ error: 'Method not allowed', message: 'Use POST.' });
    return;
  }

  try {
    const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : req.body || {};
    const result = await runLabelAnalysis(body, req.headers || {});
    res.status(result.status).json(result.body);
  } catch (error: any) {
    console.error('AI Analysis Pipeline Error:', error);
    res.status(500).json({
      error: 'Internal server error during label analysis',
      message: error?.message || 'An unexpected error occurred.',
    });
  }
}
