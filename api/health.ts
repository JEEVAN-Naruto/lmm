// Vercel Node serverless function: GET /api/health
// Shares provider detection with server.ts via api/_lib/vision.ts.
import { getHealthPayload } from './_lib/vision.js';

export default async function handler(req: any, res: any) {
  res.status(200).json(getHealthPayload());
}
