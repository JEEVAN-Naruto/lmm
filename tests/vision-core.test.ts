import test from 'node:test';
import assert from 'node:assert/strict';
import { locateText, pairRows, padBox, type OcrWord } from '../src/services/evidence';
import { measureQuality, selectBurstFrames, triageQuality } from '../src/services/imageQuality';

const w = (text: string, x: number, y: number, width = 0.1): OcrWord => ({ text, confidence: 0.9, bbox: { x, y, w: width, h: 0.02 } });

test('row pairing joins a printed caption to the stamp beside it', () => {
  const words = [w('MRP:', 0.1, 0.1), w('Batch:', 0.1, 0.2), w('55.00', 0.6, 0.103), w('B77', 0.6, 0.198)];
  assert.equal(pairRows(words), 'MRP: 55.00\nBatch: B77');
});

test('evidence is found only when the engine really read it', () => {
  const words = [w('Net', 0.1, 0.1), w('Qty:', 0.21, 0.1), w('200', 0.35, 0.1), w('g', 0.46, 0.1, 0.02)];
  const hit = locateText(words, 'Net Qty: 200 g')!;
  assert.ok(Math.abs(hit.bbox.x - 0.1) < 1e-9 && Math.abs(hit.bbox.w - 0.38) < 1e-9);
  assert.equal(locateText(words, '250 g'), null);
});

test('padding stays inside the image', () => {
  assert.deepEqual(padBox({ x: 0, y: 0.9, w: 0.5, h: 0.1 }, 0.5), { x: 0, y: 0.85, w: 0.75, h: 0.15000000000000002 });
});

function frame(sharp: number, glareCell: number | null) {
  const n = 160;
  const data = new Uint8Array(n * n);
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      const cell = Math.floor(y / 20) * 8 + Math.floor(x / 20);
      data[y * n + x] = cell === glareCell ? 255 : 120 + ((x + y) % 2 ? sharp : -sharp);
    }
  return measureQuality({ data, width: n, height: n });
}

test('burst selection prefers sharpness and adds a frame that recovers glare', () => {
  assert.deepEqual(selectBurstFrames([frame(5, null), frame(40, null), frame(20, null)]), [1]);
  assert.deepEqual(selectBurstFrames([frame(40, 10), frame(38, 40), frame(5, null)]).sort(), [0, 1]);
});

test('blank frames are rejected', () => {
  const flat = (v: number) => measureQuality({ data: new Uint8Array(10000).fill(v), width: 100, height: 100 });
  assert.equal(triageQuality(flat(0)).tier, 'HARD_REJECT');
  assert.equal(triageQuality(flat(255)).tier, 'HARD_REJECT');
});
