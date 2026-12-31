// Stage 2 — QualityGate and deterministic restoration.
// Every operation is classical image processing on a working copy: nothing here can invent a digit.
// The uploaded original is only ever read.

import crypto from 'node:crypto';
import sharp from 'sharp';
import type { NormalizedBox, QualityMetrics, QualityTier } from '../../src/types/index.js';
import { measureQuality, triageQuality, QUALITY_LONG_EDGE } from '../../src/services/imageQuality.js';

export const ENHANCEMENT_VERSION = 'cv-restore-1.0';
const MAX_WORKING_EDGE = 3200;

export const sha256 = (data: Buffer | string) => crypto.createHash('sha256').update(data).digest('hex');

let cvPromise: Promise<any> | null = null;
export function getCv(): Promise<any> {
  if (!cvPromise) {
    let timer: ReturnType<typeof setTimeout> | undefined;
    cvPromise = Promise.race([
      import('@techstark/opencv-js').then(async (mod: any) => {
        const raw = mod.default ?? mod;
        const cv = typeof raw === 'function' ? await raw() : await raw;
        if (!cv.Mat) {
          await new Promise<void>((resolve) => {
            cv.onRuntimeInitialized = () => resolve();
          });
        }
        // The module is thenable-like in some builds; wrap it so awaiting callers never re-resolve it.
        return { cv };
      }),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error('OpenCV WASM initialization timed out after 15s')), 15_000);
        timer.unref?.();
      }),
    ]).finally(() => {
      if (timer) clearTimeout(timer);
    });
    cvPromise.catch(() => {
      cvPromise = null;
    });
  }
  return cvPromise.then((r) => r.cv);
}

/** Frees every Mat registered during `fn`; OpenCV WASM memory is not garbage collected. */
function withMats<T>(fn: (keep: <M>(m: M) => M) => T): T {
  const mats: any[] = [];
  try {
    return fn((m) => {
      mats.push(m);
      return m;
    });
  } finally {
    for (const m of mats) m.delete();
  }
}

export interface PreparedImage {
  /** Pixels the OCR engines read: the original when PASS, the restored copy otherwise. */
  working: Buffer;
  width: number;
  height: number;
  quality_tier: QualityTier;
  metrics: QualityMetrics;
  reasons: string[];
  input_sha256: string;
  enhanced_sha256?: string;
  transforms_applied: string[];
  /** Converts a box in the working copy to the upright original. */
  toOriginal: (box: NormalizedBox) => NormalizedBox;
}

export async function assessQuality(input: Buffer) {
  const { data, info } = await sharp(input)
    .rotate()
    .resize({ width: QUALITY_LONG_EDGE, height: QUALITY_LONG_EDGE, fit: 'inside', withoutEnlargement: true })
    .flatten({ background: '#ffffff' })
    .greyscale()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const { glare_grid: _grid, ...metrics } = measureQuality({ data, width: info.width, height: info.height });
  return { metrics, ...triageQuality(metrics) };
}

function applyHomography(m: number[], x: number, y: number): [number, number] {
  const d = m[6] * x + m[7] * y + m[8];
  return [(m[0] * x + m[1] * y + m[2]) / d, (m[3] * x + m[4] * y + m[5]) / d];
}

function boxThrough(m: number[], from: { w: number; h: number }, to: { w: number; h: number }) {
  const clamp = (v: number) => Math.min(1, Math.max(0, v));
  return (b: NormalizedBox): NormalizedBox => {
    const pts = [
      [b.x, b.y],
      [b.x + b.w, b.y],
      [b.x, b.y + b.h],
      [b.x + b.w, b.y + b.h],
    ].map(([x, y]) => applyHomography(m, x * from.w, y * from.h));
    const xs = pts.map((p) => clamp(p[0] / to.w));
    const ys = pts.map((p) => clamp(p[1] / to.h));
    const x = Math.min(...xs);
    const y = Math.min(...ys);
    return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y };
  };
}

