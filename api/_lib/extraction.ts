// Stage 3 — evidence attachment and the fine micro-crop pass.
// This module only reads labels. It never decides compliance.

import type { NormalizedBox } from '../../src/types/index.js';
import { locatePassage, locateText, padBox, pairRows, unionBoxes, type OcrWord } from '../../src/services/evidence.js';
import { normalizeFieldValue, parseLabelDate, parseMoney, parseQuantity } from '../../src/services/normalizers.js';
import { ENHANCE_CONFIDENCE_CAP } from '../../src/services/reviewPolicy.js';
import { cropWorking, dotMatrixVariant, fusedDotsVariant, type PreparedImage } from './enhance.js';
import { ocrLine, plainLineCrop, type PageOcr } from './tesseractOcr.js';

export interface EvidenceImage {
  imageId?: string;
  imageType: string;
  prepared?: PreparedImage;
  page?: PageOcr;
  dietaryMark?: { kind: 'veg' | 'nonveg'; bbox: NormalizedBox } | null;
}

export interface CropReading {
  text: string;
  confidence: number;
}
/** Reads a batch of micro-crops. Each crop may yield several independent readings. */
export type CropReader = (crops: Array<{ field: string; image: Buffer }>) => Promise<CropReading[][]>;

const IS_SERVERLESS = Boolean(process.env.VERCEL || process.env.AWS_LAMBDA_FUNCTION_NAME);

export const readCropsLocally: CropReader = async (crops) => {
  if (!IS_SERVERLESS) {
    return Promise.all(
      crops.map(({ image }) =>
        Promise.all([fusedDotsVariant, plainLineCrop, dotMatrixVariant].map(async (prepare) => ocrLine(await prepare(image))))
      )
    );
  }
  const results: CropReading[][] = [];
  for (const { image } of crops) {
    const plain = await ocrLine(await plainLineCrop(image));
    if (plain.text.trim() && plain.confidence >= 0.72) {
      results.push([plain]);
      continue;
    }
    const fused = await ocrLine(await fusedDotsVariant(image));
    results.push([plain, fused]);
  }
  return results;
};

const PASS1_LLM_CEILING = 0.85;
const DISAGREEMENT_CAP = 0.5;
const UNCONFIRMED_CAP = 0.65;

const digits = (s: string) => s.replace(/\D/g, '');
const afterLabel = (t: string, label: RegExp) => {
  const m = t.match(label);
  return m ? t.slice(m.index! + m[0].length) : t;
};

interface FineTarget {
  keys: string[]; // first key is the master; the others mirror it
  printed?: boolean; // part of the printed artwork, never an inkjet stamp
  label: RegExp; // printed caption that sits beside the value
  /** Comparable form of a reading, or null when the text does not contain such a value. */
  read: (text: string) => string | null;
  /** Value to store for a comparable form. */
  store: (key: string, value: string, raw: string) => string;
}

const dateTarget = (keys: string[], label: RegExp): FineTarget => ({
  keys,
  label,
  // In a date every character is a digit or separator, so a letter O can only be a zero.
  read: (t) => parseLabelDate(afterLabel(t, label).replace(/(?<=^|[\s\d/.-])[oO]+(?=[\doO/.-])|(?<=\d)[oO](?=\b)/g, (m) => '0'.repeat(m.length)))?.iso ?? null,
  store: (_k, iso) => iso.split('-').reverse().join('/'),
});

