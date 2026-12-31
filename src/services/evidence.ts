import type { NormalizedBox } from '../types/index.js';

export interface OcrWord {
  text: string;
  confidence: number; // 0..1
  bbox: NormalizedBox;
}

const squash = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');

export function unionBoxes(boxes: NormalizedBox[]): NormalizedBox {
  const x = Math.min(...boxes.map((b) => b.x));
  const y = Math.min(...boxes.map((b) => b.y));
  const r = Math.max(...boxes.map((b) => b.x + b.w));
  const d = Math.max(...boxes.map((b) => b.y + b.h));
  return { x, y, w: r - x, h: d - y };
}

export function padBox(b: NormalizedBox, ratio: number): NormalizedBox {
  const x = Math.max(0, b.x - b.w * ratio);
  const y = Math.max(0, b.y - b.h * ratio);
  return {
    x,
    y,
    w: Math.min(1, b.x + b.w * (1 + ratio)) - x,
    h: Math.min(1, b.y + b.h * (1 + ratio)) - y,
  };
}

/**
 * Finds the run of OCR words that spells `text`, returning its box and mean confidence.
 * Matching ignores case, spacing and punctuation but never characters, so a value that
 * the engine did not actually read has no evidence.
 */
export function locateText(
  words: OcrWord[],
  text: string | null | undefined
): { bbox: NormalizedBox; confidence: number } | null {
  const target = squash(String(text ?? ''));
  if (target.length < 1) return null;
  const parts = words.map((w) => squash(w.text));
  let best: { from: number; to: number } | null = null;
  for (let i = 0; i < parts.length; i++) {
    if (!parts[i]) continue;
    let acc = '';
    for (let j = i; j < parts.length && acc.length < target.length + 24; j++) {
      acc += parts[j];
      if (acc === target || (target.length >= 4 && acc.includes(target))) {
        if (!best || j - i < best.to - best.from) best = { from: i, to: j };
        break;
      }
      if (acc.length >= target.length && !acc.includes(target)) {
        if (target.length < 4 || acc.length > target.length + 20) break;
      }
    }
  }
  if (!best) return null;
  const hit = words.slice(best.from, best.to + 1).filter((w) => squash(w.text));
  return {
    bbox: unionBoxes(hit.map((w) => w.bbox)),
    confidence: hit.reduce((a, w) => a + w.confidence, 0) / hit.length,
  };
}

/** Longest leading chunk of a long passage (ingredients, addresses) that can be located. */
export function locatePassage(words: OcrWord[], text: string | null | undefined) {
  const tokens = String(text ?? '').split(/\s+/).filter(Boolean);
  const whole = locateText(words, tokens.join(' '));
  if (whole || tokens.length < 6) return whole;
  const head = locateText(words, tokens.slice(0, 4).join(' '));
  const tail = locateText(words, tokens.slice(-4).join(' '));
  if (head && tail && tail.bbox.y >= head.bbox.y) {
    return { bbox: unionBoxes([head.bbox, tail.bbox]), confidence: Math.min(head.confidence, tail.confidence) };
  }
  return head || tail;
}

/**
 * Rebuilds visual rows from word boxes so a pre-printed label on the left is read together with
 * the inkjet value stamped beside it, even when the OCR engine put them in separate blocks.
 */
export function pairRows(words: OcrWord[]): string {
  const rows: OcrWord[][] = [];
  for (const w of [...words].filter((x) => squash(x.text) || /[₹:/.-]/.test(x.text)).sort((a, b) => a.bbox.y - b.bbox.y)) {
    const cy = w.bbox.y + w.bbox.h / 2;
    const row = rows.find((r) => {
      const ref = r[r.length - 1].bbox;
      return Math.abs(cy - (ref.y + ref.h / 2)) < Math.min(ref.h, w.bbox.h) * 0.6;
    });
    if (row) row.push(w);
    else rows.push([w]);
  }
  return rows
    .map((r) => r.sort((a, b) => a.bbox.x - b.bbox.x).map((w) => w.text).join(' '))
    .join('\n');
}
