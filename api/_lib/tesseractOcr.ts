// Offline word-level OCR for every platform. Supplies the word boxes and real confidences that
// evidence crops depend on, using the same English model the browser fallback ships with.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import type { OcrWord } from '../../src/services/evidence.js';

type Mode = 'auto' | 'sparse' | 'line';
const PSM: Record<Mode, string> = { auto: '3', sparse: '11', line: '7' };
const POOL_SIZE = Math.max(1, Math.min(3, Math.floor(os.cpus().length / 4)));

const pools = new Map<Mode, Promise<any>>();

function modelDir(): string {
  const dir = ['public/ocr', 'dist/ocr'].map((d) => path.join(process.cwd(), d)).find((d) => fs.existsSync(path.join(d, 'eng.traineddata.gz')));
  if (!dir) throw new Error('Offline OCR model eng.traineddata.gz was not found in public/ocr or dist/ocr.');
  return dir;
}

function pool(mode: Mode): Promise<any> {
  let p = pools.get(mode);
  if (!p) {
    p = (async () => {
      const { createWorker, createScheduler } = await import('tesseract.js');
      const scheduler = createScheduler();
      await Promise.all(
        Array.from({ length: POOL_SIZE }, async () => {
          const worker = await createWorker('eng', 1, { langPath: modelDir(), gzip: true, cacheMethod: 'none' });
          await worker.setParameters({ tessedit_pageseg_mode: PSM[mode] as any, preserve_interword_spaces: '1', user_defined_dpi: '300' });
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
  await Promise.all(all.map((p) => p.then((s) => s.terminate()).catch(() => {})));
}

async function recognize(image: Buffer, mode: Mode): Promise<{ text: string; words: OcrWord[] }> {
  const meta = await sharp(image).metadata();
  const w = meta.width || 1;
  const h = meta.height || 1;
  const { data } = await (await pool(mode)).addJob('recognize', image, {}, { text: true, blocks: true });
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
  const target = Math.min(3200, Math.max(edge, 2000));
  const img = await sharp(working)
    .resize({ width: target, height: target, fit: 'inside', kernel: 'cubic' })
    .greyscale()
    .png({ compressionLevel: 1 })
    .toBuffer();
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
