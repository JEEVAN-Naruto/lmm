/** Pure parsers that turn printed label text into comparable values. No guessing: unparseable input returns null. */

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

export interface LabelDate {
  /** First and last instant (UTC, inclusive) the printed date can mean. A month-only date spans the month. */
  start: Date;
  end: Date;
  iso: string; // YYYY-MM or YYYY-MM-DD
}

function build(year: number, month: number, day?: number): LabelDate | null {
  const y = year < 100 ? 2000 + year : year;
  if (month < 1 || month > 12 || y < 2000 || y > 2099) return null;
  const pad = (n: number) => String(n).padStart(2, '0');
  if (day === undefined) {
    return {
      start: new Date(Date.UTC(y, month - 1, 1)),
      end: new Date(Date.UTC(y, month, 1) - 1),
      iso: `${y}-${pad(month)}`,
    };
  }
  const start = new Date(Date.UTC(y, month - 1, day));
  if (start.getUTCDate() !== day || start.getUTCMonth() !== month - 1) return null;
  return { start, end: new Date(start.getTime() + 86_400_000 - 1), iso: `${y}-${pad(month)}-${pad(day)}` };
}

export function parseLabelDate(text: string | null | undefined): LabelDate | null {
  const s = String(text ?? '').toLowerCase();
  let m = s.match(/\b(20\d{2})[-/.](\d{1,2})(?:[-/.](\d{1,2}))?\b/);
  if (m) return build(+m[1], +m[2], m[3] ? +m[3] : undefined);
  m = s.match(/\b(\d{1,2})\s*[-/. ]\s*(\d{1,2})\s*[-/. ]\s*(20\d{2}|\d{2})\b/);
  if (m) return build(+m[3], +m[2], +m[1]);
  m = s.match(/(?:\b(\d{1,2})[\s\-/.]*)?(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*[\s\-/.,']*(20\d{2}|\d{2})\b/);
  if (m) return build(+m[3], MONTHS.indexOf(m[2]) + 1, m[1] ? +m[1] : undefined);
  m = s.match(/\b(\d{1,2})\s*[-/.]\s*(20\d{2}|\d{2})\b/);
  if (m) return build(+m[2], +m[1]);
  return null;
}

/** Resolves "Best before 6 months from manufacture" against a manufacturing date. */
export function resolveShelfLife(text: string | null | undefined, from: LabelDate | null): LabelDate | null {
  const m = String(text ?? '').match(/\b(\d{1,3})\s*(day|month|year)s?\b/i);
  if (!m || !from) return null;
  const n = +m[1];
  const shift = (d: Date) => {
    const r = new Date(d);
    if (/day/i.test(m[2])) r.setUTCDate(r.getUTCDate() + n);
    else {
      const day = r.getUTCDate();
      r.setUTCDate(1);
      r.setUTCMonth(r.getUTCMonth() + (/year/i.test(m[2]) ? n * 12 : n));
      const last = new Date(Date.UTC(r.getUTCFullYear(), r.getUTCMonth() + 1, 0)).getUTCDate();
      r.setUTCDate(Math.min(day, last));
    }
    return r;
  };
  const start = shift(from.start);
  const end = shift(from.end);
  return { start, end, iso: end.toISOString().slice(0, 10) };
}

export function parseMoney(text: string | null | undefined): number | null {
  const m = String(text ?? '').replace(/,(?=\d{2,3}\b)/g, '').match(/(\d+(?:\.\d{1,2})?)/);
  const n = m ? parseFloat(m[1]) : NaN;
  return n > 0 ? n : null;
}

export interface Quantity {
  value: number;
  unit: string; // as printed
  kind: 'mass' | 'volume' | 'length' | 'count' | 'unknown';
  /** grams, millilitres, centimetres or pieces */
  base: number;
}

const UNIT_TABLE: Array<[RegExp, Quantity['kind'], number]> = [
  [/^(kg|kgs|kilograms?)$/i, 'mass', 1000],
  [/^(g|gm|gms|grams?)$/i, 'mass', 1],
  [/^(mg|milligrams?)$/i, 'mass', 0.001],
  [/^(l|lt|ltr|ltrs|lts|lit|litres?|liters?)$/i, 'volume', 1000],
  [/^(ml|mls|mltr|millilit(?:re|er)s?)$/i, 'volume', 1],
  [/^(m|met(?:re|er)s?)$/i, 'length', 100],
  [/^(cm|cms|centimet(?:re|er)s?)$/i, 'length', 1],
  [/^(mm|millimet(?:re|er)s?)$/i, 'length', 0.1],
  [/^(n|u|nos?|pcs?|pieces?|units?|pairs?|sets?|tablets?|capsules?|sachets?|packs?|count|items?)$/i, 'count', 1],
];

export function parseQuantity(text: string | null | undefined): Quantity | null {
  const m = String(text ?? '').match(/(\d+(?:\.\d+)?)\s*([a-zA-Z]+)/);
  if (!m) return null;
  const value = parseFloat(m[1]);
  if (!(value > 0)) return null;
  const hit = UNIT_TABLE.find(([re]) => re.test(m[2]));
  return { value, unit: m[2], kind: hit?.[1] ?? 'unknown', base: value * (hit?.[2] ?? 1) };
}

/** Canonical comparable value for a field, or null when the text cannot be parsed for that field type. */
export function normalizeFieldValue(fieldKey: string, raw: string | null | undefined): string | null {
  const text = String(raw ?? '').trim();
  if (!text) return null;
  if (/(_date|best_before)$/.test(fieldKey)) return parseLabelDate(text)?.iso ?? null;
  if (fieldKey === 'mrp' || fieldKey === 'price_text') return parseMoney(text)?.toFixed(2) ?? null;
  if (fieldKey === 'net_quantity') {
    const q = parseQuantity(text);
    return q ? `${q.value} ${q.unit}` : null;
  }
  if (fieldKey === 'fssai_license_number') return text.match(/(?:\d[\s-]?){13}\d/)?.[0].replace(/\D/g, '') ?? null;
  return text.replace(/\s+/g, ' ');
}