/** Label outline as four corners (tl, tr, br, bl), when a clear quadrilateral fills most of the frame. */
function findLabelQuad(cv: any, gray: any): number[] | null {
  return withMats((keep) => {
    const { cols: w, rows: h } = gray;
    const scale = Math.min(1, 800 / Math.max(w, h));
    const small = keep(new cv.Mat());
    cv.resize(gray, small, new cv.Size(Math.round(w * scale), Math.round(h * scale)), 0, 0, cv.INTER_AREA);
    cv.GaussianBlur(small, small, new cv.Size(5, 5), 0);
    const edges = keep(new cv.Mat());
    cv.Canny(small, edges, 40, 120);
    cv.dilate(edges, edges, keep(cv.Mat.ones(3, 3, cv.CV_8U)));
    const contours = keep(new cv.MatVector());
    cv.findContours(edges, contours, keep(new cv.Mat()), cv.RETR_EXTERNAL, cv.CHAIN_APPROX_SIMPLE);
    const frame = small.cols * small.rows;
    let best: { area: number; pts: number[][] } | null = null;
    for (let i = 0; i < contours.size(); i++) {
      const c = keep(contours.get(i));
      const area = cv.contourArea(c);
      if (area < frame * 0.3 || area > frame * 0.93 || (best && area < best.area)) continue;
      const approx = keep(new cv.Mat());
      cv.approxPolyDP(c, approx, 0.02 * cv.arcLength(c, true), true);
      if (approx.rows !== 4 || !cv.isContourConvex(approx)) continue;
      best = { area, pts: [0, 1, 2, 3].map((k) => [approx.data32S[k * 2] / scale, approx.data32S[k * 2 + 1] / scale]) };
    }
    if (!best) return null;
    const bySum = [...best.pts].sort((a, b) => a[0] + a[1] - (b[0] + b[1]));
    const byDiff = [...best.pts].sort((a, b) => a[0] - a[1] - (b[0] - b[1]));
    return [...bySum[0], ...byDiff[3], ...bySum[3], ...byDiff[0]];
  });
}

/** Median slope of text lines in degrees. */
function estimateTilt(cv: any, gray: any): number {
  return withMats((keep) => {
    const scale = Math.min(1, 1000 / Math.max(gray.cols, gray.rows));
    const small = keep(new cv.Mat());
    cv.resize(gray, small, new cv.Size(Math.round(gray.cols * scale), Math.round(gray.rows * scale)), 0, 0, cv.INTER_AREA);
    const bin = keep(new cv.Mat());
    cv.adaptiveThreshold(small, bin, 255, cv.ADAPTIVE_THRESH_MEAN_C, cv.THRESH_BINARY_INV, 25, 12);
    cv.morphologyEx(bin, bin, cv.MORPH_CLOSE, keep(cv.getStructuringElement(cv.MORPH_RECT, new cv.Size(17, 3))));
    const contours = keep(new cv.MatVector());
    cv.findContours(bin, contours, keep(new cv.Mat()), cv.RETR_LIST, cv.CHAIN_APPROX_SIMPLE);
    const angles: number[] = [];
    for (let i = 0; i < contours.size(); i++) {
      const r = cv.minAreaRect(keep(contours.get(i)));
      const long = Math.max(r.size.width, r.size.height);
      const short = Math.min(r.size.width, r.size.height);
      if (long < 60 || short < 4 || long / short < 5) continue;
      let a = r.size.width >= r.size.height ? r.angle : r.angle - 90;
      while (a <= -45) a += 90;
      while (a > 45) a -= 90;
      angles.push(a);
    }
    if (angles.length < 4) return 0;
    angles.sort((a, b) => a - b);
    return angles[Math.floor(angles.length / 2)];
  });
}

