import test from 'node:test';
import assert from 'node:assert/strict';
import { LegalMetrologyRulesEngine } from '../src/services/rulesEngine';
import { INITIAL_LEGAL_RULES, INITIAL_RULE_EXEMPTIONS } from '../src/supabase/seedData';
import { parseLabelDate, parseMoney, parseQuantity, resolveShelfLife } from '../src/services/normalizers';
import type { ExtractedDeclarationField, TamperChecklist } from '../src/types';

const INSPECTED = '2026-12-30T10:00:00+05:30';
type Over = Partial<ExtractedDeclarationField>;
const field = (field_key: string, value: string, over: Over = {}): ExtractedDeclarationField => ({
  field_key,
  field_name: field_key,
  category: 'Other Declarations',
  value,
  evidence_text: value,
  status: 'clearly_detected',
  confidence: 0.95,
  quality_tier: 'PASS',
  ...over,
});
const review = (action: 'confirmed' | 'corrected' | 'unreadable' | 'not_present') => ({
  review: { action, previous_value: null, previous_raw_text: null, reviewer_id: 'o', reviewer_name: 'O', reviewed_at: INSPECTED },
});

const COMPLIANT: Record<string, [string, Over?]> = {
  manufacturer_name: ['Annapurna Foods Pvt Ltd'],
  manufacturer_address: ['Annapurna Foods Pvt Ltd, Plot 14, MIDC, Pune, Maharashtra 411019, India'],
  generic_name: ['Masala Oats'],
  net_quantity: ['200 g'],
  price_text: ['MRP Rs. 50.00 (incl. of all taxes)'],
  mrp: ['50.00'],
  unit_sale_price: ['Rs. 0.25 / g'],
  manufacturing_date: ['12/08/2026', { evidence_text: 'Mfg. Date: 12/08/2026' }],
  use_by_date: ['11/06/2027', { evidence_text: 'Use By Date: 11/06/2027' }],
  batch_number: ['B7794K'],
  consumer_care_contact: ['1800 233 4455, care@annapurna.in'],
  fssai_license_number: ['15577126383781'],
  fssai_logo: ['fssai'],
  veg_nonveg_symbol: ['Green circle in green square (Vegetarian mark)'],
  ingredients_list: ['Rolled Oats, Salt, Milk Solids'],
  nutritional_information: ['Energy 412 kcal Protein 9 g Carbohydrate 66 g Total Sugars 12 g Total Fat 11 g Sodium 310 mg'],
  allergen_declaration: ['Contains Oats, Milk'],
};
const CLEAN: TamperChecklist = {
  answers: {
    mrp_scratched_or_altered: 'not_found',
    dual_mrp_sticker: 'not_found',
    sticker_over_declaration: 'not_found',
    torn_declaration: 'not_found',
    illegible_declaration: 'not_found',
  },
};

function run(changes: Record<string, [string, Over?] | null> = {}, tamper: TamperChecklist | undefined = CLEAN, category = 'FOOD', product_name = 'Masala Oats') {
  const fields = Object.entries({ ...COMPLIANT, ...changes })
    .filter((e): e is [string, [string, Over?]] => e[1] !== null)
    .map(([k, [v, o]]) => field(k, v, o));
  const out = LegalMetrologyRulesEngine.evaluateInspection(
    'T', fields, { category, product_name, confidence: 0.9, category_status: 'identified' },
    INITIAL_LEGAL_RULES, INITIAL_RULE_EXEMPTIONS, [], INSPECTED, tamper
  );
  const by = Object.fromEntries(out.results.map((r) => [r.rule_id, r]));
  return { ...out, by, fails: out.results.filter((r) => r.status === 'fail').map((r) => r.rule_id) };
}

test('a compliant pack passes every applicable rule', () => {
  const r = run();
  assert.deepEqual(r.results.filter((x) => x.status !== 'pass' && x.status !== 'exempt').map((x) => [x.rule_id, x.reason]), []);
  assert.equal(r.summary.overall_status, 'compliant');
  assert.equal(r.by['LM-PC-R06-ORIGIN'].status, 'exempt');
});

test('every result cites a versioned rule in a rulepack', () => {
  for (const r of run().results) {
    assert.ok(r.rule_version && r.rulepack_id && r.source_section && r.requirement, r.rule_id);
    assert.match(r.rulepack_id!, /^(lmpc_2011_amd2023_v1\.0|fssai_2020_v1\.0)$/);
  }
});

test('nothing observed is unverified, never a failure', () => {
  const none = Object.fromEntries(Object.keys(COMPLIANT).map((k) => [k, null]));
  const r = run(none, { answers: {} });
  assert.deepEqual(r.fails, []);
  assert.ok(r.results.every((x) => x.status !== 'pass'));
});

