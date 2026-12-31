// Offline word-level OCR for every platform. Supplies the word boxes and real confidences that
// evidence crops depend on, using the same English model the browser fallback ships with.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import type { OcrWord } from '../../src/services/evidence.js';

type Mode = 'auto' | 'sparse' | 'line';
const PSM: Record<Mode, string> = { auto: '3', sparse: '11', line: '7' };
const IS_SERVERLESS = Boolean(process.env.VERCEL || process.env.AWS_LAMBDA_FUNCTION_NAME);
const POOL_SIZE = IS_SERVERLESS ? 1 : Math.max(1, Math.min(3, Math.floor(os.cpus().length / 4)));

const pools = new Map<Mode, Promise<any>>();
let singleWorkerPromise: Promise<{ worker: any; mode: Mode | null }> | null = null;
let singleQueue: Promise<any> = Promise.resolve();

function modelDir(): string {
  const candidates = [
    path.join(process.cwd(), 'public/ocr'),
    path.join(process.cwd(), 'dist/ocr'),
  ];
  try {
    if (typeof import.meta?.url === 'string' && import.meta.url) {
      const here = path.dirname(fileURLToPath(import.meta.url));
      candidates.push(path.resolve(here, '../../public/ocr'), path.resolve(here, '../../dist/ocr'));
    }
  } catch {
    // ignore in CJS bundles where import.meta.url is absent
  }
  const dir = candidates.find((d) => fs.existsSync(path.join(d, 'eng.traineddata.gz')));
  if (!dir) throw new Error(`Offline OCR model eng.traineddata.gz was not found (checked ${candidates.join(', ')}).`);
  return dir;
}

async function createSafeWorker(mode?: Mode): Promise<any> {
  const { createWorker } = await import('tesseract.js');
  let timer: ReturnType<typeof setTimeout> | undefined;
  let rejectEarly: ((err: Error) => void) | null = null;
  let lastStage = 'spawning worker';
  const earlyFailure = new Promise<never>((_, reject) => {
    rejectEarly = reject;
    timer = setTimeout(() => reject(new Error(`Tesseract worker initialization timed out after 20s (last stage: ${lastStage})`)), 20_000);
    timer.unref?.();
  });
  const worker = await Promise.race([
    createWorker('eng', 1, {
      langPath: modelDir(),
      gzip: true,
      cacheMethod: 'none',
      logger: (m: any) => {
        if (m?.status) lastStage = `${m.status} ${Math.round((m.progress || 0) * 100)}%`;
      },
      errorHandler: (err: any) => {
        rejectEarly?.(err instanceof Error ? err : new Error(String(err)));
      },
    }),
    earlyFailure,
  ]).finally(() => {
    if (timer) clearTimeout(timer);
  });
  if (IS_SERVERLESS) {
    // Let serverless containers freeze/exit cleanly when no OCR job is in flight.
    (worker as any)?.worker?.unref?.();
  }
  if (mode) {
    await worker.setParameters({
      tessedit_pageseg_mode: PSM[mode] as any,
      preserve_interword_spaces: '1',
      user_defined_dpi: '300',
    });
  }
  return worker;
}

function getSingleWorker(): Promise<{ worker: any; mode: Mode | null }> {
  if (!singleWorkerPromise) {
    singleWorkerPromise = createSafeWorker().then((worker) => ({ worker, mode: null as Mode | null }));
    singleWorkerPromise.catch(() => {
      singleWorkerPromise = null;
    });
  }
  return singleWorkerPromise;
}

function pool(mode: Mode): Promise<any> {
  let p = pools.get(mode);
  if (!p) {
    p = (async () => {
      const { createScheduler } = await import('tesseract.js');
      const scheduler = createScheduler();
      await Promise.all(
        Array.from({ length: POOL_SIZE }, async () => {
          const worker = await createSafeWorker(mode);
          scheduler.addWorker(worker);
        })
      );
      return scheduler;
    })();
    p.catch(() => pools.delete(mode));
    pools.set(mode, p);
  }
  return p;
}

/** Stops the OCR worker threads so short-lived processes can exit. */
export async function shutdownOcr() {
  const all = [...pools.values()];
  pools.clear();
  const single = singleWorkerPromise;
  singleWorkerPromise = null;
  await Promise.all([
    ...all.map((p) => p.then((s) => s.terminate()).catch(() => {})),
    single ? single.then(({ worker }) => worker.terminate()).catch(() => {}) : Promise.resolve(),
  ]);
}

async function runRecognize(image: Buffer, mode: Mode): Promise<any> {
  if (IS_SERVERLESS) {
    const task = singleQueue.then(async () => {
      const entry = await getSingleWorker();
      if (entry.mode !== mode) {
        await entry.worker.setParameters({
          tessedit_pageseg_mode: PSM[mode] as any,
          preserve_interword_spaces: '1',
          user_defined_dpi: '300',
        });
        entry.mode = mode;
      }
      return entry.worker.recognize(image, {}, { text: true, blocks: true });
    });
    singleQueue = task.catch(() => {});
    return task;
  }
  return (await pool(mode)).addJob('recognize', image, {}, { text: true, blocks: true });
}