/** Angle or perspective strong enough to hurt reading. Sharp, well-lit photos still need squaring up. */
async function geometryProblem(input: Buffer): Promise<string | null> {
  const cv = await getCv();
  const { data, info } = await sharp(input)
    .rotate()
    .resize({ width: 1200, height: 1200, fit: 'inside', withoutEnlargement: true })
    .flatten({ background: '#ffffff' })
    .greyscale()
    .raw()
    .toBuffer({ resolveWithObject: true });
  return withMats((keep) => {
    const gray = keep(new cv.Mat(info.height, info.width, cv.CV_8UC1));
    gray.data.set(data);
    if (Math.abs(estimateTilt(cv, gray)) >= 2.5) return 'Tilted label';
    const q = findLabelQuad(cv, gray);
    if (!q) return null;
    const side = (a: number, b: number) => Math.hypot(q[a] - q[b], q[a + 1] - q[b + 1]);
    const slope = (Math.atan2(q[3] - q[1], q[2] - q[0]) * 180) / Math.PI;
    if (Math.abs(slope) >= 2.5) return 'Tilted label';
    const uneven = (a: number, b: number) => Math.abs(a - b) / Math.max(a, b) > 0.06;
    return uneven(side(0, 2), side(6, 4)) || uneven(side(0, 6), side(2, 4)) ? 'Label seen at an angle' : null;
  });
}

async function restore(input: Buffer, metrics: QualityMetrics) {
  const cv = await getCv();
  const { data, info } = await sharp(input)
    .rotate()
    .resize({ width: MAX_WORKING_EDGE, height: MAX_WORKING_EDGE, fit: 'inside', withoutEnlargement: true })
    .flatten({ background: '#ffffff' })
    .toColourspace('srgb')
    .raw()
    .toBuffer({ resolveWithObject: true });
  const source = { w: info.width, h: info.height };
  const transforms = ['auto_orient'];

  return withMats((keep) => {
    const rgb = keep(new cv.Mat(info.height, info.width, cv.CV_8UC3));
    rgb.data.set(data);
    const gray = keep(new cv.Mat());
    cv.cvtColor(rgb, gray, cv.COLOR_RGB2GRAY);
    let img = rgb;
    let inverse: number[] | null = null;

    const quad = findLabelQuad(cv, gray);
    if (quad) {
      const len = (a: number, b: number) => Math.hypot(quad[a] - quad[b], quad[a + 1] - quad[b + 1]);
      const w = Math.round(Math.max(len(0, 2), len(6, 4)));
      const h = Math.round(Math.max(len(0, 6), len(2, 4)));
      const src = keep(cv.matFromArray(4, 1, cv.CV_32FC2, quad));
      const dst = keep(cv.matFromArray(4, 1, cv.CV_32FC2, [0, 0, w, 0, w, h, 0, h]));
      const warped = keep(new cv.Mat());
      cv.warpPerspective(img, warped, keep(cv.getPerspectiveTransform(src, dst)), new cv.Size(w, h), cv.INTER_CUBIC);
      inverse = Array.from(keep(cv.getPerspectiveTransform(dst, src)).data64F as Float64Array);
      img = warped;
      transforms.push('perspective_deskew');
    } else {
      const tilt = estimateTilt(cv, gray);
      if (Math.abs(tilt) >= 0.7 && Math.abs(tilt) <= 25) {
        const centre = new cv.Point(img.cols / 2, img.rows / 2);
        const fwd = keep(cv.getRotationMatrix2D(centre, tilt, 1));
        const back = keep(cv.getRotationMatrix2D(centre, -tilt, 1));
        const rotated = keep(new cv.Mat());
        cv.warpAffine(img, rotated, fwd, new cv.Size(img.cols, img.rows), cv.INTER_CUBIC, cv.BORDER_REPLICATE);
        inverse = [...Array.from(back.data64F as Float64Array), 0, 0, 1];
        img = rotated;
        transforms.push(`rotate_deskew(${tilt.toFixed(1)}deg)`);
      }
    }

    const lab = keep(new cv.Mat());
    cv.cvtColor(img, lab, cv.COLOR_RGB2Lab);
    const planes = keep(new cv.MatVector());
    cv.split(lab, planes);
    const L = keep(planes.get(0));

    if (metrics.glare_ratio > 0.01) {
      // Pull specular highlights down to the surrounding surface level. Text under full glare stays lost, by design.
      const mask = keep(new cv.Mat());
      cv.threshold(L, mask, 249, 255, cv.THRESH_BINARY);
      cv.dilate(mask, mask, keep(cv.Mat.ones(7, 7, cv.CV_8U)));
      const surround = keep(new cv.Mat());
      cv.medianBlur(L, surround, 31);
      const capped = keep(new cv.Mat());
      cv.min(surround, keep(new cv.Mat(L.rows, L.cols, L.type(), new cv.Scalar(200))), capped);
      const attenuated = keep(new cv.Mat());
      cv.addWeighted(L, 0.5, capped, 0.5, 0, attenuated);
      attenuated.copyTo(L, mask);
      transforms.push('specular_mask_attenuation');
    }
    if (metrics.brightness < 110 || metrics.contrast < 45) {
      const clahe = keep(new cv.CLAHE(2.5, new cv.Size(8, 8)));
      clahe.apply(L, L);
      transforms.push('clahe_lab_l');
    }
    planes.set(0, L);
    cv.merge(planes, lab);
    const restored = keep(new cv.Mat());
    cv.cvtColor(lab, restored, cv.COLOR_Lab2RGB);

    const smooth = keep(new cv.Mat());
    cv.bilateralFilter(restored, smooth, 5, 30, 30);
    transforms.push('bilateral_denoise');
    const blurred = keep(new cv.Mat());
    cv.GaussianBlur(smooth, blurred, new cv.Size(0, 0), 1.4);
    const out = keep(new cv.Mat());
    cv.addWeighted(smooth, 1.7, blurred, -0.7, 0, out);
    transforms.push('unsharp_mask');

    const size = { w: out.cols, h: out.rows };
    return {
      pixels: Buffer.from(out.data),
      size,
      transforms,
      toOriginal: inverse ? boxThrough(inverse, size, source) : (b: NormalizedBox) => b,
    };
  });
}

