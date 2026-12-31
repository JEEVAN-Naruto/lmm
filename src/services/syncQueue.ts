import type { AuditEvent, Inspection, InspectionImage } from '../types';
import { isSupabaseConfigured, supabase } from '../supabase/client';
import { offlineStorage, type SyncItem } from './offlineStorage';

/**
 * Durable outbox. Every write is stored on the device first and then delivered; an item leaves the
 * queue only after each backend accepted it. All deliveries are idempotent, so a retry after a lost
 * response cannot duplicate or overwrite anything.
 */

type Outcome = 'done' | 'retry' | 'rejected';
let flushing: Promise<void> | null = null;
let again = false;
let serverReachable = true;
const listeners = new Set<() => void>();
const notify = () => listeners.forEach((l) => l());

export const isServerReachable = () => serverReachable;
export function onQueueChange(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

async function postLocal(method: string, path: string, body: unknown): Promise<{ outcome: Outcome; data?: any; error?: string }> {
  let res: Response;
  try {
    res = await fetch(`/api/local${path}`, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  } catch {
    serverReachable = false;
    return { outcome: 'retry', error: 'Server not reachable' };
  }
  serverReachable = true;
  const json = (res.headers.get('content-type') || '').includes('application/json');
  // A hosted build has no /api/local backend; there Supabase is the store of record.
  if (!json && (res.ok || res.status === 404 || res.status === 405)) {
    return isSupabaseConfigured ? { outcome: 'done' } : { outcome: 'retry', error: 'No storage backend' };
  }
  if (res.ok) return { outcome: 'done', data: await res.json() };
  if (res.status >= 500 || res.status === 429 || res.status === 408) return { outcome: 'retry', error: `HTTP ${res.status}` };
  const message = json ? (await res.json().catch(() => ({}))).error : undefined;
  return { outcome: 'rejected', error: message || `HTTP ${res.status}` };
}

const dataUrlToBlob = (url: string) => fetch(url).then((r) => r.blob());

const cloudInspection = (i: Inspection) => ({
  id: i.id,
  inspection_id: i.inspection_id,
  inspector_id: i.inspector_id,
  product_id: i.product_id?.startsWith('custom-') ? null : i.product_id || null,
  inspection_date: i.inspection_date,
  status: i.status,
  compliance_score: i.compliance_score,
  notes: i.notes,
  workflow_state: i.workflow_state ?? null,
  premise: i.premise ?? null,
  tamper_checklist: i.tamper_checklist ?? null,
  extraction_result: i.extraction_result ?? null,
  evaluation_results: i.evaluation_results ?? null,
  compliance_summary: i.compliance_summary ?? null,
  finalized_at: i.finalized_at ?? null,
  finalized_by: i.finalized_by ?? null,
  updated_at: i.updated_at,
});

async function sendToCloud(item: SyncItem): Promise<string | null> {
  if (!isSupabaseConfigured || !supabase) return null;
  if (item.kind === 'image') {
    const img = await offlineStorage.getImage(item.ref!);
    if (!img) return null;
    if (img.image_url.startsWith('data:')) {
      const { error } = await supabase.storage
        .from('inspection-images')
        .upload(img.storage_path!, await dataUrlToBlob(img.image_url), { contentType: img.mime_type, upsert: false });
      if (error && !/exists|duplicate/i.test(error.message)) return error.message;
    }
    const { error } = await supabase.from('inspection_images').upsert(
      {
        id: img.id, inspection_id: img.inspection_id, image_url: '', storage_path: img.storage_path, image_type: img.image_type,
        file_name: img.file_name, mime_type: img.mime_type, file_size: img.file_size, width: img.width, height: img.height,
        quality_warning: img.quality_warning, capture: img.capture ?? null, uploaded_at: img.uploaded_at,
      },
      { onConflict: 'id', ignoreDuplicates: true }
    );
    return error?.message ?? null;
  }
  const { error } =
    item.kind === 'audit'
      ? await supabase.from('audit_log').upsert(item.body as AuditEvent, { onConflict: 'event_id', ignoreDuplicates: true })
      : await supabase.from('inspections').upsert(cloudInspection(item.body as Inspection), { onConflict: 'id' });
  return error?.message ?? null;
}

async function deliver(item: SyncItem): Promise<Outcome> {
  if (!item.local_done) {
    let result: Awaited<ReturnType<typeof postLocal>>;
    if (item.kind === 'image') {
      const img = await offlineStorage.getImage(item.ref!);
      if (!img) return 'done'; // removed by the officer before it was ever sent
      result = await postLocal('POST', '/images', img);
      // Keep the device copy until the cloud also has it.
      if (result.outcome === 'done' && result.data?.image_url && !isSupabaseConfigured) {
        await offlineStorage.saveImage({ ...img, image_url: result.data.image_url });
      }
    } else if (item.kind === 'audit') {
      result = await postLocal('POST', '/audit', item.body);
    } else {
      result = await postLocal('POST', '/inspections', item.body);
    }
    if (result.outcome !== 'done') {
      item.last_error = result.error;
      return result.outcome;
    }
    item.local_done = true;
  }
  const cloudError = await sendToCloud(item).catch((e) => String(e?.message || e));
  if (cloudError) {
    item.last_error = cloudError;
    return 'retry';
  }
  return 'done';
}

async function run(force: boolean) {
  const items = await offlineStorage.listQueue();
  for (const item of items) {
    if (item.rejected || (!force && item.next_at > Date.now())) {
      if (item.rejected) continue;
      break; // later items may depend on this one
    }
    const outcome = await deliver(item);
    if (outcome === 'done') {
      await offlineStorage.removeQueued(item);
    } else {
      item.rejected = outcome === 'rejected';
      if (serverReachable) {
        // The server answered with a problem: back off. Being offline is normal and is simply retried soon.
        item.attempts++;
        item.next_at = Date.now() + Math.min(300_000, 2000 * 2 ** Math.min(item.attempts, 8));
      } else {
        item.next_at = Date.now() + 5000;
      }
      await offlineStorage.updateQueued(item);
      if (outcome === 'retry') break;
    }
  }
}

/** Delivers what is due. Concurrent callers share one run, and the last one is guaranteed a fresh pass. */
export function flushQueue(force = true): Promise<void> {
  if (flushing) {
    again = true;
    return flushing;
  }
  flushing = (async () => {
    do {
      again = false;
      await run(force);
    } while (again);
  })().finally(() => {
    flushing = null;
    notify();
  });
  return flushing;
}

export async function enqueue(item: Pick<SyncItem, 'key' | 'kind' | 'inspection_id'> & Partial<Pick<SyncItem, 'ref' | 'body'>>): Promise<void> {
  await offlineStorage.putQueued({ attempts: 0, next_at: 0, ...item });
  notify();
  await flushQueue();
}

export async function pendingItems(): Promise<SyncItem[]> {
  return offlineStorage.listQueue();
}

export function imageItem(img: InspectionImage) {
  return { key: `image:${img.id}`, kind: 'image' as const, inspection_id: img.inspection_id, ref: img.id };
}