async function recognize(image: Buffer, mode: Mode): Promise<{ text: string; words: OcrWord[] }> {
  const meta = await sharp(image).metadata();
  const w = meta.width || 1;
  const h = meta.height || 1;
  const { data } = await runRecognize(image, mode);
  const words: OcrWord[] = [];
  for (const block of data.blocks || []) {
    for (const para of block.paragraphs || []) {
      for (const line of para.lines || []) {
        for (const word of line.words || []) {
          const b = word.bbox;
          words.push({
            text: word.text,
            confidence: Math.max(0, Math.min(1, word.confidence / 100)),
            bbox: { x: b.x0 / w, y: b.y0 / h, w: (b.x1 - b.x0) / w, h: (b.y1 - b.y0) / h },
          });
        }
      }
    }
  }
  return { text: String(data.text || '').trim(), words };
}

export interface PageOcr {
  text: string;
  words: OcrWord[];
}

/** Coarse pass: layout-aware reading plus a sparse pass that adds words the first one missed. */
export async function ocrPage(working: Buffer): Promise<PageOcr> {
  const meta = await sharp(working).metadata();
  const edge = Math.max(meta.width || 1, meta.height || 1);
  const target = IS_SERVERLESS ? Math.min(1800, Math.max(edge, 1400)) : Math.min(3200, Math.max(edge, 2000));
  const img = await sharp(working)
    .resize({ width: target, height: target, fit: 'inside', kernel: 'cubic' })
    .greyscale()
    .png({ compressionLevel: 1 })
    .toBuffer();
  if (IS_SERVERLESS) {
    const auto = await recognize(img, 'auto');
    if (auto.words.filter((w) => w.confidence >= 0.4).length >= 20) {
      return { text: auto.text, words: auto.words.filter((w) => w.confidence >= 0.2) };
    }
    const sparse = await recognize(img, 'sparse');
    const covered = (w: OcrWord) =>
      auto.words.some((a) => {
        const cx = w.bbox.x + w.bbox.w / 2;
        const cy = w.bbox.y + w.bbox.h / 2;
        return cx >= a.bbox.x && cx <= a.bbox.x + a.bbox.w && cy >= a.bbox.y && cy <= a.bbox.y + a.bbox.h;
      });
    const extra = sparse.words.filter((w) => w.confidence >= 0.4 && !covered(w));
    return { text: auto.text, words: [...auto.words.filter((w) => w.confidence >= 0.2), ...extra] };
  }
  const [auto, sparse] = await Promise.all([recognize(img, 'auto'), recognize(img, 'sparse')]);
  const covered = (w: OcrWord) =>
    auto.words.some((a) => {
      const cx = w.bbox.x + w.bbox.w / 2;
      const cy = w.bbox.y + w.bbox.h / 2;
      return cx >= a.bbox.x && cx <= a.bbox.x + a.bbox.w && cy >= a.bbox.y && cy <= a.bbox.y + a.bbox.h;
    });
  const extra = sparse.words.filter((w) => w.confidence >= 0.4 && !covered(w));
  return { text: auto.text, words: [...auto.words.filter((w) => w.confidence >= 0.2), ...extra] };
}

/**
 * Roughly, how many letters of real-looking words can be read, and whether they run up or down the page.
 * Tesseract can read a quarter-turned page as it is, but single-line crops from it would be sideways.
 */
export async function readability(image: Buffer): Promise<{ letters: number; sideways: boolean }> {
  const { width = 1, height = 1 } = await sharp(image).metadata();
  const words = (await recognize(image, 'auto')).words.filter((w) => w.confidence > 0.7 && /^[a-z]{3,}[.,:;)]?$/i.test(w.text));
  const tall = words.filter((w) => w.bbox.h * height > w.bbox.w * width);
  return { letters: words.reduce((n, w) => n + w.text.length, 0), sideways: tall.length > words.length / 2 };
}

/** Fine pass over a small, already prepared single-line crop. */
export async function ocrLine(image: Buffer): Promise<{ text: string; confidence: number }> {
  const { text, words } = await recognize(image, 'line');
  const real = words.filter((w) => /[a-z0-9]/i.test(w.text));
  return { text, confidence: real.length ? real.reduce((a, w) => a + w.confidence, 0) / real.length : 0 };
}

export async function plainLineCrop(crop: Buffer): Promise<Buffer> {
  return sharp(crop)
    .greyscale()
    .resize({ height: 64, kernel: 'lanczos3' })
    .normalise()
    .extend({ top: 10, bottom: 10, left: 10, right: 10, background: '#ffffff' })
    .png()
    .toBuffer();
}
