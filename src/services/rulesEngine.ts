import {
  LegalRule,
  RuleExemption,
  RuleApplicability,
  ExtractedDeclarationField,
  CommodityIdentification,
  ComplianceEvaluationResult,
  ComplianceSummary,
  RuleEvaluationResultType,
  RuleApplicabilityStatus,
  RuleStatus,
  TamperChecklist,
} from '../types';
import { parseLabelDate, parseMoney, parseQuantity, resolveShelfLife } from './normalizers';
import { FAIL_THRESHOLD, isDeclaredMissing, isOfficerConfirmed, isVerified, TAMPER_CHECKS } from './reviewPolicy';

type Evaluation = ComplianceEvaluationResult & { needs_officer?: boolean };

/**
 * DETERMINISTIC LEGAL METROLOGY & FSSAI RULES ENGINE
 *
 * Complies with:
 * - The Legal Metrology Act, 2009 & Legal Metrology (Packaged Commodities) Rules, 2011
 * - The Food Safety and Standards Act, 2006 & FSS (Labelling and Display) Regulations, 2020
 *
 * Vision OCR extracts empirical declarations & visual marks from 1..N package images.
 * This deterministic Rules Engine evaluates statutory compliance without `eval()`.
 */

const VALID_STANDARD_METRIC_UNITS = [
  'g', 'kg', 'mg', 'gram', 'grams', 'kilogram', 'kilograms', 'milligram', 'milligrams',
  'ml', 'l', 'cl', 'litre', 'litres', 'liter', 'liters', 'millilitre', 'millilitres', 'milliliter', 'milliliters',
  'm', 'cm', 'mm', 'metre', 'metres', 'meter', 'meters',
  'sq m', 'sq cm', 'sq mm',
  'cubic m', 'cubic cm',
  'n', 'u', 'items', 'count', 'piece', 'pieces', 'unit', 'units', 'pack', 'packs', 'sachet', 'sachets', 'capsules', 'tablets', 'tea bags',
];

const NON_STANDARD_METRIC_UNIT_ALIASES: Record<string, string> = {
  'gms': 'g',
  'gm': 'g',
  'g.': 'g',
  'kgs': 'kg',
  'kg.': 'kg',
  'mltr': 'mL',
  'mls': 'mL',
  'ltr': 'L',
  'ltrs': 'L',
  'lts': 'L',
  'cc': 'cm³ (use mL/L for liquids)',
  'nos': 'N',
  'no.': 'N',
  'pcs': 'N',
};

const STATUTORY_ALLERGEN_PATTERNS: Array<[string, RegExp]> = [
  ['Gluten / Wheat / Cereals', /\b(wheat|gluten|maida|atta|semolina|suji|sooji|rava|barley|malt|rye|oats|spelt)\b/i],
  ['Milk / Dairy', /\b(milk|dairy|whey|casein|caseinate|lactose|butter|cheese|ghee|cream|curd|yogurt|paneer|skimmed milk)\b/i],
  ['Soy', /\b(soy|soya|soybean|soyabean)\b/i],
  ['Peanut / Groundnut', /\b(peanut|peanuts|groundnut|groundnuts)\b/i],
  ['Tree Nuts', /\b(almond|almonds|cashew|cashews|walnut|walnuts|pistachio|pistachios|hazelnut|pecan|macadamia|brazil nut)\b/i],
  ['Egg', /\b(egg|eggs|albumin|egg white|egg yolk)\b/i],
  ['Fish', /\b(fish|cod|salmon|tuna|anchovy|sardine)\b/i],
  ['Crustaceans', /\b(crustacean|prawn|prawns|shrimp|crab|lobster|crayfish)\b/i],
  ['Sulphites', /\b(sulphite|sulphites|sulfite|sulfites|sulfur dioxide|sulphur dioxide|ins\s*22[0-8]|e\s*22[0-8])\b/i],
];

const FIELD_STATUS_PRIORITY: Record<string, number> = {
  clearly_detected: 4,
  partially_detected: 3,
  unclear: 2,
  not_observed: 1,
};

const RULE_FIELD_CANDIDATES: Record<string, string[]> = {
  'FSSAI-LICENSE': ['fssai_license_number', 'fssai_licence_number', 'fssai_number', 'license_numbers'],
  'FSSAI-VEG-SYMBOL': ['veg_nonveg_symbol', 'veg_symbol', 'food_type_symbol'],
  'FSSAI-INGREDIENTS': ['ingredients_list', 'ingredients'],
  'FSSAI-NUTRITION': ['nutritional_information', 'nutrition_facts', 'nutrition_information'],
  'FSSAI-EXPIRY': ['use_by_date', 'expiry_date', 'best_before'],
  'FSSAI-ALLERGEN': ['allergen_declaration', 'allergens'],
  'FSSAI-BATCH': ['batch_number', 'lot_number'],
};

function hasContent(f?: ExtractedDeclarationField): boolean {
  if (!f || f.status === 'not_observed') return false;
  const v = f.value !== null && f.value !== undefined ? String(f.value).trim() : '';
  const e = f.evidence_text ? String(f.evidence_text).trim() : '';
  return v.length > 0 || e.length > 0;
}

/**
 * Picks the highest-ranked OBSERVED field across candidate keys.
 * Fixes the JavaScript truthy-object bug where `fieldMap.get('a') || fieldMap.get('b')`
 * previously short-circuited on `{ status: 'not_observed', value: null }`!
 */
function pickObservedField(
  fieldMap: Map<string, ExtractedDeclarationField>,
  keys: string[]
): ExtractedDeclarationField | undefined {
  let bestObserved: ExtractedDeclarationField | undefined;
  let fallbackAny: ExtractedDeclarationField | undefined;

  for (const key of keys) {
    const f = fieldMap.get(key.toLowerCase());
    if (!f) continue;
    fallbackAny = fallbackAny || f;

    if (f.status === 'not_observed') continue;
    if (!bestObserved) {
      bestObserved = f;
      continue;
    }
    const currRank = FIELD_STATUS_PRIORITY[f.status] || 0;
    const bestRank = FIELD_STATUS_PRIORITY[bestObserved.status] || 0;
    if (currRank > bestRank || (currRank === bestRank && (f.confidence || 0) > (bestObserved.confidence || 0))) {
      bestObserved = f;
    }
  }

  return bestObserved || fallbackAny;
}

