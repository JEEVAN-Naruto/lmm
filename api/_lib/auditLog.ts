// Stage 7 — append-only, hash-chained audit trail in the local SQLite database.
// Each entry commits to the one before it, so editing, removing or reordering any row breaks verification.

import crypto from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import type { AuditEntry, AuditEvent } from '../../src/types/index.js';
import { canonicalJson, toIst } from '../../src/services/canonical.js';

const GENESIS = '0'.repeat(64);
const sha256 = (s: string) => crypto.createHash('sha256').update(s, 'utf8').digest('hex');

export function initAuditLog(db: DatabaseSync) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS audit_log (
      seq INTEGER PRIMARY KEY AUTOINCREMENT,
      event_id TEXT NOT NULL UNIQUE,
      inspection_id TEXT NOT NULL,
      event_type TEXT NOT NULL,
      inspector_id TEXT NOT NULL,
      payload TEXT NOT NULL,
      client_time_utc TEXT NOT NULL,
      recorded_at_utc TEXT NOT NULL,
      recorded_at_ist TEXT NOT NULL,
      payload_sha256 TEXT NOT NULL,
      prev_hash TEXT NOT NULL,
      entry_hash TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_audit_inspection ON audit_log(inspection_id, seq);
    CREATE TRIGGER IF NOT EXISTS audit_log_no_update BEFORE UPDATE ON audit_log
      BEGIN SELECT RAISE(ABORT, 'audit_log is append-only'); END;
    CREATE TRIGGER IF NOT EXISTS audit_log_no_delete BEFORE DELETE ON audit_log
      BEGIN SELECT RAISE(ABORT, 'audit_log is append-only'); END;
  `);
}

const hashEntry = (e: Omit<AuditEntry, 'seq' | 'entry_hash' | 'payload'>) =>
  sha256(
    canonicalJson([
      e.prev_hash, e.event_id, e.inspection_id, e.event_type, e.inspector_id,
      e.client_time_utc, e.recorded_at_utc, e.recorded_at_ist, e.payload_sha256,
    ])
  );

const fromRow = (r: any): AuditEntry => ({ ...r, payload: JSON.parse(r.payload) });

/** Appends an event. Re-sending the same event_id (an offline retry) returns the stored entry unchanged. */
export function appendAudit(db: DatabaseSync, ev: AuditEvent): AuditEntry {
  const existing = db.prepare('SELECT * FROM audit_log WHERE event_id = ?').get(ev.event_id);
  if (existing) return fromRow(existing);

  const last = db.prepare('SELECT entry_hash FROM audit_log ORDER BY seq DESC LIMIT 1').get() as { entry_hash: string } | undefined;
  const payload = canonicalJson(ev.payload ?? {});
  const now = new Date();
  const entry = {
    event_id: ev.event_id,
    inspection_id: ev.inspection_id,
    event_type: ev.event_type,
    inspector_id: ev.inspector_id,
    client_time_utc: ev.client_time_utc,
    recorded_at_utc: now.toISOString(),
    recorded_at_ist: toIst(now),
    payload_sha256: sha256(payload),
    prev_hash: last?.entry_hash ?? GENESIS,
  };
  const entry_hash = hashEntry(entry);
  db.prepare(
    `INSERT INTO audit_log (event_id, inspection_id, event_type, inspector_id, payload, client_time_utc,
       recorded_at_utc, recorded_at_ist, payload_sha256, prev_hash, entry_hash)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    entry.event_id, entry.inspection_id, entry.event_type, entry.inspector_id, payload, entry.client_time_utc,
    entry.recorded_at_utc, entry.recorded_at_ist, entry.payload_sha256, entry.prev_hash, entry_hash
  );
  return fromRow(db.prepare('SELECT * FROM audit_log WHERE event_id = ?').get(ev.event_id));
}

export function listAudit(db: DatabaseSync, inspectionId?: string): AuditEntry[] {
  const rows = inspectionId
    ? db.prepare('SELECT * FROM audit_log WHERE inspection_id = ? ORDER BY seq').all(inspectionId)
    : db.prepare('SELECT * FROM audit_log ORDER BY seq').all();
  return rows.map(fromRow);
}

/** Recomputes the whole chain. */
export function verifyAudit(db: DatabaseSync): { valid: boolean; entries: number; head_hash: string; broken_at_seq?: number } {
  let prev = GENESIS;
  let entries = 0;
  for (const r of db.prepare('SELECT * FROM audit_log ORDER BY seq').all() as any[]) {
    entries++;
    if (r.prev_hash !== prev || sha256(r.payload) !== r.payload_sha256 || hashEntry(r) !== r.entry_hash) {
      return { valid: false, entries, head_hash: prev, broken_at_seq: r.seq };
    }
    prev = r.entry_hash;
  }
  return { valid: true, entries, head_hash: prev };
}