test('no low-confidence, enhanced or unreadable reading can fail or pass a rule', () => {
  const bad: Record<string, [string, Over]> = {
    net_quantity: ['200 gms', {}],
    use_by_date: ['01/02/2026', { evidence_text: 'Use By 01/02/2026' }],
    unit_sale_price: ['0.25', {}],
    fssai_license_number: ['155771263837', {}],
    price_text: ['MRP Rs. 50.00', {}],
  };
  for (const over of [{ confidence: 0.6, status: 'partially_detected' }, { quality_tier: 'ENHANCE' }, review('unreadable')] as Over[]) {
    const r = run(Object.fromEntries(Object.entries(bad).map(([k, [v, o]]) => [k, [v, { ...o, ...over }]])));
    assert.deepEqual(r.fails, []);
    assert.equal(r.by['LM-PC-R06-QTY'].status, 'unverified');
  }
  assert.equal(run({ batch_number: ['B1234', { confidence: 0.5 }] }).by['FSSAI-BATCH'].status, 'unverified');
});

test('an officer-confirmed enhanced reading does support a violation', () => {
  const r = run({ net_quantity: ['200 gms', { quality_tier: 'ENHANCE', confidence: 0.5, ...review('confirmed') }] });
  assert.deepEqual(r.fails, ['LM-PC-R06-QTY']);
});

test('absence is a violation only when the officer says so', () => {
  assert.equal(run({ batch_number: null }).by['FSSAI-BATCH'].status, 'unverified');
  const gone = { status: 'not_observed' as const, value: null, evidence_text: null, ...review('not_present') };
  assert.equal(run({ batch_number: ['', gone] }).by['FSSAI-BATCH'].status, 'fail');
  assert.equal(run({ allergen_declaration: null }).by['FSSAI-ALLERGEN'].status, 'unverified');
  assert.equal(run({ allergen_declaration: ['', gone] }).by['FSSAI-ALLERGEN'].status, 'fail');
  // machine-read price without the tax clause: unverified until the officer confirms the text
  assert.equal(run({ price_text: ['MRP Rs. 50.00'] }).by['LM-PC-R06-MRP'].status, 'unverified');
  assert.equal(run({ price_text: ['MRP Rs. 50.00', review('confirmed')] }).by['LM-PC-R06-MRP'].status, 'fail');
});

test('net quantity wording and units (Rules 12(6) and 13)', () => {
  const qty = (v: string, ev = v) => run({ net_quantity: [v, { evidence_text: ev }], unit_sale_price: ['Rs. 0.25 / g'] }).by['LM-PC-R06-QTY'].status;
  assert.equal(qty('200 g', 'Net Wt. approx 200 g'), 'fail');
  assert.equal(qty('0.5 kg'), 'fail');
  assert.equal(qty('1500 g'), 'fail');
  assert.equal(qty('1000 g'), 'pass');
  assert.equal(qty('200 q'), 'unverified'); // misread unit, not a violation
});

test('date arithmetic', () => {
  const d = (m: string, e: string, label = 'Use By') =>
    run({ manufacturing_date: [m, { evidence_text: `Mfg ${m}` }], use_by_date: [e, { evidence_text: `${label} ${e}` }] });
  assert.equal(d('01/01/2026', '29/12/2026').by['FSSAI-EXPIRED-STOCK'].status, 'fail');
  assert.equal(d('01/01/2026', '30/12/2026').by['FSSAI-EXPIRED-STOCK'].status, 'pass'); // good through its last day
  assert.equal(d('01/01/2026', 'DEC 2026').by['FSSAI-EXPIRED-STOCK'].status, 'pass'); // month-only lasts the month
  assert.equal(d('01/01/2026', '01/06/2026', 'Best Before').by['FSSAI-EXPIRED-STOCK'].status, 'unverified');
  assert.equal(d('31/12/2026', '01/06/2027').by['LM-PC-DATE-LOGIC'].status, 'fail');
  assert.equal(d('30/12/2026', '01/06/2027').by['LM-PC-DATE-LOGIC'].status, 'pass');
  assert.equal(d('01/06/2026', '01/05/2026').by['LM-PC-DATE-LOGIC'].status, 'fail');
});

test('inspection day follows Indian time', () => {
  const at = (iso: string) =>
    LegalMetrologyRulesEngine.evaluateInspection(
      'T', [field('use_by_date', '30/12/2026', { evidence_text: 'Use By 30/12/2026' })],
      { category: 'FOOD', confidence: 1, category_status: 'identified' }, INITIAL_LEGAL_RULES, [], [], iso
    ).results.find((r) => r.rule_id === 'FSSAI-EXPIRED-STOCK')!.status;
  assert.equal(at('2026-12-30T18:00:00Z'), 'pass'); // 23:30 IST on the 30th
  assert.equal(at('2026-12-30T19:00:00Z'), 'fail'); // 00:30 IST on the 31st
});