/** Joins values & evidence from multiple companion fields (e.g. mrp + price_text + mrp_currency). */
function combineCompanionText(
  fieldMap: Map<string, ExtractedDeclarationField>,
  keys: string[]
): string {
  const parts: string[] = [];
  for (const key of keys) {
    const f = fieldMap.get(key.toLowerCase());
    if (!hasContent(f)) continue;
    const v = f!.value !== null && f!.value !== undefined ? String(f!.value).trim() : '';
    const e = f!.evidence_text ? String(f!.evidence_text).trim() : '';
    if (v) parts.push(v);
    if (e && e.toLowerCase() !== v.toLowerCase()) parts.push(e);
  }
  return parts.join(' | ');
}

export function toRuleStatus(result: RuleEvaluationResultType): RuleStatus {
  if (result === 'PASS' || result === 'COMPLIANT') return 'pass';
  if (result === 'FAIL' || result === 'NON_COMPLIANT') return 'fail';
  return result === 'EXEMPT' ? 'exempt' : 'unverified';
}

/** Midnight (as a UTC instant) of the Indian calendar day on which the inspection took place. */
function inspectionDay(iso: string): number {
  return Date.parse(`${new Date(iso).toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' })}T00:00:00Z`);
}
const DAY_MS = 86_400_000;

const FOREIGN = (v: string) => v !== '' && !/\b(india|bharat|in)\b/i.test(v);
const INDIAN_ADDRESS =
  /\b(india|maharashtra|gujarat|karnataka|tamil nadu|delhi|uttar pradesh|telangana|west bengal|haryana|punjab|rajasthan|kerala|madhya pradesh|andhra pradesh|assam|bihar|odisha|goa|himachal|uttarakhand|jharkhand|chhattisgarh)\b/i;

export class LegalMetrologyRulesEngine {
  public static evaluateInspection(
    inspectionId: string,
    extractedFields: ExtractedDeclarationField[],
    commodityInfo: CommodityIdentification | undefined,
    rules: LegalRule[],
    exemptions: RuleExemption[] = [],
    applicabilityRules: RuleApplicability[] = [],
    inspectionDate: string = new Date().toISOString(),
    tamper?: TamperChecklist
  ): {
    results: ComplianceEvaluationResult[];
    summary: ComplianceSummary;
  } {
    const activeRules = rules.filter((r) => {
      if (!r.active) return false;
      if (r.verification_status !== 'verified' && r.verification_status !== 'active') return false;

      const inspDate = new Date(inspectionDate).getTime();
      const effFrom = new Date(r.effective_from).getTime();
      if (isNaN(effFrom) || inspDate < effFrom) return false;

      if (r.effective_to) {
        const effTo = new Date(r.effective_to).getTime();
        if (!isNaN(effTo) && inspDate > effTo) return false;
      }
      return true;
    });

    activeRules.sort((a, b) => (b.priority || 0) - (a.priority || 0));

    const fieldMap = new Map<string, ExtractedDeclarationField>();
    for (const f of extractedFields) {
      const k = f.field_key.toLowerCase();
      const existing = fieldMap.get(k);
      if (
        !existing ||
        (FIELD_STATUS_PRIORITY[f.status] || 0) > (FIELD_STATUS_PRIORITY[existing.status] || 0)
      ) {
        fieldMap.set(k, f);
      }
    }

    const results: ComplianceEvaluationResult[] = [];

    for (const rule of activeRules) {
      const { applicabilityStatus, matchedExemption, skipReason } = this.checkRuleApplicabilityAndExemptions(
        rule,
        commodityInfo,
        fieldMap,
        exemptions,
        applicabilityRules
      );

      if (applicabilityStatus === 'not_applicable') {
        continue;
      }

      if (applicabilityStatus === 'exempt') {
        results.push({
          id: `eval-${inspectionId}-${rule.rule_id}`,
          inspection_id: inspectionId,
          rule_id: rule.rule_id,
          rule_version: rule.version,
          rule_name: rule.rule_name,
          requirement: rule.requirement,
          category: rule.category,
          source_document: rule.source_document,
          source_section: rule.source_section,
          applicability_status: 'exempt',
          result: 'EXEMPT',
          evidence_value: null,
          evidence_text: matchedExemption?.condition || skipReason,
          reason: `Statutory Exemption Applied: ${matchedExemption?.description || skipReason}`,
          evaluated_at: new Date().toISOString(),
        });
        continue;
      }

      const evaluation =
        this.evaluateSpecialRule(rule, fieldMap, commodityInfo, inspectionId, inspectionDate, tamper) ??
        this.evaluateRuleAgainstFields(rule, fieldMap, commodityInfo, inspectionId);
      results.push(this.gateVerdict(evaluation, fieldMap));
    }

    for (const r of results) {
      r.status = toRuleStatus(r.result);
      r.rulepack_id = activeRules.find((a) => a.rule_id === r.rule_id)?.rulepack_id;
    }
    const summary = this.generateSummary(inspectionId, results, commodityInfo);
    return { results, summary };
  }