/** Runs the 3-tier gate and, for recoverable images, the restoration branch. */
export async function prepareImage(input: Buffer, physicallyIllegible = false): Promise<PreparedImage> {
  const assessed = await assessQuality(input);
  const { metrics } = assessed;
  let { tier, reasons } = assessed;
  if (tier !== 'HARD_REJECT') {
    try {
      const problem = await geometryProblem(input);
      if (problem) {
        tier = 'ENHANCE';
        reasons = [...reasons, problem];
      }
    } catch (err: any) {
      console.warn('[enhance] Geometry check skipped:', err?.message);
    }
  }
  const base = { metrics, reasons, input_sha256: sha256(input), quality_tier: tier };
  if (tier === 'PASS' || (tier === 'HARD_REJECT' && !physicallyIllegible)) {
    const { data, info } = await sharp(input)
      .rotate()
      .flatten({ background: '#ffffff' })
      .png({ compressionLevel: 1 })
      .toBuffer({ resolveWithObject: true });
    return { ...base, working: data, width: info.width, height: info.height, transforms_applied: [], toOriginal: (b) => b };
  }
  const r = await restore(input, metrics);
  const working = await sharp(r.pixels, { raw: { width: r.size.w, height: r.size.h, channels: 3 } })
    .jpeg({ quality: 95, chromaSubsampling: '4:4:4' })
    .toBuffer();
  return {
    ...base,
    working,
    width: r.size.w,
    height: r.size.h,
    enhanced_sha256: sha256(working),
    transforms_applied: r.transforms,
    toOriginal: r.toOriginal,
  };
}