test('exemptions and imported goods', () => {
  const small = run({ net_quantity: ['8 g'] });
  assert.ok(small.results.filter((r) => r.rule_id.startsWith('LM-PC-')).every((r) => r.status === 'exempt'));
  assert.notEqual(run({ net_quantity: ['8 g'] }, CLEAN, 'FOOD', 'Pan Masala').by['LM-PC-R06-MRP'].status, 'exempt');
  assert.notEqual(run({ net_quantity: ['8 g', { confidence: 0.5 }] }).by['LM-PC-R06-MRP'].status, 'exempt');
  assert.equal(run({ net_quantity: ['30 kg'] }).by['LM-PC-R06-MRP'].status, 'exempt');

  const imp = run({ importer_name: ['Sagar Imports Pvt Ltd, 22 Dock Road, Chennai 600001, India'] });
  assert.equal(imp.by['LM-PC-R06-IMPORTER'].status, 'pass');
  assert.equal(imp.by['LM-PC-R06-ORIGIN'].status, 'unverified');
  assert.equal(run({ country_of_origin: ['Sri Lanka'] }).by['LM-PC-R06-IMPORTER'].status, 'unverified');
  assert.equal(run().by['LM-PC-R06-IMPORTER'], undefined);
});

test('tamper checklist', () => {
  assert.equal(run({}, { answers: {} }).by['LM-PC-R18-TAMPER'].status, 'unverified');
  const r = run({}, { answers: { dual_mrp_sticker: 'found' }, image_id: 'img-9' });
  assert.equal(r.by['LM-PC-R18-TAMPER'].status, 'fail');
  assert.equal(r.by['LM-PC-R18-TAMPER'].source_image_id, 'img-9');
});

test('non-food packs are not judged by food rules', () => {
  const r = run({ fssai_license_number: null, ingredients_list: null, veg_nonveg_symbol: null }, CLEAN, 'HOUSEHOLD', 'Floor Cleaner');
  assert.ok(r.results.every((x) => !x.rule_id.startsWith('FSSAI-')));
});

test('normalizers', () => {
  assert.equal(parseLabelDate('Use by 14 JUL 27')?.iso, '2027-07-14');
  assert.equal(parseLabelDate('07/2027')?.iso, '2027-07');
  assert.equal(parseLabelDate('31/02/2026'), null);
  assert.equal(parseLabelDate('no date'), null);
  assert.equal(resolveShelfLife('Best before 6 months from mfg', parseLabelDate('31/08/2026'))?.iso, '2027-02-28');
  assert.equal(parseMoney('Rs. 1,250.00'), 1250);
  assert.deepEqual(parseQuantity('1.5 L'), { value: 1.5, unit: 'L', kind: 'volume', base: 1500 });
});

test('an officer correction updates every linked field and keeps the machine reading', async () => {
  const { applyReview, fieldsNeedingReview } = await import('../src/services/reviewPolicy');
  const by = { action: 'corrected' as const, reason_code: 'smudged_inkjet' as const, reviewer_id: 'o', reviewer_name: 'O', reviewed_at: INSPECTED };
  let fields = [
    field('price_text', 'MRP Rs. 60.00 (incl. of all taxes)', { confidence: 0.5 }),
    field('mrp', '60.00', { confidence: 0.5 }),
    field('use_by_date', '01/06/2026', { confidence: 0.5, evidence_text: 'Best Before 01/06/2026' }),
    field('expiry_date', '01/06/2026', { confidence: 0.5 }),
  ];
  assert.equal(fieldsNeedingReview(fields, 'FOOD').length, 2);
  fields = applyReview(fields, 'price_text', by, 'MRP Rs. 80.00');
  fields = applyReview(fields, 'use_by_date', by, '02/06/2026');
  const get = (k: string) => fields.find((f) => f.field_key === k)!;
  assert.equal(get('mrp').value, '80.00');
  assert.equal(get('mrp').review!.previous_value, '60.00');
  assert.equal(get('price_text').evidence_text, 'MRP Rs. 80.00'); // the dropped tax clause is not carried over
  assert.equal(get('expiry_date').normalized_value, '2026-06-02');
  assert.match(get('use_by_date').evidence_text!, /^Best before/); // still a best-before date, so still not a bar on sale
  assert.equal(fieldsNeedingReview(fields, 'FOOD').length, 0);
});