  private static checkRuleApplicabilityAndExemptions(
    rule: LegalRule,
    commodityInfo: CommodityIdentification | undefined,
    fieldMap: Map<string, ExtractedDeclarationField>,
    exemptions: RuleExemption[],
    _applicabilityRules: RuleApplicability[]
  ): {
    applicabilityStatus: RuleApplicabilityStatus;
    matchedExemption?: RuleExemption;
    skipReason?: string;
  } {
    const category = (commodityInfo?.category || '').toUpperCase();
    const qtyField = fieldMap.get('net_quantity');
    // An unverified quantity can neither exempt a pack nor be used against it.
    const qty = isVerified(qtyField) ? parseQuantity(String(qtyField!.value ?? '')) : null;
    const nameText = `${commodityInfo?.product_name || ''} ${commodityInfo?.generic_name || ''}`;

    // 1. Check Rule-Specific Exemptions (a rule_id of "LM-PC-*" covers the whole pack)
    const activeExemptions = exemptions.filter(
      (e) =>
        e.active &&
        (e.rule_id === rule.rule_id || (e.rule_id.endsWith('*') && rule.rule_id.startsWith(e.rule_id.slice(0, -1))))
    );
    for (const ex of activeExemptions) {
      if (ex.condition.includes('10g') || ex.condition.includes('10ml') || ex.condition.includes('small_package')) {
        if (
          qty &&
          (qty.kind === 'mass' || qty.kind === 'volume') &&
          qty.base <= 10 &&
          !/tobacco|cigarette|bidi|gutkha|khaini|pan\s*masala/i.test(nameText)
        ) {
          return { applicabilityStatus: 'exempt', matchedExemption: ex };
        }
      }
      if (ex.condition.includes('institutional') || ex.condition.includes('industrial')) {
        const otherDecs = combineCompanionText(fieldMap, ['other_visible_declarations', 'price_text']);
        if (/not for retail sale|for institutional use|industrial use only/i.test(otherDecs)) {
          return { applicabilityStatus: 'exempt', matchedExemption: ex };
        }
      }
      if (ex.condition.includes('25kg') || ex.condition.includes('50kg')) {
        const limit = /cement|fertili[sz]er|grain|wheat|paddy|rice|pulse|farm produce/i.test(nameText) ? 50_000 : 25_000;
        if (qty && (qty.kind === 'mass' || qty.kind === 'volume') && qty.base > limit) {
          return { applicabilityStatus: 'exempt', matchedExemption: ex };
        }
      }
    }

    // Single-ingredient food exemption for FSSAI-NUTRITION (Regulation 5(3)(b): water, plain tea/coffee, whole spices)
    if (rule.rule_id.toUpperCase() === 'FSSAI-NUTRITION') {
      const prodName = `${commodityInfo?.product_name || ''} ${commodityInfo?.generic_name || ''}`.toLowerCase();
      const ingField = pickObservedField(fieldMap, ['ingredients_list', 'ingredients']);
      const ingText = String(ingField?.value || '').trim();
      const isPlainWater = /packaged drinking water|mineral water/i.test(prodName);
      const isSingleRawIngredient =
        ingText.length > 0 &&
        !ingText.includes(',') &&
        !ingText.includes(';') &&
        /\b(water|tea|coffee|turmeric|cumin|coriander|pepper|cardamom|clove|salt|sugar|rice|wheat)\b/i.test(ingText);
      if (isPlainWater || (isSingleRawIngredient && !hasContent(pickObservedField(fieldMap, ['nutritional_information', 'nutrition_facts'])))) {
        return {
          applicabilityStatus: 'exempt',
          skipReason: 'Single-ingredient / packaged drinking water is exempt from mandatory Nutrition Panel under FSS Labelling Reg 5(3)(b).',
        };
      }
    }

    // 2. Check Applicability Conditions
    const ruleAppCond = (rule.applicability_condition || 'all_packaged_commodities').toLowerCase();

    const origin = String(pickObservedField(fieldMap, ['country_of_origin'])?.value ?? '').trim();
    const isImported =
      hasContent(pickObservedField(fieldMap, ['importer_name', 'importer_address'])) || FOREIGN(origin);
    if (ruleAppCond === 'imported_commodities_only' && !isImported) {
      return { applicabilityStatus: 'not_applicable', skipReason: 'Rule only applies to imported packaged commodities' };
    }
    if (rule.rule_id === 'LM-PC-R06-ORIGIN' && !isImported && !origin) {
      const address = combineCompanionText(fieldMap, ['manufacturer_address', 'packer_address']);
      if (INDIAN_ADDRESS.test(address)) {
        return {
          applicabilityStatus: 'exempt',
          skipReason: 'Domestic product with an Indian manufacturer address; Rule 6(1)(aa) applies to imported products only.',
        };
      }
    }
    if (
      rule.rule_id === 'FSSAI-VEG-SYMBOL' &&
      /\b(mineral water|drinking water|carbonated water|liquid milk|milk powder|honey|beer|wine|whisky|rum|vodka)\b/i.test(nameText)
    ) {
      return {
        applicabilityStatus: 'exempt',
        skipReason: 'Regulation 5(4) does not apply to mineral, drinking or carbonated water, alcoholic beverages, liquid milk, milk powders or honey.',
      };
    }

    if (ruleAppCond.includes('food_and_beverages_only')) {
      // Also apply FSSAI rules if an FSSAI license or veg/non-veg mark was clearly detected on a GENERAL scan!
      const hasFssaiEvidence = hasContent(
        pickObservedField(fieldMap, ['fssai_license_number', 'veg_nonveg_symbol', 'ingredients_list'])
      );
      if (category !== 'FOOD' && category !== 'BEVERAGES' && !(category === 'GENERAL' && hasFssaiEvidence)) {
        return { applicabilityStatus: 'not_applicable', skipReason: 'Rule only applies to Food & Beverage commodities' };
      }
    }

    if (ruleAppCond.includes('electrical_only') && category !== 'ELECTRICAL_CONSUMER_GOODS') {
      return { applicabilityStatus: 'not_applicable', skipReason: 'Rule only applies to Electrical Consumer Goods' };
    }

    if (ruleAppCond.includes('textiles_only') && category !== 'TEXTILES') {
      return { applicabilityStatus: 'not_applicable', skipReason: 'Rule only applies to Textiles & Garments' };
    }

    if (ruleAppCond.includes('unit_sale_price_applicability')) {
      const isOneUnit = qty && (qty.kind === 'count' ? qty.base === 1 : qty.kind === 'length' ? qty.base === 100 : qty.base === 1000);
      if (isOneUnit && !hasContent(fieldMap.get('unit_sale_price'))) {
        return { applicabilityStatus: 'exempt', skipReason: 'Retail sale price equals the unit sale price (second proviso to Rule 6(11)).' };
      }
    }

    return { applicabilityStatus: 'applicable' };
  }

