import type { QualityMetrics, QualityTier } from '../types/index.js';

/** Quality is always measured on a copy whose long edge is this many pixels, so thresholds are comparable. */
export const QUALITY_LONG_EDGE = 1000;

/** Glare map resolution used to compare burst frames. */
const GRID = 8;

export interface GrayImage {
  data: Uint8Array | Uint8ClampedArray; // one byte per pixel
  width: number;
  height: number;
}

export function measureQuality(img: GrayImage): QualityMetrics & { glare_grid: number[] } {
  const { data, width: w, height: h } = img;
  let sum = 0;
  let sumSq = 0;
  let glare = 0;
  const cell = new Array(GRID * GRID).fill(0);
  const ink = new Array(GRID * GRID).fill(0);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const v = data[y * w + x];
      sum += v;
      sumSq += v * v;
    }
  }
  const n = w * h;
  const mean = sum / n;
  const std = Math.sqrt(Math.max(0, sumSq / n - mean * mean));

  // Laplacian variance, taken per tile: labels have large plain areas, so the sharpest tiles are what matters.
  const tiles = Array.from({ length: GRID * GRID }, () => ({ s: 0, q: 0, n: 0 }));
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      const lap = data[i - 1] + data[i + 1] + data[i - w] + data[i + w] - 4 * data[i];
      const t = Math.floor((y * GRID) / h) * GRID + Math.floor((x * GRID) / w);
      tiles[t].s += lap;
      tiles[t].q += lap * lap;
      tiles[t].n++;
      if (data[i] < 150) ink[t]++;
      // Specular glare: saturated AND locally flat. White paper stays below 250 or carries texture.
      if (data[i] >= 252 && Math.abs(lap) <= 2) {
        glare++;
        cell[t]++;
      }
    }
  }
  const vars = tiles.map((t) => (t.n ? t.q / t.n - (t.s / t.n) ** 2 : 0)).sort((a, b) => b - a);
  const sharpness = vars.slice(0, 16).reduce((a, b) => a + b, 0) / 16;
  // White paper is not glare. Glare wipes out print, so if most bright tiles still show dark ink, it is paper.
  const tileArea = n / (GRID * GRID);
  const bright = cell.map((_, i) => i).filter((i) => cell[i] / tileArea > 0.3);
  const isPaper = mean > 215 || bright.filter((i) => ink[i] / tileArea > 0.01).length > bright.length / 2;
  const glareRatio = isPaper ? 0 : glare / n;
  return {
    sharpness: Math.round(sharpness * 10) / 10,
    glare_ratio: Math.round(glareRatio * 1000) / 1000,
    brightness: Math.round(mean * 10) / 10,
    contrast: Math.round(std * 10) / 10,
    glare_grid: cell.map((c) => (isPaper ? 0 : c / tileArea)),
  };
}

export function triageQuality(m: QualityMetrics): { tier: QualityTier; reasons: string[] } {
  const reject: string[] = [];
  if (m.contrast < 6) reject.push('No visible detail (lens blocked, blackout or whiteout)');
  else if (m.sharpness < 12) reject.push('Extreme blur or smear');
  if (m.glare_ratio > 0.6) reject.push('Glare covers most of the frame');
  if (reject.length) return { tier: 'HARD_REJECT', reasons: reject };

  const enhance: string[] = [];
  if (m.sharpness < 120) enhance.push('Mild blur');
  if (m.glare_ratio > 0.01) enhance.push('Partial glare');
  if (m.brightness < 70) enhance.push('Dim lighting');
  if (m.contrast < 25) enhance.push('Low contrast');
  return enhance.length ? { tier: 'ENHANCE', reasons: enhance } : { tier: 'PASS', reasons: [] };
}

/**
 * Picks the sharpest burst frame, plus one complementary frame when it shows a region the best frame lost to glare.
 */
export function selectBurstFrames(frames: Array<ReturnType<typeof measureQuality>>): number[] {
  if (frames.length === 0) return [];
  const score = (f: QualityMetrics) => f.sharpness * (1 - Math.min(0.9, f.glare_ratio * 3));
  const order = frames.map((_, i) => i).sort((a, b) => score(frames[b]) - score(frames[a]));
  const best = order[0];
  const lost = frames[best].glare_grid.map((g, i) => (g > 0.25 ? i : -1)).filter((i) => i >= 0);
  if (lost.length === 0) return [best];
  const recovers = (i: number) => lost.filter((c) => frames[i].glare_grid[c] < 0.08).length;
  const second = order
    .slice(1)
    .filter((i) => frames[i].sharpness > frames[best].sharpness * 0.6 && recovers(i) >= lost.length / 2)
    .sort((a, b) => recovers(b) - recovers(a))[0];
  return second === undefined ? [best] : [best, second];
}