/** Turns a sideways or upside-down photo upright, judging by which rotation yields readable words. */
export async function orientUpright(img: PreparedImage, readability: (b: Buffer) => Promise<{ letters: number; sideways: boolean }>): Promise<PreparedImage> {
  const small = await sharp(img.working).resize({ width: 1200, height: 1200, fit: 'inside', withoutEnlargement: true }).greyscale().png().toBuffer();
  const upright = await readability(small);
  const minUpright = process.env.VERCEL || process.env.AWS_LAMBDA_FUNCTION_NAME ? 25 : 60;
  if (upright.letters >= minUpright && !upright.sideways) return img;
  const turns = [90, 180, 270] as const;
  const tried = await Promise.all(turns.map(async (deg) => readability(await sharp(small).rotate(deg).png().toBuffer())));
  const scores = tried.map((t) => (t.sideways ? 0 : t.letters));
  const best = scores.indexOf(Math.max(...scores));
  if (scores[best] < 40 || (!upright.sideways && scores[best] < upright.letters * 2)) return img;

  const deg = turns[best];
  const { data, info } = await sharp(img.working).rotate(deg).jpeg({ quality: 95, chromaSubsampling: '4:4:4' }).toBuffer({ resolveWithObject: true });
  const back = (b: NormalizedBox): NormalizedBox =>
    deg === 90
      ? { x: b.y, y: 1 - b.x - b.w, w: b.h, h: b.w }
      : deg === 180
        ? { x: 1 - b.x - b.w, y: 1 - b.y - b.h, w: b.w, h: b.h }
        : { x: 1 - b.y - b.h, y: b.x, w: b.h, h: b.w };
  return {
    ...img,
    working: data,
    width: info.width,
    height: info.height,
    enhanced_sha256: sha256(data),
    transforms_applied: [...img.transforms_applied, `rotate_${deg}`],
    toOriginal: (b) => img.toOriginal(back(b)),
  };
}

/** Copy for the vision model or the native OCR engine: long edge at most 2048 px. */
export function visionCopy(working: Buffer): Promise<Buffer> {
  return sharp(working)
    .resize({ width: 2048, height: 2048, fit: 'inside', withoutEnlargement: true })
    .jpeg({ quality: 88 })
    .toBuffer();
}

/** Native-resolution micro-crop with padding. */
export async function cropWorking(img: PreparedImage, box: NormalizedBox): Promise<Buffer> {
  const left = Math.max(0, Math.floor(box.x * img.width));
  const top = Math.max(0, Math.floor(box.y * img.height));
  const width = Math.max(8, Math.min(img.width - left, Math.ceil(box.w * img.width)));
  const height = Math.max(8, Math.min(img.height - top, Math.ceil(box.h * img.height)));
  return sharp(img.working).extract({ left, top, width, height }).png({ compressionLevel: 1 }).toBuffer();
}

/** Softens a stamp just enough to fuse neighbouring dots into strokes, then normalises its height for OCR. */
export async function fusedDotsVariant(crop: Buffer): Promise<Buffer> {
  const h = (await sharp(crop).metadata()).height || 72;
  const soft = await sharp(crop).greyscale().blur(Math.max(0.5, h / 36)).toBuffer();
  return sharp(soft)
    .resize({ height: 90, kernel: 'lanczos3' })
    .normalise()
    .extend({ top: 10, bottom: 10, left: 10, right: 10, background: '#ffffff' })
    .png()
    .toBuffer();
}

/** High-contrast branch for dot-matrix / smudged inkjet stamps: isolate ink, then join neighbouring dots. */
export async function dotMatrixVariant(crop: Buffer): Promise<Buffer> {
  const cv = await getCv();
  const meta = await sharp(crop).metadata();
  const scale = Math.max(1, Math.min(4, 160 / (meta.height || 160)));
  const { data, info } = await sharp(crop)
    .resize({ width: Math.round((meta.width || 1) * scale), kernel: 'cubic' })
    .greyscale()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const out = withMats((keep) => {
    const g = keep(new cv.Mat(info.height, info.width, cv.CV_8UC1));
    g.data.set(data);
    const k = Math.max(15, Math.round(info.height / 3) | 1);
    const ink = keep(new cv.Mat());
    cv.morphologyEx(g, ink, cv.MORPH_BLACKHAT, keep(cv.getStructuringElement(cv.MORPH_RECT, new cv.Size(k, k))));
    cv.GaussianBlur(ink, ink, new cv.Size(3, 3), 0);
    cv.threshold(ink, ink, 0, 255, cv.THRESH_BINARY | cv.THRESH_OTSU);
    cv.morphologyEx(ink, ink, cv.MORPH_CLOSE, keep(cv.getStructuringElement(cv.MORPH_ELLIPSE, new cv.Size(3, 5))));
    cv.bitwise_not(ink, ink);
    return Buffer.from(ink.data);
  });
  return sharp(out, { raw: { width: info.width, height: info.height, channels: 1 } })
    .extend({ top: 12, bottom: 12, left: 12, right: 12, background: '#ffffff' })
    .png()
    .toBuffer();
}