  private static outcome(
    rule: LegalRule,
    inspectionId: string,
    result: RuleEvaluationResultType,
    reason: string,
    field?: ExtractedDeclarationField
  ): Evaluation {
    return {
      id: `eval-${inspectionId}-${rule.rule_id}`,
      inspection_id: inspectionId,
      rule_id: rule.rule_id,
      rule_version: rule.version,
      rule_name: rule.rule_name,
      requirement: rule.requirement,
      category: rule.category,
      source_document: rule.source_document,
      source_section: rule.source_section,
      applicability_status: 'applicable',
      result,
      evidence_field_key: field?.field_key,
      evidence_value: field?.value ?? null,
      evidence_text: field?.evidence_text ?? null,
      source_image_id: field?.source_image_id,
      source_image_type: field?.source_image_type,
      reason,
      evaluated_at: new Date().toISOString(),
    };
  }

  /** Rules decided by date arithmetic or by the officer's physical check rather than by one printed field. */
  private static evaluateSpecialRule(
    rule: LegalRule,
    fieldMap: Map<string, ExtractedDeclarationField>,
    commodityInfo: CommodityIdentification | undefined,
    inspectionId: string,
    inspectionDate: string,
    tamper?: TamperChecklist
  ): Evaluation | null {
    const done = (result: RuleEvaluationResultType, reason: string, field?: ExtractedDeclarationField) =>
      this.outcome(rule, inspectionId, result, reason, field);

    if (rule.rule_id === 'LM-PC-R18-TAMPER') {
      const answers = tamper?.answers ?? {};
      const found = TAMPER_CHECKS.filter((c) => answers[c.key] === 'found');
      if (found.length > 0) {
        const r = done('FAIL', `Officer observed on the pack: ${found.map((c) => `${c.label} (${c.citation})`).join('; ')}.`);
        return { ...r, evidence_value: tamper?.notes || 'Officer observation', source_image_id: tamper?.image_id };
      }
      return TAMPER_CHECKS.every((c) => answers[c.key] === 'not_found')
        ? { ...done('PASS', 'Officer checked the pack and found no alteration, covering sticker or damage.'), evidence_value: 'Officer check' }
        : done('MANUAL_REVIEW', 'Complete the physical tamper checklist to decide this rule.');
    }

    const isExpiredRule = rule.rule_id === 'FSSAI-EXPIRED-STOCK';
    if (!isExpiredRule && rule.rule_id !== 'LM-PC-DATE-LOGIC') return null;

    const mfgField = pickObservedField(fieldMap, ['manufacturing_date', 'packing_date']);
    const expField = pickObservedField(fieldMap, ['use_by_date', 'expiry_date', 'best_before']);
    const mfg = hasContent(mfgField) ? parseLabelDate(String(mfgField!.value)) : null;
    const exp = hasContent(expField)
      ? (parseLabelDate(String(expField!.value)) ?? resolveShelfLife(String(expField!.value), mfg))
      : null;
    const today = inspectionDay(inspectionDate);
    const expired = exp ? exp.end.getTime() < today : false;
    // "Best before" only marks peak quality; the bar on sale attaches to "Use by" / "Expiry".
    const onlyBestBefore =
      /best\s*before/i.test(String(expField?.evidence_text ?? '')) && !/use\s*by|exp/i.test(String(expField?.evidence_text ?? ''));

    if (isExpiredRule) {
      if (!exp) return done('NOT_OBSERVED', 'No readable Use By / Expiry date to compare with the inspection date.', expField);
      if (!expired) return done('PASS', `Use By / Expiry ${exp.iso} is not before the inspection date.`, expField);
      if (onlyBestBefore) return done('UNCLEAR', `Past its "Best before" date (${exp.iso}). Officer to assess: this is not a Use By / Expiry date.`, expField);
      return done('FAIL', `Expired stock: Use By / Expiry ${exp.iso} is before the inspection date.`, expField);
    }

    if (!mfg && !exp) return done('NOT_OBSERVED', 'No readable dates to check.', mfgField ?? expField);
    if (mfg && mfg.start.getTime() >= today + DAY_MS) {
      return done('FAIL', `Impossible date: manufacture ${mfg.iso} is after the inspection date.`, mfgField);
    }
    if (mfg && exp && exp.end.getTime() <= mfg.start.getTime()) {
      return this.requireBoth(done('FAIL', `Impossible dates: expiry ${exp.iso} is on or before manufacture ${mfg.iso}.`, expField), mfgField);
    }
    const category = (commodityInfo?.category || '').toUpperCase();
    if (expired && category !== 'FOOD' && category !== 'BEVERAGES') {
      return done('UNCLEAR', `The pack is past its declared date (${exp!.iso}). Officer to decide action under the law for this commodity.`, expField);
    }
    if (!mfg) return done('UNCLEAR', 'Only the expiry date was readable, so the dates could not be compared.', expField);
    return done('PASS', 'Declared dates are consistent with each other and with the inspection date.', mfgField);
  }

  private static requireBoth(e: Evaluation, other?: ExtractedDeclarationField): Evaluation {
    return isVerified(other, FAIL_THRESHOLD) ? e : { ...e, needs_officer: true };
  }

  /**
   * The single place that decides whether evidence is good enough for a verdict.
   * PASS needs a verified reading. FAIL needs a stronger one, or an officer's confirmation when the
   * finding rests on something being absent. Anything short of that is unverified, never a violation.
   */
  private static gateVerdict({ needs_officer, ...e }: Evaluation, fieldMap: Map<string, ExtractedDeclarationField>): ComplianceEvaluationResult {
    const field = e.evidence_field_key ? fieldMap.get(e.evidence_field_key) : undefined;
    e.evidence_bbox = field?.bbox ?? null;
    e.evidence_bbox_original = field?.bbox_original ?? null;
    e.evidence_quality_tier = field?.quality_tier;
    if (!e.evidence_field_key || (field && isDeclaredMissing(field))) return e;
    if (!field) {
      return { ...e, result: 'UNCLEAR', reason: 'Suggested by the classifier but not located on the label. Confirm it in the review step.' };
    }
    if (e.result === 'FAIL' && !(needs_officer ? isOfficerConfirmed(field) : isVerified(field, FAIL_THRESHOLD))) {
      return { ...e, result: 'UNCLEAR', reason: `Possible violation, not verified. ${e.reason} Confirm the reading in the review step.` };
    }
    if ((e.result === 'PASS' || e.result === 'EXEMPT') && !isVerified(field)) {
      return { ...e, result: 'UNCLEAR', applicability_status: 'applicable', reason: `Read as "${field.value}" but not verified. Confirm the reading in the review step.` };
    }
    return e;
  }

