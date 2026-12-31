import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { AddressInfo } from 'node:net';
import express from 'express';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lm-custody-'));
process.chdir(dir); // localDb stores everything under cwd/data
const { createLocalApiRouter } = await import('../api/_lib/localDb');
const app = express();
app.use(express.json({ limit: '5mb' }));
app.use(createLocalApiRouter());
const server = app.listen(0);
const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
const call = async (method: string, url: string, body?: unknown) => {
  const r = await fetch(base + url, { method, headers: { 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  return { status: r.status, body: (await r.json()) as any };
};
test.after(() => { server.close(); fs.rmSync(dir, { recursive: true, force: true }); });

const bytes = Buffer.from('pretend jpeg bytes');
const sha = crypto.createHash('sha256').update(bytes).digest('hex');
const image = (id: string, b = bytes, hash = sha) => ({
  id, inspection_id: 'LM-T-1', image_type: 'front', image_url: `data:image/jpeg;base64,${b.toString('base64')}`,
  capture: { original_sha256: hash, captured_at_utc: '2026-12-30T04:30:00.000Z', captured_at_ist: '2026-12-30T10:00:00.000+05:30', gps: null },
});
const event = (n: number, type = 'TEST') => ({
  event_id: `ev-${n}`, inspection_id: 'LM-T-1', event_type: type, inspector_id: 'prof-1', payload: { n }, client_time_utc: '2026-12-30T04:30:00.000Z',
});

test('originals: stored byte-for-byte, retry is idempotent, overwrite and corruption are refused', async () => {
  const first = await call('POST', '/images', image('orig-1'));
  assert.equal(first.status, 201);
  assert.deepEqual(fs.readFileSync(first.body.storage_path), bytes);
  assert.equal((await call('POST', '/images', image('orig-1'))).status, 200);
  const other = Buffer.from('different');
  assert.equal((await call('POST', '/images', image('orig-1', other, crypto.createHash('sha256').update(other).digest('hex')))).status, 409);
  assert.equal((await call('POST', '/images', image('orig-2', other, sha))).body.code, 'HASH_MISMATCH');
  await call('PATCH', '/images/orig-1', { image_type: 'back', image_url: 'x', capture: { original_sha256: 'forged' } });
  const [img] = (await call('GET', '/images?inspection_id=LM-T-1')).body;
  assert.equal(img.image_type, 'back');
  assert.equal(img.capture.original_sha256, sha);
  assert.equal(img.image_url, first.body.image_url);
  await call('DELETE', '/images/orig-1');
  assert.ok(fs.existsSync(first.body.storage_path));
});

test('audit chain: append-only, idempotent and tamper-evident', async () => {
  for (const n of [1, 2, 3]) assert.equal((await call('POST', '/audit', event(n))).status, 201);
  const again = (await call('POST', '/audit', event(2))).body;
  const list = (await call('GET', '/audit?inspection_id=LM-T-1')).body;
  assert.equal(list.length, 3);
  assert.equal(again.seq, 2);
  assert.equal(list[1].prev_hash, list[0].entry_hash);
  assert.match(list[0].recorded_at_ist, /\+05:30$/);
  assert.equal((await call('GET', '/audit/verify')).body.valid, true);

  const raw = new DatabaseSync(path.join(dir, 'data', 'lm_scanner.sqlite'));
  assert.throws(() => raw.exec("UPDATE audit_log SET inspector_id = 'someone-else' WHERE seq = 2"), /append-only/);
  assert.throws(() => raw.exec('DELETE FROM audit_log WHERE seq = 2'), /append-only/);
  // Someone with direct file access can drop the trigger, but the chain then shows it.
  raw.exec("DROP TRIGGER audit_log_no_update; UPDATE audit_log SET payload = '{\"n\":99}' WHERE seq = 2");
  raw.close();
  const verdict = (await call('GET', '/audit/verify')).body;
  assert.equal(verdict.valid, false);
  assert.equal(verdict.broken_at_seq, 2);
});

test('a finalized inspection and its photos are locked', async () => {
  await call('POST', '/inspections', { id: 'insp-1', inspection_id: 'LM-T-2', status: 'draft' });
  await call('POST', '/images', { ...image('orig-9'), inspection_id: 'LM-T-2' });
  assert.equal((await call('PATCH', '/inspections/insp-1', { finalized_at: '2026-12-30T05:00:00Z' })).status, 200);
  assert.equal((await call('PATCH', '/inspections/insp-1', { status: 'compliant' })).status, 409);
  assert.equal((await call('POST', '/inspections', { id: 'insp-1', inspection_id: 'LM-T-2' })).status, 409);
  assert.equal((await call('POST', '/images', { ...image('orig-10'), inspection_id: 'LM-T-2' })).status, 409);
  assert.equal((await call('PATCH', '/images/orig-9', { image_type: 'top' })).status, 409);
  assert.equal((await call('DELETE', '/images/orig-9')).status, 409);
});
