import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import sharp from 'sharp';
import { makeLabel } from '../benchmark/syntheticLabels';
import { prepareImage, sha256 } from '../api/_lib/enhance';
import { shutdownOcr } from '../api/_lib/tesseractOcr';

// The pipeline archives enhanced copies under cwd/data and finds its OCR model under cwd/public.
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lm-pipe-'));
fs.symlinkSync(path.join(process.cwd(), 'public'), path.join(dir, 'public'), 'junction');
process.chdir(dir);
const { runLabelAnalysis, getProviderChain } = await import('../api/_lib/vision');
test.after(async () => {
  await shutdownOcr();
  fs.rmSync(dir, { recursive: true, force: true });
});

const photo = (b: Buffer, extra = {}) => ({ id: 'img-a', image_type: 'back', image_url: `data:image/jpeg;base64,${b.toString('base64')}`, ...extra });
const fieldsOf = (r: any) => Object.fromEntries(r.body.fields.map((f: any) => [f.field_key, f]));

test('a dim photo is restored on a copy, and nothing read from it is treated as verified', async () => {
  const { image, golden } = await makeLabel(4);
  const before = sha256(image);
  const r = await runLabelAnalysis({ images: [photo(image)] }, {});
  const p = r.body.image_processing[0];
  assert.equal(p.quality_tier, 'ENHANCE');
  assert.equal(p.input_sha256, before);
  assert.equal(sha256(image), before);
  assert.ok(p.transforms_applied.includes('clahe_lab_l'));
  assert.equal(sha256(fs.readFileSync(path.join(dir, 'data', p.enhanced_url))), p.enhanced_sha256);
  const f = fieldsOf(r);
  assert.equal(f.net_quantity.normalized_value, golden.fields.net_quantity);
  assert.ok(r.body.fields.every((x: any) => x.confidence <= 0.6));
  assert.ok(f.net_quantity.bbox_original && f.net_quantity.raw_text);
});

test('an unreadable photo is rejected unless submitted as a physically illegible pack', async () => {
  const { image } = await makeLabel(0);
  const blurred = await sharp(image).blur(20).jpeg().toBuffer();
  const refused = await runLabelAnalysis({ images: [photo(blurred)] }, {});
  assert.equal(refused.status, 422);
  assert.equal(refused.body.code, 'HARD_REJECT');
  const accepted = await runLabelAnalysis({ images: [photo(blurred, { physically_illegible: true })] }, {});
  assert.equal(accepted.status, 200);
  assert.ok(accepted.body.fields.every((x: any) => x.confidence <= 0.6));
});

test('a damaged file is rejected without stopping the other photos', async () => {
  const { image } = await makeLabel(0);
  const cut = image.subarray(0, Math.floor(image.length / 3));
  const r = await runLabelAnalysis({ images: [photo(image), photo(cut, { id: 'img-b' })] }, {});
  assert.equal(r.status, 200);
  assert.deepEqual(r.body.image_processing.map((p: any) => p.quality_tier), ['PASS', 'HARD_REJECT']);
  assert.equal(fieldsOf(r).net_quantity.source_image_id, 'img-a');
});

test('a sideways photo is turned upright and evidence still points at the original', async () => {
  const { image, golden } = await makeLabel(0);
  const sideways = await sharp(image).rotate(90).jpeg({ quality: 92 }).toBuffer();
  const r = await runLabelAnalysis({ images: [photo(sideways)] }, {});
  assert.deepEqual(r.body.image_processing[0].transforms_applied.slice(-1), ['rotate_270']);
  const f = fieldsOf(r);
  assert.equal(f.net_quantity.normalized_value, golden.fields.net_quantity);
  // Net quantity is near the top left, so after a quarter turn clockwise it sits near the top right, taller than wide.
  const meta = await sharp(sideways).metadata();
  const b = f.net_quantity.bbox_original;
  assert.ok(b.x > 0.6 && b.y < 0.2 && b.h * meta.height! > b.w * meta.width!);
});

test('a loose quantity that is not declared as net quantity never becomes verified', async () => {
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="500"><rect width="100%" height="100%" fill="#eee"/><g font-family="DejaVu Sans, Arial" font-size="44"><text x="60" y="120">Nutritional Information per</text><text x="60" y="200">100 g</text><text x="60" y="300">Energy 512 kcal Protein 9 g</text></g></svg>';
  const r = await runLabelAnalysis({ images: [photo(await sharp(Buffer.from(svg)).jpeg().toBuffer())] }, {});
  assert.ok(fieldsOf(r).net_quantity.confidence <= 0.4);
});