  private static evaluateRuleAgainstFields(
    rule: LegalRule,
    fieldMap: Map<string, ExtractedDeclarationField>,
    commodityInfo: CommodityIdentification | undefined,
    inspectionId: string
  ): Evaluation {
    const rId = rule.rule_id.toUpperCase();
    const valType = rule.validation_type || 'PRESENCE';

    // Special smart cross-check for FSSAI-ALLERGEN (Regulation 5(14))
    if (rId === 'FSSAI-ALLERGEN') {
      const allergenField = pickObservedField(fieldMap, RULE_FIELD_CANDIDATES['FSSAI-ALLERGEN']);
      if (hasContent(allergenField)) {
        const val = String(allergenField!.value || allergenField!.evidence_text || '').trim();
        return {
          id: `eval-${inspectionId}-${rule.rule_id}`,
          inspection_id: inspectionId,
          rule_id: rule.rule_id,
          rule_version: rule.version,
          rule_name: rule.rule_name,
          requirement: rule.requirement,
          category: rule.category,
          source_document: rule.source_document,
          source_section: rule.source_section,
          applicability_status: 'applicable',
          result: 'PASS',
          evidence_field_key: allergenField!.field_key,
          evidence_value: allergenField!.value || val,
          evidence_text: allergenField!.evidence_text || val,
          source_image_id: allergenField!.source_image_id,
          source_image_type: allergenField!.source_image_type,
          reason: 'Allergen declaration observed on the package label.',
          evaluated_at: new Date().toISOString(),
        };
      }

      // Cross-check ingredients_list when allergen_declaration is absent!
      const ingField = pickObservedField(fieldMap, ['ingredients_list', 'ingredients']);
      if (hasContent(ingField)) {
        const ingText = String(ingField!.value || ingField!.evidence_text || '');
        const detectedAllergens = STATUTORY_ALLERGEN_PATTERNS.filter(([, re]) => re.test(ingText)).map(([name]) => name);
        if (detectedAllergens.length > 0) {
          return {
            id: `eval-${inspectionId}-${rule.rule_id}`,
            inspection_id: inspectionId,
            rule_id: rule.rule_id,
            rule_version: rule.version,
            rule_name: rule.rule_name,
            requirement: rule.requirement,
            category: rule.category,
            source_document: rule.source_document,
            source_section: rule.source_section,
            applicability_status: 'applicable',
            result: 'FAIL',
            needs_officer: !isDeclaredMissing(allergenField),
            evidence_field_key: ingField!.field_key,
            evidence_value: ingField!.value,
            evidence_text: ingField!.evidence_text,
            source_image_id: ingField!.source_image_id,
            source_image_type: ingField!.source_image_type,
            reason: `Ingredients contain statutory allergen(s) [${detectedAllergens.join(', ')}], but no separate Allergen / "Contains:" declaration was observed under FSS Reg 5(14).`,
            evaluated_at: new Date().toISOString(),
          };
        }
        return {
          id: `eval-${inspectionId}-${rule.rule_id}`,
          inspection_id: inspectionId,
          rule_id: rule.rule_id,
          rule_version: rule.version,
          rule_name: rule.rule_name,
          requirement: rule.requirement,
          category: rule.category,
          source_document: rule.source_document,
          source_section: rule.source_section,
          applicability_status: 'exempt',
          result: 'EXEMPT',
          evidence_field_key: ingField!.field_key,
          evidence_value: ingField!.value,
          evidence_text: ingField!.evidence_text,
          source_image_id: ingField!.source_image_id,
          source_image_type: ingField!.source_image_type,
          reason: 'No statutory allergens detected in the observed ingredient list; separate allergen warning not required.',
          evaluated_at: new Date().toISOString(),
        };
      }
    }

    // Candidate keys for each rule (always using pickObservedField so truthy not_observed objects NEVER block!)
    let candidateKeys: string[] = [];
    if (RULE_FIELD_CANDIDATES[rId]) {
      candidateKeys = RULE_FIELD_CANDIDATES[rId];
    } else if (rId.includes('IMPORTER')) {
      candidateKeys = ['importer_name', 'importer_address'];
    } else if (
      rId.includes('MFR') ||
      rId.includes('PACKER') ||
      rule.category.toLowerCase().includes('manufacturer')
    ) {
      candidateKeys = [
        'manufacturer_name',
        'manufacturer_address',
        'packer_name',
        'packer_address',
        'importer_name',
        'importer_address',
        'manufacturer',
      ];
    } else if (rId.includes('QTY') || rId.includes('QUANTITY') || rule.category.toLowerCase().includes('quantity')) {
      candidateKeys = ['net_quantity', 'net_quantity_value'];
    } else if (rId.includes('USP') || rId.includes('UNIT-SALE')) {
      candidateKeys = ['unit_sale_price'];
    } else if (rId.includes('MRP') || rId.includes('PRICE') || rule.category.toLowerCase().includes('pricing')) {
      candidateKeys = ['price_text', 'mrp'];
    } else if (rId.includes('DATE') || rId.includes('MFG') || rule.category.toLowerCase().includes('date')) {
      candidateKeys = ['manufacturing_date', 'packing_date'];
    } else if (rId.includes('CARE') || rId.includes('CONSUMER') || rule.category.toLowerCase().includes('consumer')) {
      candidateKeys = ['consumer_care_contact', 'consumer_care_name', 'consumer_care_address', 'consumer_care'];
    } else if (rId.includes('ORIGIN') || rule.category.toLowerCase().includes('origin')) {
      candidateKeys = ['country_of_origin'];
    } else if (rId.includes('COMMON') || rId.includes('GENERIC') || rule.category.toLowerCase().includes('identity')) {
      candidateKeys = ['generic_name', 'product_name', 'brand'];
    } else if (rId.includes('BARCODE') || rId.includes('GTIN') || rule.category.toLowerCase().includes('code')) {
      candidateKeys = ['barcode', 'gtin', 'qr_code'];
    }

    let primaryField = pickObservedField(fieldMap, candidateKeys);

    // Fallback for Common/Generic Name from commodityInfo when AI identified the product directly
    if ((!primaryField || primaryField.status === 'not_observed') && (rId.includes('COMMON') || rId.includes('GENERIC'))) {
      const fallbackName = commodityInfo?.generic_name || commodityInfo?.product_name;
      if (fallbackName && commodityInfo?.category_status === 'identified') {
        primaryField = {
          field_key: 'generic_name',
          field_name: 'Generic / Common Commodity Name',
          category: 'Product Identity',
          value: fallbackName,
          status: 'clearly_detected',
          confidence: 0.5, // classifier output, not a located declaration
          evidence_text: fallbackName,
        };
      }
    }

    if (!primaryField && !rId.startsWith('FSSAI-')) {
      for (const [, f] of fieldMap.entries()) {
        if (hasContent(f) && f.field_name.toLowerCase().includes(rule.rule_name.toLowerCase().split(' ')[0])) {
          primaryField = f;
          break;
        }
      }
    }

    const missing = candidateKeys.map((k) => fieldMap.get(k)).find(isDeclaredMissing);
    if (missing && !hasContent(primaryField)) {
      return this.outcome(rule, inspectionId, 'FAIL', 'The officer examined the pack and recorded that this declaration is not present on it.', missing);
    }

    if (!primaryField || primaryField.status === 'not_observed' || !hasContent(primaryField)) {
      return {
        id: `eval-${inspectionId}-${rule.rule_id}`,
        inspection_id: inspectionId,
        rule_id: rule.rule_id,
        rule_version: rule.version,
        rule_name: rule.rule_name,
        requirement: rule.requirement,
        category: rule.category,
        source_document: rule.source_document,
        source_section: rule.source_section,
        applicability_status: 'applicable',
        result: 'NOT_OBSERVED',
        evidence_value: null,
        evidence_text: null,
        reason: 'Required declaration was not observed on the submitted package images. Capture additional panel close-ups if present.',
        evaluated_at: new Date().toISOString(),
      };
    }

    if (primaryField.review?.action === 'unreadable' || (primaryField.status === 'unclear' && !isOfficerConfirmed(primaryField))) {
      return {
        id: `eval-${inspectionId}-${rule.rule_id}`,
        inspection_id: inspectionId,
        rule_id: rule.rule_id,
        rule_version: rule.version,
        rule_name: rule.rule_name,
        requirement: rule.requirement,
        category: rule.category,
        source_document: rule.source_document,
        source_section: rule.source_section,
        applicability_status: 'applicable',
        result: 'UNCLEAR',
        evidence_field_key: primaryField.field_key,
        evidence_value: primaryField.value,
        evidence_text: primaryField.evidence_text,
        source_image_id: primaryField.source_image_id,
        source_image_type: primaryField.source_image_type,
        reason: `Evidence exists ("${primaryField.value || primaryField.evidence_text || 'partially legible'}") but is unclear or partially occluded. Requires inspector confirmation.`,
        evaluated_at: new Date().toISOString(),
      };
    }

    // Build combined evidence across companion keys so split fields (e.g. mrp + price_text + mrp_currency) work seamlessly!
    const companionStr = combineCompanionText(fieldMap, candidateKeys);
    const primaryStr = String(primaryField.value || primaryField.evidence_text || '').trim();
    const evidenceStr = companionStr || primaryStr;

    let needsOfficer = false;
    let result: RuleEvaluationResultType = 'PASS';
    let reason = 'Observed declaration satisfies statutory requirements.';

    switch (valType) {
      case 'PRESENCE': {
        if (evidenceStr.length < 2) {
          result = 'FAIL';
          reason = 'Declaration field is blank or contains insufficient text.';
        } else {
          if (rId.includes('MFR') || rId.includes('PACKER')) {
            const fullMfrText = combineCompanionText(fieldMap, [
              'manufacturer_name',
              'manufacturer_address',
              'packer_name',
              'packer_address',
              'importer_name',
              'importer_address',
            ]);
            if (
              !/\d|road|street|plot|lane|area|nagar|industrial|sector|dist|taluk|village|city|state|pin|india/i.test(fullMfrText) &&
              fullMfrText.length < 18
            ) {
              result = 'UNCLEAR';
              reason = 'Manufacturer/Packer name observed, but complete postal address/location details appear incomplete.';
            }
          }
          if (rId === 'FSSAI-NUTRITION') {
            const nutrients: [string, RegExp][] = [
              ['Energy', /energy|kcal|calorie|kj/i],
              ['Protein', /protein/i],
              ['Carbohydrate', /carbohydrate|carbs|dietary\s*fib(?:re|er)|total\s*sugar/i],
              ['Sugars', /sugar/i],
              ['Fat', /fat|lipid/i],
              ['Sodium', /sodium|salt/i],
            ];
            const missing = nutrients.filter(([, re]) => !re.test(evidenceStr)).map(([n]) => n);
            if (missing.length > 0) {
              result = 'UNCLEAR';
              reason = `Nutrition panel observed, but these mandatory nutrients were not confirmed: ${missing.join(', ')}. Verify the full panel (per 100 g/100 ml and per serve).`;
            }
          }
          if (rId === 'FSSAI-VEG-SYMBOL') {
            if (!/veg|vegetarian|green|brown|triangle|circle|dot|egg/i.test(evidenceStr)) {
              result = 'UNCLEAR';
              reason = 'A food-type mark was reported, but it could not be confirmed as the FSSAI green (veg) or brown (non-veg) symbol.';
            }
          }
          if (rId.includes('CARE') || rId.includes('CONSUMER')) {
            const compactCare = evidenceStr.replace(/[\s()\-]/g, '');
            const hasPhoneOrEmail = /\d{6,13}/.test(compactCare) || /1800|@|care|help|contact|toll/i.test(evidenceStr);
            if (!hasPhoneOrEmail) {
              result = 'UNCLEAR';
              reason = 'Consumer care section observed, but phone number or email address could not be conclusively verified.';
            }
          }
        }
        break;
      }

      case 'UNIT': {
        const printed = [primaryField.value, primaryField.evidence_text].filter(Boolean).join(' | ');
        const qty = parseQuantity(String(primaryField.value ?? '')) ?? parseQuantity(printed);
        const unit = qty?.unit.toLowerCase() ?? '';
        const vague = printed.match(/\b(approx(?:imately)?|about|average|minimum|not less than|up\s*to)\b/i);
        if (!qty) {
          result = 'UNCLEAR';
          reason = 'No quantity with a unit could be read from the declaration.';
        } else if (vague) {
          result = 'FAIL';
          reason = `Quantity is qualified by "${vague[0]}", which gives a misleading or inadequate impression of quantity (Rule 12(6)).`;
        } else if (NON_STANDARD_METRIC_UNIT_ALIASES[unit]) {
          result = 'FAIL';
          reason = `Non-standard unit '${qty.unit}' used. The standard symbol is '${NON_STANDARD_METRIC_UNIT_ALIASES[unit]}' (Rule 13).`;
        } else if (!VALID_STANDARD_METRIC_UNITS.includes(unit)) {
          result = 'UNCLEAR';
          reason = `'${qty.unit}' is not a recognised unit. Check whether it is a misreading.`;
        } else if ((unit === 'kg' || unit === 'l') && qty.value < 1) {
          result = 'FAIL';
          reason = `Quantities below one ${unit === 'kg' ? 'kilogram must be in grams' : 'litre must be in millilitres'} (Rule 13(2)).`;
        } else if ((unit === 'g' || unit === 'ml') && qty.value > 1000) {
          result = 'FAIL';
          reason = `Quantities above one ${unit === 'g' ? 'kilogram must be in kilograms' : 'litre must be in litres'} (Rule 13(3)).`;
        } else if (/when\s*packed/i.test(printed)) {
          result = 'UNCLEAR';
          reason = '"When packed" is allowed only for commodities in the Third Schedule (Rule 11(4)). Officer to confirm.';
        }
        break;
      }

      case 'NUMERIC': {
        const numVal = parseFloat(evidenceStr.replace(/[^0-9.]/g, ''));
        if (isNaN(numVal) || numVal <= 0) {
          result = 'FAIL';
          reason = 'Numerical declaration must be a valid positive quantity.';
        }
        break;
      }

      case 'MRP': {
        const mrpCombined = combineCompanionText(fieldMap, ['price_text', 'mrp', 'mrp_currency', 'other_visible_declarations']) || evidenceStr;
        const hasMrpPrefix = /m\.?r\.?p\.?|maximum retail price|max\.? retail price/i.test(mrpCombined);
        const hasTaxesClause =
          /incl\.?\s*(?:of\s*)?all\s*taxes|inclusive\s*of\s*all\s*taxes|all\s*taxes\s*incl/i.test(mrpCombined);
        const hasCurrencySymbol = /rs\.?|₹|inr/i.test(mrpCombined);
        const hasNumericPrice = /[0-9]+(\.[0-9]{1,2})?/.test(mrpCombined);

        if (!hasNumericPrice) {
          result = 'UNCLEAR';
          reason = 'No numerical retail price value could be read.';
        } else if (!hasTaxesClause) {
          result = 'FAIL';
          needsOfficer = true; // text that was not read is not proof that it is absent
          reason = 'Missing mandatory statutory suffix "(Inclusive of all taxes)" or "incl. of all taxes" under Rule 6(1)(e).';
        } else if (!hasMrpPrefix && !hasCurrencySymbol) {
          result = 'UNCLEAR';
          reason = 'Retail price numbers detected, but "MRP" prefix or statutory currency symbol (₹ / Rs.) is not clearly visible.';
        }
        break;
      }

      case 'DATE': {
        // Supports DD/MM/YYYY, DD.MM.YY, MM/YYYY, MM/YY, Mon YYYY, DD Mon YY, YYYY-MM-DD, and relative shelf-life when Mfg/Pkd date is present
        const dateCombined =
          rId === 'FSSAI-EXPIRY'
            ? combineCompanionText(fieldMap, ['use_by_date', 'expiry_date', 'best_before']) || evidenceStr
            : combineCompanionText(fieldMap, ['manufacturing_date', 'packing_date']) || evidenceStr;

        const hasExplicitDate =
          /\b(?:[0-3]?\d[\/.\-\s])?(?:0?[1-9]|1[0-2])[\/.\-\s](?:20[2-3]\d|[2-3]\d)\b/i.test(dateCombined) ||
          /\b(?:[0-3]?\d[\s\/.\-]*)?(?:jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*[\s\/.\-,']*(?:20[2-3]\d|[2-3]\d)\b/i.test(dateCombined) ||
          /\b20[2-3]\d[\/.\-](?:0?[1-9]|1[0-2])(?:[\/.\-][0-3]?\d)?\b/.test(dateCombined);

        const hasRelativeShelfLife =
          rId === 'FSSAI-EXPIRY' &&
          /\b\d+\s*(?:months?|days?|years?)\b/i.test(dateCombined) &&
          hasContent(pickObservedField(fieldMap, ['manufacturing_date', 'packing_date']));

        if (!hasExplicitDate && !hasRelativeShelfLife) {
          result = 'UNCLEAR';
          reason = 'Date marking observed, but format could not be confirmed as a standard date (DD/MM/YYYY, MM/YYYY, Mon YYYY) or valid relative shelf-life.';
        } else if (rId === 'FSSAI-EXPIRY' && /best\s*before/i.test(dateCombined) && !/use\s*by|exp/i.test(dateCombined)) {
          result = 'UNCLEAR';
          reason = 'Only a "Best before" date was read. Regulation 5(10) requires "Expiry/Use by"; "Best before" is optional. Officer to confirm.';
        }
        break;
      }

      case 'TEXT_MATCH': {
        if (rId === 'FSSAI-LICENSE') {
          const licCombined = combineCompanionText(fieldMap, ['fssai_license_number', 'license_numbers', 'other_visible_declarations']) || evidenceStr;
          const candidates = licCombined.match(/\d[\d\s.-]*\d/g) || [];
          const valid14 = candidates.find((c) => c.replace(/\D/g, '').length === 14);
          if (!valid14) {
            result = 'FAIL';
            needsOfficer = true; // a dropped digit is the commonest misreading
            reason = 'FSSAI licence/registration number observed, but it is not a valid 14-digit number.';
          } else {
            const logo = pickObservedField(fieldMap, ['fssai_logo']);
            const mentionsFssai = hasContent(logo) || /\bfssai\b/i.test(licCombined);
            if (!mentionsFssai) {
              result = 'UNCLEAR';
              reason = `Valid 14-digit FSSAI number (${valid14.replace(/\D/g, '')}) observed, but the FSSAI logo/emblem could not be confirmed.`;
            }
          }
          break;
        }
        if (rId.includes('USP') || rId.includes('UNIT-SALE')) {
          const uspOk = /(?:rs\.?|₹|inr)\s*[0-9]+(?:\.[0-9]+)?\s*(?:\/|per\s+)\s*(?:[0-9]+\s*)?(?:g|gm|kg|ml|l|litre|liter|m|cm|piece|pc|unit|n|u)\b/i.test(
            evidenceStr
          );
          if (!uspOk) {
            result = 'FAIL';
            needsOfficer = true; // one misread character breaks the pattern
            reason = 'Unit Sale Price format did not match statutory specification (e.g. ₹ / Rs. xx.xx per g / kg / mL / L / unit).';
          } else {
            const mrp = parseMoney(String(fieldMap.get('mrp')?.value ?? ''));
            const qty = parseQuantity(String(fieldMap.get('net_quantity')?.value ?? ''));
            const usp = evidenceStr.match(/([0-9]+(?:\.[0-9]+)?)\s*(?:\/|per\s+)\s*([0-9]*\s*[a-z]+)/i);
            const per = usp ? parseQuantity(/^\d/.test(usp[2]) ? usp[2] : `1 ${usp[2]}`) : null;
            if (mrp && qty && per && qty.kind === per.kind) {
              const expected = (mrp / qty.base) * per.base;
              if (Math.abs(expected - parseFloat(usp![1])) > Math.max(0.011, expected * 0.02)) {
                result = 'UNCLEAR';
                reason = `Declared unit sale price does not match MRP ÷ net quantity (about Rs. ${expected.toFixed(2)}). Recheck all three readings.`;
              }
            }
          }
          break;
        }
        if (rule.validation_expression) {
          try {
            const regex = new RegExp(rule.validation_expression, 'i');
            if (!regex.test(evidenceStr)) {
              result = 'FAIL';
              reason = `Extracted text did not match required statutory pattern: ${rule.validation_expression}`;
            }
          } catch {
            if (!evidenceStr.toLowerCase().includes(rule.validation_expression.toLowerCase())) {
              result = 'UNCLEAR';
              reason = `Extracted text did not contain required phrase: "${rule.validation_expression}"`;
            }
          }
        }
        break;
      }

      case 'MANUAL_REVIEW': {
        result = 'MANUAL_REVIEW';
        reason = 'This statutory requirement mandates verification and visual confirmation by the inspecting officer.';
        break;
      }

      default: {
        if (evidenceStr.length < 1) {
          result = 'NOT_OBSERVED';
          reason = 'Declaration value could not be observed.';
        }
      }
    }

    // Present the richest display value (e.g. combined price_text for MRP, combined qty for QTY)
    const displayValue =
      rId.includes('MRP')
        ? pickObservedField(fieldMap, ['price_text', 'mrp'])?.value ?? primaryField.value
        : rId.includes('QTY')
        ? pickObservedField(fieldMap, ['net_quantity'])?.value ||
          combineCompanionText(fieldMap, ['net_quantity_value', 'net_quantity_unit']) ||
          primaryField.value
        : primaryField.value;

    return {
      id: `eval-${inspectionId}-${rule.rule_id}`,
      inspection_id: inspectionId,
      rule_id: rule.rule_id,
      rule_version: rule.version,
      rule_name: rule.rule_name,
      requirement: rule.requirement,
      category: rule.category,
      source_document: rule.source_document,
      source_section: rule.source_section,
      applicability_status: 'applicable',
      result,
      needs_officer: needsOfficer,
      evidence_field_key: primaryField.field_key,
      evidence_value: displayValue,
      evidence_text: primaryField.evidence_text || evidenceStr,
      source_image_id: primaryField.source_image_id,
      source_image_type: primaryField.source_image_type,
      reason,
      evaluated_at: new Date().toISOString(),
    };
  }

  static generateSummary(
    inspectionId: string,
    results: ComplianceEvaluationResult[],
    commodityInfo: CommodityIdentification | undefined
  ): ComplianceSummary {
    let passed = 0;
    let failed = 0;
    let not_observed = 0;
    let unclear = 0;
    let exempt = 0;
    let manual_review = 0;

    for (const r of results) {
      if (r.applicability_status === 'exempt' || r.result === 'EXEMPT') {
        exempt++;
      } else {
        switch (r.result) {
          case 'PASS':
            passed++;
            break;
          case 'FAIL':
            failed++;
            break;
          case 'NOT_OBSERVED':
            not_observed++;
            break;
          case 'UNCLEAR':
            unclear++;
            break;
          case 'MANUAL_REVIEW':
            manual_review++;
            break;
        }
      }
    }

    const total_rules = results.length;
    let overall_status: 'compliant' | 'needs_review' | 'potential_non_compliant' = 'compliant';

    if (failed > 0) {
      overall_status = 'potential_non_compliant';
    } else if (
      not_observed > 0 ||
      unclear > 0 ||
      manual_review > 0 ||
      commodityInfo?.category_status === 'needs_review'
    ) {
      overall_status = 'needs_review';
    } else if (passed === 0 && total_rules > 0) {
      overall_status = 'needs_review';
    }

    return {
      inspection_id: inspectionId,
      overall_status,
      total_rules,
      passed,
      failed,
      not_observed,
      unclear,
      exempt,
      manual_review,
      generated_at: new Date().toISOString(),
    };
  }
}
