import { normalizeFieldValue, parseMoney, parseQuantity } from './normalizers.js';
import type {
  ExtractedDeclarationField,
  FieldReview,
  Inspection,
  OverrideReasonCode,
  TamperCheckKey,
  WorkflowState,
} from '../types/index.js';

/** Recovered (ENHANCE-tier) values can never look confident enough to skip an officer. */
export const ENHANCE_CONFIDENCE_CAP = 0.6;
/** Below this, a value is unverified until an officer confirms it. */
export const VERIFY_THRESHOLD = 0.7;
/** A machine reading must be at least this sure before it can support a violation on its own. */
export const FAIL_THRESHOLD = 0.9;

export const REASON_LABELS: Record<OverrideReasonCode, string> = {
  ocr_misread: 'OCR misread',
  smudged_inkjet: 'Smudged inkjet',
  curved_surface: 'Curved surface',
  over_stickered: 'Covered by a sticker',
  not_present_on_pack: 'Not present on pack',
};

export const TAMPER_CHECKS: Array<{ key: TamperCheckKey; label: string; citation: string }> = [
  { key: 'mrp_scratched_or_altered', label: 'MRP scratched out, smudged or altered', citation: 'Rule 18(5)' },
  { key: 'dual_mrp_sticker', label: 'Second or higher MRP sticker on the pack', citation: 'Rules 6(3) and 18(6)' },
  { key: 'sticker_over_declaration', label: 'Sticker covering or changing a declaration', citation: 'Rule 6(3)' },
  { key: 'torn_declaration', label: 'Declaration torn off or missing part', citation: 'Rules 9(1)(a) and 18(1)' },
  { key: 'illegible_declaration', label: 'Declaration not legible on the pack itself', citation: 'Rule 9(1)(a)' },
];

/** Fields that decide a rule and therefore must be settled before an inspection is finalized. */
export const CRITICAL_FIELDS = [
  'manufacturer_name',
  'manufacturer_address',
  'generic_name',
  'net_quantity',
  'price_text',
  'unit_sale_price',
  'manufacturing_date',
  'use_by_date',
  'consumer_care_contact',
  'batch_number',
  'fssai_license_number',
  'veg_nonveg_symbol',
  'ingredients_list',
  'nutritional_information',
  'allergen_declaration',
];

export function isOfficerConfirmed(f?: ExtractedDeclarationField): boolean {
  return f?.review?.action === 'confirmed' || f?.review?.action === 'corrected';
}

export function isDeclaredMissing(f?: ExtractedDeclarationField): boolean {
  return f?.review?.action === 'not_present';
}

export function isVerified(f: ExtractedDeclarationField | undefined, threshold = VERIFY_THRESHOLD): boolean {
  if (!f) return false;
  if (f.review) return isOfficerConfirmed(f);
  return (
    f.status === 'clearly_detected' && f.confidence >= threshold && (f.quality_tier ?? 'PASS') === 'PASS'
  );
}

const FOOD_ONLY = new Set([
  'use_by_date', 'batch_number', 'fssai_license_number', 'veg_nonveg_symbol',
  'ingredients_list', 'nutritional_information', 'allergen_declaration',
]);

/** Critical fields an officer still has to settle: unverified readings and declarations nobody has seen. */
export function fieldsNeedingReview(fields: ExtractedDeclarationField[], category?: string): ExtractedDeclarationField[] {
  const isFood = ['FOOD', 'BEVERAGES', 'GENERAL', ''].includes((category ?? '').toUpperCase());
  return fields.filter(
    (f) => CRITICAL_FIELDS.includes(f.field_key) && (isFood || !FOOD_ONLY.has(f.field_key)) && !f.review && !isVerified(f)
  );
}

/** Fields that hold the same declaration in another form and must never disagree with it. */
const LINKED: Record<string, string[]> = {
  price_text: ['mrp'],
  use_by_date: ['expiry_date'],
  net_quantity: ['net_quantity_value', 'net_quantity_unit'],
};

function linkedValue(key: string, value: string): string | null {
  if (key === 'mrp') return parseMoney(value.replace(/^[^\d]*/, ''))?.toFixed(2) ?? null;
  const q = parseQuantity(value);
  if (key === 'net_quantity_value') return q ? String(q.value) : null;
  if (key === 'net_quantity_unit') return q?.unit ?? null;
  return value;
}

/** Applies an officer's decision to a field and to the fields that mirror it. The machine reading is kept in `review`. */
export function applyReview(
  fields: ExtractedDeclarationField[],
  fieldKey: string,
  review: Omit<FieldReview, 'previous_value' | 'previous_raw_text'>,
  newValue?: string
): ExtractedDeclarationField[] {
  const keys = [fieldKey, ...(LINKED[fieldKey] ?? [])];
  return fields.map((f) => {
    if (!keys.includes(f.field_key)) return f;
    const full: FieldReview = {
      ...review,
      previous_value: f.review ? f.review.previous_value : f.value === null ? null : String(f.value),
      previous_raw_text: f.review ? f.review.previous_raw_text : (f.raw_text ?? f.evidence_text),
    };
    switch (review.action) {
      case 'not_present':
        return { ...f, review: full, status: 'not_observed', value: null, evidence_text: null, normalized_value: null };
      case 'unreadable':
        return { ...f, review: full, status: 'unclear' };
      case 'confirmed':
        return { ...f, review: full, status: 'clearly_detected' };
      case 'corrected': {
        const value = f.field_key === fieldKey ? newValue!.trim() : linkedValue(f.field_key, newValue!);
        const caption = /best\s*before/i.test(full.previous_raw_text ?? '') && /date$/.test(f.field_key) ? 'Best before ' : '';
        return {
          ...f,
          review: full,
          status: 'clearly_detected',
          value,
          evidence_text: value === null ? null : caption + value,
          normalized_value: normalizeFieldValue(f.field_key, value),
        };
      }
    }
  });
}

export function deriveWorkflowState(insp: Inspection, hasPendingUploads: boolean, online: boolean): WorkflowState {
  if (insp.finalized_at) return 'finalized';
  const fields = insp.extraction_result?.fields;
  if (!fields) return hasPendingUploads || !online ? 'captured_offline' : 'queued';
  return fieldsNeedingReview(fields, insp.commodity_identification?.category).length > 0 ? 'needs_review' : 'extracted';
}