const FINE_TARGETS: FineTarget[] = [
  {
    keys: ['price_text', 'mrp'],
    label: /m\.?\s?r\.?\s?p\.?[^0-9₹]{0,40}/i,
    read: (t) => {
      const price = afterLabel(t, /m\.?\s?r\.?\s?p\.?[^0-9₹]{0,40}/i).match(/\d[\d,]*(?:\.\d{1,2})?/)?.[0];
      return price ? (parseMoney(price)?.toFixed(2) ?? null) : null;
    },
    store: (key, v, raw) =>
      key === 'mrp' ? v : `MRP Rs. ${v}${/incl[a-z.]*\s*(?:of\s*)?all\s*taxes/i.test(raw) ? ' (incl. of all taxes)' : ''}`,
  },
  {
    keys: ['net_quantity'],
    printed: true,
    label: /net\s*(?:wt|weight|qty|quantity|contents?|vol(?:ume)?)\.?[\s:.\-]*/i,
    read: (t) => {
      const q = parseQuantity(afterLabel(t, /net\s*(?:wt|weight|qty|quantity|contents?|vol(?:ume)?)\.?[\s:.\-]*/i));
      return q ? `${q.value} ${q.unit.toLowerCase()}` : null;
    },
    store: (_k, v) => v,
  },
  {
    keys: ['unit_sale_price'],
    label: /(?:u\.?\s?s\.?\s?p\.?|unit\s*sale\s*price)[\s:.\-]*/i,
    read: (t) => {
      const m = t.match(/(\d+(?:\.\d+)?)\s*(?:\/|per)\s*\/?\s*(\d*\s*[a-z]+)/i);
      return m ? `${parseFloat(m[1])}/${m[2].replace(/\s/g, '').toLowerCase()}` : null;
    },
    store: (_k, v) => `Rs. ${v.replace('/', ' / ')}`,
  },
  dateTarget(['manufacturing_date'], /(?:mfg|mfd|manufactured\s*on|manufacturing\s*date|date\s*of\s*manufacture)\.?\s*(?:date|on|dt)?[\s:.\-]*/i),
  dateTarget(['packing_date'], /(?:pkd|packed\s*on|packing\s*date|date\s*of\s*packing)\.?\s*(?:date|on|dt)?[\s:.\-]*/i),
  dateTarget(['use_by_date', 'expiry_date'], /(?:use\s*by|exp(?:iry)?|best\s*before)\.?\s*(?:date|on|dt)?[\s:.\-]*/i),
  {
    keys: ['batch_number'],
    label: /(?:batch|lot)\s*(?:no|number)?\.?[\s:.\-]*/i,
    read: (t) => {
      const m = afterLabel(t, /(?:batch|lot)\s*(?:no|number)?\.?[\s:.\-]*/i).match(/[a-z0-9][a-z0-9/_-]{2,20}/i);
      return m && /\d/.test(m[0]) ? m[0].toUpperCase() : null;
    },
    store: (_k, v) => v,
  },
  {
    keys: ['fssai_license_number'],
    printed: true,
    label: /(?:fssai|lic)[^0-9]{0,25}/i,
    read: (t) => {
      const m = t.match(/\d[\d\s]{7,20}\d/);
      return m ? digits(m[0]) : null;
    },
    store: (_k, v) => v,
  },
];

function rowOrder(words: OcrWord[]): OcrWord[] {
  const rank = new Map<string, number[]>();
  pairRows(words)
    .split(/\s+/)
    .forEach((t, i) => rank.set(t, [...(rank.get(t) || []), i]));
  return words
    .map((w) => ({ w, r: rank.get(w.text.split(/\s+/)[0])?.shift() ?? Number.MAX_SAFE_INTEGER }))
    .sort((a, b) => a.r - b.r)
    .map((x) => x.w);
}

function setEvidence(f: any, img: EvidenceImage, bbox: NormalizedBox | null) {
  f.source_image_id = img.imageId;
  f.source_image_type = img.imageType;
  f.bbox = bbox;
  f.bbox_original = bbox && img.prepared ? img.prepared.toOriginal(bbox) : bbox;
}

/** Points every field at the image and region it was read from, and lowers confidence to what the engine reported. */
export function attachEvidence(fields: any[], images: EvidenceImage[]) {
  const indexed = images
    .filter((i) => i.page)
    .map((img) => ({ img, orders: [img.page!.words, rowOrder(img.page!.words)] }));
  if (indexed.length === 0) return;

  for (const f of fields) {
    if (f.status === 'not_observed') continue;
    // What the parser allowed at most, e.g. a bare "100 g" that may come from the nutrition table. Reading it
    // again more clearly does not make it a net quantity declaration.
    f.ceiling = f.confidence;
    if (f.field_key === 'veg_nonveg_symbol') {
      const hit = images.find((i) => i.dietaryMark);
      if (hit && f.confidence > 0.7) {
        setEvidence(f, hit, hit.dietaryMark!.bbox);
        continue;
      }
    }
    let best: { img: EvidenceImage; bbox: NormalizedBox; confidence: number } | null = null;
    for (const { img, orders } of indexed) {
      for (const words of orders) {
        for (const text of [f.evidence_text, f.value]) {
          const hit = locatePassage(words, text) || locateText(words, String(text ?? '').split(' | ')[0]);
          if (hit && (!best || hit.confidence > best.confidence)) best = { img, ...hit };
          if (hit) break;
        }
      }
    }
    if (best) {
      setEvidence(f, best.img, best.bbox);
      f.confidence = Math.min(f.confidence, best.confidence);
    } else {
      f.bbox = null;
      f.bbox_original = null;
      f.confidence = Math.min(f.confidence, DISAGREEMENT_CAP);
    }
  }
}

