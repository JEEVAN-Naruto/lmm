import { aiService } from './aiService';
import { dataService } from './dataService';
import { flushQueue, isServerReachable, pendingItems } from './syncQueue';

/** The inspection open on screen. Its officer drives extraction, so background sync leaves it alone. */
let activeInspectionId: string | null = null;
export const setActiveInspection = (id: string | null) => {
  activeInspectionId = id;
};

let extracting = false;

/** Queued -> Extracted: reads photos that were captured offline once they have reached the server. */
async function extractDelivered() {
  if (extracting || !isServerReachable()) return;
  extracting = true;
  try {
    const waiting = new Set((await pendingItems()).map((i) => i.inspection_id));
    for (const insp of await dataService.getInspections()) {
      if (
        insp.workflow_state !== 'captured_offline' ||
        insp.extraction_result ||
        insp.finalized_at ||
        waiting.has(insp.inspection_id) ||
        insp.inspection_id === activeInspectionId
      )
        continue;
      const images = await dataService.getInspectionImages(insp.inspection_id);
      if (images.length === 0) continue;
      try {
        const result = await aiService.analyzeInspectionLabels(insp.inspection_id, images);
        await dataService.saveInspectionExtraction(insp.inspection_id, result);
        await dataService.recordAudit(insp.inspection_id, 'EXTRACTED', insp.inspector_id, aiService.auditSummary(result));
      } catch (e) {
        console.warn('Background extraction failed; the officer can run it from the draft:', e);
        await dataService.updateInspection(insp.id, {}); // moves it to "queued"
      }
    }
  } finally {
    extracting = false;
  }
}

export function startSync(): () => void {
  const tick = async (force: boolean) => {
    await flushQueue(force).catch((e) => console.warn('Sync failed:', e));
    await extractDelivered().catch((e) => console.warn('Background extraction failed:', e));
  };
  const onOnline = () => void tick(true);
  window.addEventListener('online', onOnline);
  const timer = setInterval(() => void tick(false), 15_000);
  void tick(true);
  return () => {
    window.removeEventListener('online', onOnline);
    clearInterval(timer);
  };
}