test('a tilted label is squared up and its boxes map back to the original photo', async () => {
  const { image } = await makeLabel(0);
  const card = await sharp(image).resize({ width: 1200 }).rotate(8, { background: '#222222' }).linear(0.45, 0).png().toBuffer();
  const tilted = await sharp(card).extend({ top: 80, bottom: 80, left: 80, right: 80, background: '#222222' }).jpeg({ quality: 92 }).toBuffer();
  const p = await prepareImage(tilted);
  assert.ok(p.transforms_applied.some((t) => /deskew/.test(t)), p.transforms_applied.join());
  const meta = await sharp(tilted).metadata();
  // The dietary mark sits top right on the label; find it in the squared copy and check the pixels it maps to.
  const { detectDietaryMark } = await import('../api/_lib/enhance');
  const mark = await detectDietaryMark(p);
  assert.equal(mark?.kind, 'veg');
  const b = p.toOriginal(mark!.bbox);
  const { data } = await sharp(tilted)
    .extract({ left: Math.round((b.x + b.w / 2) * meta.width!) - 3, top: Math.round((b.y + b.h / 2) * meta.height!) - 3, width: 6, height: 6 })
    .raw()
    .toBuffer({ resolveWithObject: true });
  const mean = (c: number) => data.filter((_, i) => i % 3 === c).reduce((a, v) => a + v, 0) / 36;
  assert.ok(mean(1) > mean(0) * 1.5 && mean(1) > mean(2) * 1.5, 'mapped centre is the green dot');
});

test('vision model: two passes, agreement verifies, disagreement goes to review, failure falls back offline', async () => {
  const { image } = await makeLabel(0);
  const requests: any[] = [];
  let fail = false;
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (c) => (body += c));
    req.on('end', () => {
      const q = JSON.parse(body);
      requests.push(q);
      if (fail) return void res.writeHead(500).end('{"error":{"message":"down"}}');
      const second = /transcribe small crops/i.test(q.messages[0].content);
      const answer = second
        ? { readings: [{ index: 0, raw_text: 'MRP (Incl. of all taxes): Rs. 165.00', confidence: 0.96 }, { index: 1, raw_text: 'Net Quantity: 260 g', confidence: 0.9 }] }
        : {
            commodity_identification: { category: 'FOOD', product_name: 'Masala Oats', generic_name: 'Masala Oats', confidence: 0.9, category_status: 'identified' },
            raw_ocr: [{ raw_text: 'Masala Oats', detected_elements_count: 2 }],
            fields: [
              { field_key: 'price_text', value: 'MRP Rs. 165.00 (Incl. of all taxes)', evidence_text: 'MRP (Incl. of all taxes): Rs. 165.00', status: 'clearly_detected', confidence: 0.99, image_index: 0, bbox: [60, 630, 590, 655] },
              { field_key: 'net_quantity', value: '200 g', evidence_text: 'Net Quantity: 200 g', status: 'clearly_detected', confidence: 0.99, image_index: 0, bbox: [60, 185, 320, 210] },
              { field_key: 'brand', value: 'ANNAPURNA', status: 'clearly_detected', confidence: 1, image_index: 0, bbox: [9, 9, 2, 2] },
            ],
          };
      res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({ choices: [{ message: { content: JSON.stringify(answer) } }] }));
    });
  });
  await new Promise<void>((r) => server.listen(0, r));
  try {
    const headers = { 'x-local-vision-url': `http://127.0.0.1:${(server.address() as AddressInfo).port}` };
    const r = await runLabelAnalysis({ images: [photo(image)] }, headers);
    const f = fieldsOf(r);
    assert.equal(requests.length, 2);
    assert.equal(requests[1].messages[1].content.filter((c: any) => c.type === 'image_url').length, 2);
    assert.match(requests[0].messages[0].content, /TRANSCRIBE, DO NOT JUDGE/);
    assert.ok(f.price_text.confidence >= 0.9);
    assert.ok(Math.abs(f.price_text.bbox.x - 0.06) < 1e-9);
    assert.ok(f.net_quantity.confidence <= 0.5);
    assert.deepEqual(f.net_quantity.alternate_readings, ['200 g', '260 g']);
    assert.ok(f.brand.confidence <= 0.85 && f.brand.bbox === null);

    fail = true;
    const offline = await runLabelAnalysis({ images: [photo(image)] }, headers);
    assert.equal(offline.status, 200);
    assert.match(offline.body.model_used, /tesseract|windows/);
  } finally {
    server.close();
  }
});

test('provider order and key handling', () => {
  const saved = { ...process.env };
  try {
    Object.assign(process.env, { OFFLINE_MODE: 'false', GROQ_API_KEY: 'gsk_test', OPENROUTER_API_KEY: '', GEMINI_API_KEY: '' });
    delete process.env.LOCAL_VISION_URL;
    assert.deepEqual(getProviderChain().map((c) => c.provider), ['groq', 'local_ocr']);
    process.env.OFFLINE_MODE = 'true';
    assert.deepEqual(getProviderChain().map((c) => c.provider), ['local_ocr']);
  } finally {
    process.env = saved;
  }
});