interface StampRegion {
  caption: NormalizedBox;
  value: NormalizedBox;
}

/** The strip to the right of a printed caption, where the inkjet stamp sits. */
function stampRegion(page: PageOcr, target: FineTarget): StampRegion | null {
  const words = rowOrder(page.words);
  for (let i = 0; i < words.length; i++) {
    let run = words.slice(i, i + 1);
    const opening = words.slice(i, i + 3).map((w) => w.text).join(' ');
    if (opening.match(target.label)?.index !== 0 || /^\S+\s+by\b(?!\s*date)/i.test(opening.replace(/^use\s+by/i, 'use'))) continue;
    // Extend to the end of the caption: up to the colon, or as long as words stay close together.
    for (let j = i + 1; j < words.length && j < i + 7 && !/:$/.test(run[run.length - 1].text); j++) {
      const prev = run[run.length - 1].bbox;
      const gap = words[j].bbox.x - (prev.x + prev.w);
      if (Math.abs(words[j].bbox.y - prev.y) > prev.h || gap > prev.h * 1.5 || /^\W*\d/.test(words[j].text)) break;
      run = [...run, words[j]];
    }
    const caption = unionBoxes(run.map((w) => w.bbox));
    const x = caption.x + caption.w + caption.h * 0.2;
    if (x > 0.9) continue;
    return {
      caption,
      value: {
        x,
        y: Math.max(0, caption.y - caption.h * 0.9),
        w: Math.min(1 - x, 0.6),
        h: Math.min(caption.h * 2.8, 1 - caption.y),
      },
    };
  }
  return null;
}

const overlaps = (a: NormalizedBox, b: NormalizedBox) =>
  a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

/**
 * Second look at the dense, high-stakes fields. The first reading and every crop reading vote.
 * A clear majority verifies the value; a split keeps every reading and sends the field to the officer.
 */