/** Finds the FSSAI dietary mark: a coloured square outline with a centred filled circle or triangle. */
export async function detectDietaryMark(
  img: PreparedImage
): Promise<{ kind: 'veg' | 'nonveg'; bbox: NormalizedBox } | null> {
  const cv = await getCv();
  const { data, info } = await sharp(img.working)
    .resize({ width: 1800, height: 1800, fit: 'inside', withoutEnlargement: true })
    .removeAlpha()
    .toColourspace('srgb')
    .raw()
    .toBuffer({ resolveWithObject: true });
  return withMats((keep) => {
    const rgb = keep(new cv.Mat(info.height, info.width, cv.CV_8UC3));
    rgb.data.set(data);
    const hsv = keep(new cv.Mat());
    cv.cvtColor(rgb, hsv, cv.COLOR_RGB2HSV);
    const range = (lo: number[], hi: number[]) => {
      const m = keep(new cv.Mat());
      const l = keep(new cv.Mat(hsv.rows, hsv.cols, hsv.type(), [...lo, 0]));
      const h = keep(new cv.Mat(hsv.rows, hsv.cols, hsv.type(), [...hi, 255]));
      cv.inRange(hsv, l, h, m);
      return m;
    };
    const brown = range([0, 90, 20], [16, 255, 190]);
    cv.bitwise_or(brown, range([172, 90, 20], [180, 255, 190]), brown);

    for (const [kind, mask] of [
      ['veg', range([38, 80, 20], [88, 255, 230])],
      ['nonveg', brown],
    ] as const) {
      const contours = keep(new cv.MatVector());
      const tree = keep(new cv.Mat());
      cv.findContours(mask, contours, tree, cv.RETR_TREE, cv.CHAIN_APPROX_SIMPLE);
      const node = (i: number) => Array.from(tree.data32S.slice(i * 4, i * 4 + 4) as Int32Array);
      for (let i = 0; i < contours.size(); i++) {
        const r = cv.boundingRect(keep(contours.get(i)));
        if (r.width < 12 || r.width > info.width * 0.3 || r.width / r.height < 0.75 || r.width / r.height > 1.33) continue;
        const hole = node(i)[2];
        if (hole < 0) continue;
        const hr = cv.boundingRect(keep(contours.get(hole)));
        if (hr.width < r.width * 0.55) continue;
        const holeArea = cv.contourArea(keep(contours.get(hole)));
        if (holeArea < hr.width * hr.height * 0.8) continue; // outline must be square
        const inner = node(hole)[2];
        if (inner < 0) continue;
        const c = keep(contours.get(inner));
        const ir = cv.boundingRect(c);
        const area = cv.contourArea(c);
        const share = area / (r.width * r.height);
        const offX = Math.abs(ir.x + ir.width / 2 - (r.x + r.width / 2)) / r.width;
        const offY = Math.abs(ir.y + ir.height / 2 - (r.y + r.height / 2)) / r.height;
        if (share < 0.08 || share > 0.65 || offX > 0.15 || offY > 0.18) continue;
        const fill = area / (ir.width * ir.height); // circle ≈ 0.79, triangle ≈ 0.5
        if (kind === 'veg' ? fill < 0.65 || fill > 0.9 : fill < 0.38 || fill > 0.9) continue;
        return {
          kind,
          bbox: {
            x: r.x / info.width,
            y: r.y / info.height,
            w: r.width / info.width,
            h: r.height / info.height,
          },
        };
      }
    }
    return null;
  });
}
