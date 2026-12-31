// npm run benchmark -- [--count 60] [--dir path/to/real/labels]
// Runs the real server pipeline + rules engine against golden data and reports accuracy per field and stratum.
//
// With --dir, each photo needs a JSON file of the same name (see benchmark/README.md).

import fs from 'node:fs';
import path from 'node:path';
import { runLabelAnalysis } from '../api/_lib/vision';
import { shutdownOcr } from '../api/_lib/tesseractOcr';
import { LegalMetrologyRulesEngine } from '../src/services/rulesEngine';
import { INITIAL_LEGAL_RULES, INITIAL_RULE_EXEMPTIONS } from '../src/supabase/seedData';
import { isVerified } from '../src/services/reviewPolicy';
import { makeLabel, type LabelCase } from './syntheticLabels';

const arg = (name: string) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] : undefined;
};
const dir = arg('dir');
const count = Number(arg('count') ?? 60);
const inspectionDate = '2026-12-30T06:00:00.000Z';

const loose = (s: unknown) => String(s ?? '').toLowerCase().replace(/[^a-z0-9.]/g, '').replace(/\.00$/, '');

function loadReal(folder: string): LabelCase[] {
  return fs
    .readdirSync(folder)
    .filter((f) => f.endsWith('.json'))
    .map((f) => {
      const base = path.join(folder, f.slice(0, -5));
      const image = ['.jpg', '.jpeg', '.png', '.webp'].map((e) => base + e).find((p) => fs.existsSync(p));
      if (!image) throw new Error(`No image found for ${f}`);
      return { golden: { id: f.slice(0, -5), ...JSON.parse(fs.readFileSync(path.join(folder, f), 'utf8')) }, image: fs.readFileSync(image) };
    });
}

interface Tally { present: number; correct: number; verified: number; verifiedWrong: number }
const blank = (): Tally => ({ present: 0, correct: 0, verified: 0, verifiedWrong: 0 });

const perField = new Map<string, Tally>();
const perStratum = new Map<string, Tally & { packs: number; falseFails: number }>();
let falseViolations = 0;
let trueRules = 0;
let caught = 0;
let flagged = 0;
let injected = 0;
let ruleChecks = 0;
let unverified = 0;

const real = dir ? loadReal(dir) : null;
const total = real?.length ?? count;
const mistakes: string[] = [];
let next = 0;

async function worker() {
  while (next < total) {
    const i = next++;
    const { golden, image } = real ? real[i] : await makeLabel(i);
    const res = await runLabelAnalysis(
      { inspection_id: golden.id, images: [{ id: golden.id, image_type: 'back', image_url: `data:image/jpeg;base64,${image.toString('base64')}` }] },
      { 'x-force-offline-ocr': process.env.OFFLINE_MODE === 'false' ? '' : 'true' }
    );
    const s = perStratum.get(golden.stratum) ?? { ...blank(), packs: 0, falseFails: 0 };
    perStratum.set(golden.stratum, s);
    s.packs++;
    if (res.status !== 200) {
      mistakes.push(`${golden.id}: ${res.body.code}`);
      for (const [k, v] of Object.entries(golden.fields)) if (v !== null) { s.present++; const t = perField.get(k) ?? blank(); t.present++; perField.set(k, t); }
      continue;
    }
    const fields = new Map<string, any>(res.body.fields.map((f: any) => [f.field_key, f]));
    for (const [key, want] of Object.entries(golden.fields)) {
      const t = perField.get(key) ?? blank();
      perField.set(key, t);
      const f = fields.get(key);
      const got = f?.status === 'not_observed' ? null : (f?.normalized_value ?? f?.value);
      const ok = want !== null && got != null && (loose(got) === loose(want) || (key === 'consumer_care_contact' && loose(got).includes(loose(want))));
      const sure = got != null && isVerified(f);
      for (const x of [t, s]) {
        if (want !== null) { x.present++; if (ok) x.correct++; }
        if (sure) { x.verified++; if (!ok) x.verifiedWrong++; }
      }
      if (sure && !ok) mistakes.push(`${golden.id}: verified ${key} = "${got}", truth "${want}"`);
    }
    const { results } = LegalMetrologyRulesEngine.evaluateInspection(
      golden.id, res.body.fields, res.body.commodity_identification, INITIAL_LEGAL_RULES, INITIAL_RULE_EXEMPTIONS, [], inspectionDate
    );
    const truth = new Set(golden.violations);
    injected += truth.size;
    for (const r of results) {
      if (r.rule_id === 'LM-PC-R18-TAMPER') continue; // officer-only
      ruleChecks++;
      if (r.status === 'unverified') unverified++;
      if (truth.has(r.rule_id)) {
        if (r.status === 'fail') caught++;
        else if (r.status === 'unverified') flagged++;
        else mistakes.push(`${golden.id}: MISSED ${r.rule_id} (${r.status}): ${r.reason}`);
      } else {
        trueRules++;
        if (r.status === 'fail') {
          falseViolations++;
          s.falseFails++;
          mistakes.push(`${golden.id}: FALSE VIOLATION ${r.rule_id}: ${r.reason}`);
        }
      }
    }
  }
}

const started = Date.now();
await Promise.all([worker(), worker(), worker()]);
await shutdownOcr();

const pct = (a: number, b: number) => (b ? `${((100 * a) / b).toFixed(1)}%` : 'n/a');
const table = (m: Map<string, Tally>) =>
  Object.fromEntries([...m].sort().map(([k, t]) => [k, { read_correctly: `${t.correct}/${t.present} (${pct(t.correct, t.present)})`, auto_verified: t.verified, auto_verified_but_wrong: t.verifiedWrong }]));
console.log(`\n${total} ${real ? 'supplied' : 'SYNTHETIC'} labels in ${((Date.now() - started) / 1000).toFixed(0)}s`);
console.log('\nPer field'); console.table(table(perField));
console.log('Per stratum'); console.table(table(perStratum));
console.log(`False-positive violations: ${falseViolations}/${trueRules} rule checks (${pct(falseViolations, trueRules)})`);
console.log(`Unverified rate:           ${pct(unverified, ruleChecks)} of rule checks`);
console.log(`Real violations:           ${injected} injected, ${caught} failed automatically, ${flagged} sent to the officer, ${injected - caught - flagged} missed`);
if (mistakes.length) console.log('\nDetails\n' + mistakes.join('\n'));
if (falseViolations > 0) process.exitCode = 1;