export async function refineFields(fields: any[], images: EvidenceImage[], readCrops: CropReader) {
  const byKey = new Map(fields.map((f) => [f.field_key, f]));
  const jobs: Array<{ target: FineTarget; img: EvidenceImage; crop: NormalizedBox; evidence: NormalizedBox; first: string | null; orphan: boolean }> = [];

  for (const target of FINE_TARGETS) {
    const master = target.keys.map((k) => byKey.get(k)).find((f) => f && f.status !== 'not_observed');
    if (master) {
      const img = images.find((i) => i.prepared && i.imageId === master.source_image_id) ?? images.find((i) => i.prepared && i.imageType === master.source_image_type);
      if (!img || !master.bbox) continue;
      const first = target.read(String(master.value ?? '')) ?? target.read(String(master.evidence_text ?? ''));
      const padded = padBox(master.bbox, 0.15);
      const stamp = img.page && !target.printed ? stampRegion(img.page, target) : null;
      let crop = padded;
      let evidence: NormalizedBox = master.bbox;
      if (stamp) {
        // Always read beside the caption. If the first reading came from elsewhere on the label it may belong
        // to another caption (a use-by date taken for a manufacture date), and this strip will contradict it.
        const beside = overlaps(stamp.value, master.bbox);
        const right = beside ? Math.min(1, master.bbox.x + master.bbox.w * 1.15) : stamp.value.x + stamp.value.w;
        crop = right - stamp.value.x > stamp.caption.h ? { ...stamp.value, w: right - stamp.value.x } : stamp.value;
        if (!beside) evidence = unionBoxes([stamp.caption, stamp.value]);
      }
      const orphan = Boolean(img.page) && !target.printed && !stamp;
      jobs.push({ target, img, crop, evidence, first, orphan });
    } else {
      for (const img of images) {
        const stamp = img.prepared && img.page ? stampRegion(img.page, target) : null;
        if (stamp) {
          jobs.push({ target, img, crop: stamp.value, evidence: unionBoxes([stamp.caption, stamp.value]), first: null, orphan: false });
          break;
        }
      }
    }
  }
  if (jobs.length === 0) return;

  const crops = await Promise.all(jobs.map(async (j) => ({ field: j.target.keys[0], image: await cropWorking(j.img.prepared!, j.crop) })));
  const results = await readCrops(crops);

  jobs.forEach((job, i) => {
    const { target, first } = job;
    const present = target.keys.map((k) => byKey.get(k)).filter(Boolean);
    const attempts = (results[i] || []).map((r) => ({ ...r, value: target.read(r.text) }));
    const votes = new Map<string, number>();
    for (const v of [first, ...attempts.map((a) => a.value)]) if (v !== null) votes.set(v, (votes.get(v) ?? 0) + 1);
    const ranked = [...votes].sort((a, b) => b[1] - a[1] || (a[0] === first ? -1 : b[0] === first ? 1 : 0));
    if (ranked.length === 0) {
      for (const f of present) f.confidence = Math.min(f.confidence, DISAGREEMENT_CAP);
      return;
    }
    const [value, count] = ranked[0];
    const total = attempts.length + (first === null ? 0 : 1);
    // Batch codes mix letters with look-alike digits (B/8, S/5), so only a unanimous reading counts.
    const needed = target.keys[0] === 'batch_number' ? 1 : 0.75;
    // An orphan value has no caption beside it, so what it means is not proven however clearly it reads.
    const verified = !job.orphan && (first === null || first === value) && count >= 2 && count / total >= needed;
    const backing = attempts.filter((a) => a.value === value);

    for (const f of present) {
      if (first !== value) {
        const raw = [...backing].sort((a, b) => b.confidence - a.confidence)[0];
        f.value = target.store(f.field_key, value, `${f.evidence_text ?? ''} ${raw.text}`);
        f.evidence_text = raw.text;
        if (f.status === 'not_observed') {
          f.status = 'partially_detected';
          f.notes = 'Read from the stamp area beside its caption';
        }
        setEvidence(f, job.img, job.evidence);
      }
      if (ranked.length > 1) f.alternate_readings = ranked.map(([v]) => v);
      const read = Math.max(0, ...backing.map((a) => a.confidence));
      if (verified) {
        f.confidence = Math.min(f.ceiling ?? 1, Math.max(first === value ? f.confidence : 0, read));
        f.pass2_agreed = true;
      } else {
        f.confidence = Math.min(Math.max(f.confidence, read), ranked.length > 1 ? DISAGREEMENT_CAP : UNCONFIRMED_CAP);
      }
    }
  });
}

/** Final shape of every field: raw text, normalized value, tier caps and status consistent with confidence. */
export function finishFields(fields: any[], images: EvidenceImage[], fromLlm: boolean) {
  for (const f of fields) {
    delete f.ceiling;
    if (f.status === 'not_observed') {
      f.raw_text = null;
      f.normalized_value = null;
      continue;
    }
    const img = images.find((i) => i.imageId && i.imageId === f.source_image_id) ?? images.find((i) => i.imageType === f.source_image_type);
    f.quality_tier = img?.prepared?.quality_tier === 'HARD_REJECT' ? 'ENHANCE' : (img?.prepared?.quality_tier ?? 'PASS');
    if (fromLlm && !f.pass2_agreed) f.confidence = Math.min(f.confidence, PASS1_LLM_CEILING);
    delete f.pass2_agreed;
    if (f.quality_tier !== 'PASS') f.confidence = Math.min(f.confidence, ENHANCE_CONFIDENCE_CAP);
    f.confidence = Math.round(f.confidence * 100) / 100;
    f.status = f.confidence >= 0.7 ? 'clearly_detected' : f.confidence >= 0.4 ? 'partially_detected' : 'unclear';
    f.raw_text = f.evidence_text;
    f.normalized_value = normalizeFieldValue(f.field_key, f.value);
  }
}
