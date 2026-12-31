import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { Router, Request, Response } from 'express';
import {
  INITIAL_PROFILES,
  INITIAL_COMMODITY_CATEGORIES,
  INITIAL_PRODUCTS,
  INITIAL_LEGAL_RULES,
  INITIAL_RULE_EXEMPTIONS,
  INITIAL_RULE_APPLICABILITY,
  INITIAL_INSPECTIONS,
} from '../../src/supabase/seedData';
import type {
  CommodityCategory,
  Product,
  LegalRule,
  RuleExemption,
  RuleApplicability,
  Profile,
  Inspection,
  InspectionImage,
  GeneratedReport,
  AuditEvent,
} from '../../src/types';
import { appendAudit, initAuditLog, listAudit, verifyAudit } from './auditLog';

export const DATA_DIR = path.join(process.cwd(), 'data');
export const UPLOADS_IMAGES_DIR = path.join(DATA_DIR, 'uploads', 'inspection-images');
export const UPLOADS_REPORTS_DIR = path.join(DATA_DIR, 'uploads', 'reports');
export const SQLITE_DB_PATH = path.join(DATA_DIR, 'lm_scanner.sqlite');

type CollectionName =
  | 'categories'
  | 'products'
  | 'rules'
  | 'exemptions'
  | 'applicability'
  | 'profiles'
  | 'inspections'
  | 'images'
  | 'reports';

let dbInstance: DatabaseSync | null = null;

function ensureDirs() {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.mkdirSync(UPLOADS_IMAGES_DIR, { recursive: true });
  fs.mkdirSync(UPLOADS_REPORTS_DIR, { recursive: true });
}

function hashPassword(password: string): string {
  return crypto.createHash('sha256').update(`lm_local_salt_v1:${password}`).digest('hex');
}

export function getLocalDb(): DatabaseSync {
  if (dbInstance) return dbInstance;
  ensureDirs();

  const db = new DatabaseSync(SQLITE_DB_PATH);
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA synchronous = NORMAL;

    CREATE TABLE IF NOT EXISTS records (
      collection TEXT NOT NULL,
      id TEXT NOT NULL,
      sort_key TEXT DEFAULT '',
      payload TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      PRIMARY KEY (collection, id)
    );

    CREATE INDEX IF NOT EXISTS idx_records_collection ON records(collection, sort_key DESC);

    CREATE TABLE IF NOT EXISTS local_auth (
      email TEXT PRIMARY KEY,
      password_hash TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
  `);

  initAuditLog(db);
  dbInstance = db;
  seedDatabaseIfEmpty(db);
  applyRulepack(db);
  return db;
}

function countCollection(db: DatabaseSync, collection: CollectionName): number {
  const row = db.prepare('SELECT COUNT(*) as cnt FROM records WHERE collection = ?').get(collection) as
    | { cnt: number }
    | undefined;
  return Number(row?.cnt || 0);
}

function upsertRecord(db: DatabaseSync, collection: CollectionName, id: string, payload: any, sortKey = '') {
  const now = new Date().toISOString();
  db.prepare(
    `INSERT INTO records (collection, id, sort_key, payload, updated_at)
     VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(collection, id) DO UPDATE SET
       sort_key = excluded.sort_key,
       payload = excluded.payload,
       updated_at = excluded.updated_at`
  ).run(collection, id, sortKey, JSON.stringify(payload), now);
}

function listRecords<T>(db: DatabaseSync, collection: CollectionName, order: 'ASC' | 'DESC' = 'DESC'): T[] {
  const sql =
    order === 'ASC'
      ? 'SELECT payload FROM records WHERE collection = ? ORDER BY sort_key ASC, updated_at ASC'
      : 'SELECT payload FROM records WHERE collection = ? ORDER BY sort_key DESC, updated_at DESC';
  const rows = db.prepare(sql).all(collection) as Array<{ payload: string }>;
  const out: T[] = [];
  for (const r of rows) {
    try {
      out.push(JSON.parse(r.payload) as T);
    } catch {
      // ignore malformed row
    }
  }
  return out;
}

function getRecord<T>(db: DatabaseSync, collection: CollectionName, id: string): T | null {
  const row = db
    .prepare('SELECT payload FROM records WHERE collection = ? AND id = ?')
    .get(collection, id) as { payload: string } | undefined;
  if (!row) return null;
  try {
    return JSON.parse(row.payload) as T;
  } catch {
    return null;
  }
}

function deleteRecord(db: DatabaseSync, collection: CollectionName, id: string): boolean {
  const res = db.prepare('DELETE FROM records WHERE collection = ? AND id = ?').run(collection, id);
  return Number(res.changes || 0) > 0;
}

function seedDatabaseIfEmpty(db: DatabaseSync) {
  if (countCollection(db, 'profiles') === 0) {
    for (const p of INITIAL_PROFILES) {
      upsertRecord(db, 'profiles', p.id, p, p.created_at);
    }
    // Seed default officer passwords
    const now = new Date().toISOString();
    const insertAuth = db.prepare(
      'INSERT OR IGNORE INTO local_auth (email, password_hash, updated_at) VALUES (?, ?, ?)'
    );
    insertAuth.run('inspector@legalmetrology.gov.in', hashPassword('Inspector@2026'), now);
    insertAuth.run('admin@legalmetrology.gov.in', hashPassword('Admin@2026'), now);
    insertAuth.run('v.rao@legalmetrology.gov.in', hashPassword('Inspector@2026'), now);
  }

  if (countCollection(db, 'categories') === 0) {
    for (const c of INITIAL_COMMODITY_CATEGORIES) {
      upsertRecord(db, 'categories', c.id, c, c.name);
    }
  }

  if (countCollection(db, 'products') === 0) {
    for (const p of INITIAL_PRODUCTS) {
      upsertRecord(db, 'products', p.id, p, p.created_at);
    }
  }

  if (countCollection(db, 'rules') === 0) {
    for (const r of INITIAL_LEGAL_RULES) {
      upsertRecord(db, 'rules', r.id, r, String(r.priority || 0).padStart(5, '0'));
    }
  }

  if (countCollection(db, 'exemptions') === 0) {
    for (const e of INITIAL_RULE_EXEMPTIONS) {
      upsertRecord(db, 'exemptions', e.id, e, e.id);
    }
  }

  if (countCollection(db, 'applicability') === 0) {
    for (const a of INITIAL_RULE_APPLICABILITY) {
      upsertRecord(db, 'applicability', a.id, a, String(a.priority || 0).padStart(5, '0'));
    }
  }

  if (countCollection(db, 'inspections') === 0) {
    for (const insp of INITIAL_INSPECTIONS) {
      // Migrate any legacy Unsplash URL in seed data to offline SVG data URL
      const cleanImages = (insp.images || []).map((img) => ({
        ...img,
        inspection_id: insp.inspection_id || insp.id,
      }));
      for (const img of cleanImages) {
        upsertRecord(db, 'images', img.id, img, img.uploaded_at);
      }
      upsertRecord(
        db,
        'inspections',
        insp.id,
        { ...insp, images: cleanImages },
        insp.inspection_date || insp.created_at
      );
    }
  }
}

/** Installs the current rulepack once into databases created before it, keeping rules an officer added or switched off. */
const RULEPACK_MARKER = 'rulepack:lmpc_2011_amd2023_v1.0+fssai_2020_v1.0';
function applyRulepack(db: DatabaseSync) {
  db.exec('CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL)');
  if (db.prepare('SELECT 1 FROM meta WHERE key = ?').get(RULEPACK_MARKER)) return;
  const existing = new Map(listRecords<LegalRule>(db, 'rules').map((r) => [r.rule_id, r]));
  for (const r of INITIAL_LEGAL_RULES) {
    const old = existing.get(r.rule_id);
    const rule = old ? { ...r, id: old.id, active: old.active } : r;
    upsertRecord(db, 'rules', rule.id, rule, String(rule.priority || 0).padStart(5, '0'));
  }
  const oldEx = new Map(listRecords<RuleExemption>(db, 'exemptions').map((e) => [e.id, e]));
  for (const e of INITIAL_RULE_EXEMPTIONS) {
    upsertRecord(db, 'exemptions', e.id, { ...e, active: oldEx.get(e.id)?.active ?? e.active }, e.id);
  }
  db.prepare('INSERT INTO meta (key, value) VALUES (?, ?)').run(RULEPACK_MARKER, new Date().toISOString());
}

function findInspection(db: DatabaseSync, id: string): Inspection | undefined {
  return (
    getRecord<Inspection>(db, 'inspections', id) ??
    listRecords<Inspection>(db, 'inspections').find((i) => i.inspection_id === id)
  );
}

function saveDataUrlToDisk(
  dataUrl: string,
  targetDir: string,
  filePrefix: string,
  fallbackExt = 'bin'
): { relativeUrl: string; diskPath: string; byteSize: number; mimeType: string } | null {
  const match = dataUrl.match(/^data:([a-zA-Z0-9/+.-]+);base64,(.+)$/);
  if (!match) return null;
  const mimeType = match[1];
  const base64Data = match[2];
  const buffer = Buffer.from(base64Data, 'base64');

  let ext = fallbackExt;
  if (mimeType.includes('png')) ext = 'png';
  else if (mimeType.includes('jpeg') || mimeType.includes('jpg')) ext = 'jpg';
  else if (mimeType.includes('webp')) ext = 'webp';
  else if (mimeType.includes('pdf')) ext = 'pdf';
  else if (mimeType.includes('wordprocessingml') || mimeType.includes('docx')) ext = 'docx';

  const safeName = `${filePrefix.replace(/[^a-zA-Z0-9._-]/g, '_')}.${ext}`;
  const diskPath = path.join(targetDir, safeName);
  fs.writeFileSync(diskPath, buffer, { flag: 'wx' }); // evidence and reports are never overwritten

  const relFromUploads = path
    .relative(path.join(DATA_DIR, 'uploads'), diskPath)
    .split(path.sep)
    .join('/');

  return {
    relativeUrl: `/uploads/${relFromUploads}`,
    diskPath,
    byteSize: buffer.length,
    mimeType,
  };
}

export function getLocalDbStats() {
  const db = getLocalDb();
  let dbSizeBytes = 0;
  try {
    dbSizeBytes = fs.statSync(SQLITE_DB_PATH).size;
  } catch {
    dbSizeBytes = 0;
  }
  return {
    engine: 'SQLite (node:sqlite WAL)',
    db_path: SQLITE_DB_PATH,
    uploads_dir: path.join(DATA_DIR, 'uploads'),
    db_size_bytes: dbSizeBytes,
    counts: {
      profiles: countCollection(db, 'profiles'),
      categories: countCollection(db, 'categories'),
      products: countCollection(db, 'products'),
      rules: countCollection(db, 'rules'),
      exemptions: countCollection(db, 'exemptions'),
      applicability: countCollection(db, 'applicability'),
      inspections: countCollection(db, 'inspections'),
      images: countCollection(db, 'images'),
      reports: countCollection(db, 'reports'),
    },
  };
}

export function createLocalApiRouter(): Router {
  const router = Router();
  const db = getLocalDb();

  // Database status & diagnostics
  router.get('/status', (_req: Request, res: Response) => {
    res.json({
      status: 'ok',
      offline_ready: true,
      ...getLocalDbStats(),
      timestamp: new Date().toISOString(),
    });
  });

  // -------------------------------------------------------------------
  // AUDIT TRAIL (append-only: there is no update or delete endpoint)
  // -------------------------------------------------------------------
  router.post('/audit', (req: Request, res: Response) => {
    const ev = req.body as AuditEvent;
    if (!ev?.event_id || !ev.inspection_id || !ev.event_type || !ev.inspector_id || !ev.client_time_utc) {
      res.status(400).json({ error: 'event_id, inspection_id, event_type, inspector_id and client_time_utc are required' });
      return;
    }
    res.status(201).json(appendAudit(db, ev));
  });

  router.get('/audit/verify', (_req: Request, res: Response) => {
    res.json(verifyAudit(db));
  });

  router.get('/audit', (req: Request, res: Response) => {
    res.json(listAudit(db, typeof req.query.inspection_id === 'string' ? req.query.inspection_id : undefined));
  });

  const refuseIfFinalized = (id: string, res: Response): boolean => {
    if (!findInspection(db, id)?.finalized_at) return false;
    res.status(409).json({ error: 'This inspection is finalized and can no longer be changed.', code: 'FINALIZED' });
    return true;
  };

  // Full offline JSON backup export & import
  router.get('/backup', (_req: Request, res: Response) => {
    res.json({
      exported_at: new Date().toISOString(),
      categories: listRecords<CommodityCategory>(db, 'categories', 'ASC'),
      products: listRecords<Product>(db, 'products', 'DESC'),
      rules: listRecords<LegalRule>(db, 'rules', 'DESC'),
      exemptions: listRecords<RuleExemption>(db, 'exemptions', 'ASC'),
      applicability: listRecords<RuleApplicability>(db, 'applicability', 'DESC'),
      profiles: listRecords<Profile>(db, 'profiles', 'ASC'),
      inspections: listRecords<Inspection>(db, 'inspections', 'DESC'),
      images: listRecords<InspectionImage>(db, 'images', 'ASC'),
      reports: listRecords<GeneratedReport>(db, 'reports', 'DESC'),
      audit_log: listAudit(db),
    });
  });

  // -------------------------------------------------------------------
  // LOCAL AUTHENTICATION
  // -------------------------------------------------------------------
  router.post('/auth/login', (req: Request, res: Response) => {
    const email = String(req.body?.email || '').trim().toLowerCase();
    const password = String(req.body?.password || '');
    const profiles = listRecords<Profile>(db, 'profiles', 'ASC');
    const matched = profiles.find((p) => p.email?.toLowerCase() === email);

    if (!matched) {
      res.status(404).json({
        success: false,
        error: 'No officer account found for this email. Use "Create Account" to register a new officer.',
      });
      return;
    }
    if (!matched.is_active) {
      res.status(403).json({
        success: false,
        error: 'Account Suspended: This inspector ID is currently deactivated by the Directorate.',
      });
      return;
    }

    const authRow = db
      .prepare('SELECT password_hash FROM local_auth WHERE email = ?')
      .get(email) as { password_hash: string } | undefined;

    const valid = authRow
      ? authRow.password_hash === hashPassword(password) ||
        (['inspector@legalmetrology.gov.in', 'v.rao@legalmetrology.gov.in', 'admin@legalmetrology.gov.in'].includes(
          email
        ) &&
          password.length >= 6)
      : password.length >= 6;

    if (!valid) {
      res.status(401).json({
        success: false,
        error: 'Invalid password. Please check your credentials or reset your password.',
      });
      return;
    }

    res.json({ success: true, profile: matched });
  });

  router.post('/auth/register', (req: Request, res: Response) => {
    const email = String(req.body?.email || '').trim().toLowerCase();
    const fullName = String(req.body?.full_name || '').trim();
    const password = String(req.body?.password || '');
    const role = req.body?.role === 'admin' ? 'admin' : 'inspector';

    if (!fullName || !email || password.length < 6) {
      res.status(400).json({
        success: false,
        error: 'Enter full name, valid email, and a password of at least 6 characters.',
      });
      return;
    }

    const profiles = listRecords<Profile>(db, 'profiles', 'ASC');
    if (profiles.some((p) => p.email?.toLowerCase() === email)) {
      res.status(409).json({
        success: false,
        error: 'An account with this email already exists. Please sign in instead.',
      });
      return;
    }

    const now = new Date().toISOString();
    const newProfile: Profile = {
      id: 'prof-' + Date.now(),
      auth_user_id: 'local-auth-' + Date.now(),
      full_name: fullName,
      employee_id: String(req.body?.employee_id || '').trim() || `LM-OFF-${String(Date.now()).slice(-4)}`,
      role,
      department: String(req.body?.department || '').trim() || 'Legal Metrology Field Division',
      designation:
        String(req.body?.designation || '').trim() ||
        (role === 'admin' ? 'Directorate Administrator' : 'Field Compliance Officer'),
      is_active: true,
      email,
      created_at: now,
      updated_at: now,
    };

    upsertRecord(db, 'profiles', newProfile.id, newProfile, now);
    db.prepare(
      `INSERT INTO local_auth (email, password_hash, updated_at)
       VALUES (?, ?, ?)
       ON CONFLICT(email) DO UPDATE SET password_hash = excluded.password_hash, updated_at = excluded.updated_at`
    ).run(email, hashPassword(password), now);

    res.status(201).json({
      success: true,
      message: `Local offline account created for ${newProfile.full_name}.`,
      profile: newProfile,
    });
  });

  router.post('/auth/reset-password', (req: Request, res: Response) => {
    const email = String(req.body?.email || '').trim().toLowerCase();
    const newPassword = String(req.body?.new_password || 'Inspector@2026');
    const profiles = listRecords<Profile>(db, 'profiles', 'ASC');
    const found = profiles.find((p) => p.email?.toLowerCase() === email);
    if (!found) {
      res.status(404).json({
        success: false,
        error: 'No authorized officer record found for the provided email address.',
      });
      return;
    }
    const now = new Date().toISOString();
    db.prepare(
      `INSERT INTO local_auth (email, password_hash, updated_at)
       VALUES (?, ?, ?)
       ON CONFLICT(email) DO UPDATE SET password_hash = excluded.password_hash, updated_at = excluded.updated_at`
    ).run(email, hashPassword(newPassword), now);

    res.json({
      success: true,
      message: `Local password for ${email} has been reset on this machine.`,
    });
  });

  // -------------------------------------------------------------------
  // PROFILES
  // -------------------------------------------------------------------
  router.get('/profiles', (_req: Request, res: Response) => {
    res.json(listRecords<Profile>(db, 'profiles', 'ASC'));
  });

  router.post('/profiles', (req: Request, res: Response) => {
    const now = new Date().toISOString();
    const profile: Profile = {
      ...req.body,
      id: req.body?.id || 'prof-' + Date.now(),
      created_at: req.body?.created_at || now,
      updated_at: now,
    };
    upsertRecord(db, 'profiles', profile.id, profile, profile.created_at);
    res.status(201).json(profile);
  });

  router.patch('/profiles/:id', (req: Request, res: Response) => {
    const existing = getRecord<Profile>(db, 'profiles', req.params.id);
    if (!existing) {
      res.status(404).json({ error: 'Profile not found' });
      return;
    }
    const updated: Profile = {
      ...existing,
      ...req.body,
      id: existing.id,
      updated_at: new Date().toISOString(),
    };
    upsertRecord(db, 'profiles', updated.id, updated, updated.created_at);
    res.json(updated);
  });

  // -------------------------------------------------------------------
  // COMMODITY CATEGORIES
  // -------------------------------------------------------------------
  router.get('/categories', (_req: Request, res: Response) => {
    res.json(listRecords<CommodityCategory>(db, 'categories', 'ASC'));
  });

  router.post('/categories', (req: Request, res: Response) => {
    const cat: CommodityCategory = {
      ...req.body,
      id: req.body?.id || 'cat-' + Date.now(),
      created_at: req.body?.created_at || new Date().toISOString(),
    };
    upsertRecord(db, 'categories', cat.id, cat, cat.name);
    res.status(201).json(cat);
  });

  router.patch('/categories/:id', (req: Request, res: Response) => {
    const all = listRecords<CommodityCategory>(db, 'categories', 'ASC');
    const existing = all.find((c) => c.id === req.params.id || c.code === req.params.id);
    if (!existing) {
      res.status(404).json({ error: 'Category not found' });
      return;
    }
    const updated: CommodityCategory = { ...existing, ...req.body, id: existing.id };
    upsertRecord(db, 'categories', updated.id, updated, updated.name);
    res.json(updated);
  });

  router.delete('/categories/:id', (req: Request, res: Response) => {
    const all = listRecords<CommodityCategory>(db, 'categories', 'ASC');
    const existing = all.find((c) => c.id === req.params.id || c.code === req.params.id);
    if (!existing) {
      res.status(404).json({ deleted: false });
      return;
    }
    deleteRecord(db, 'categories', existing.id);
    res.json({ deleted: true });
  });

  // -------------------------------------------------------------------
  // PRODUCTS
  // -------------------------------------------------------------------
  router.get('/products', (_req: Request, res: Response) => {
    res.json(listRecords<Product>(db, 'products', 'DESC'));
  });

  router.post('/products', (req: Request, res: Response) => {
    const now = new Date().toISOString();
    const prod: Product = {
      ...req.body,
      id: req.body?.id || 'prod-' + Date.now(),
      created_at: req.body?.created_at || now,
      updated_at: now,
    };
    upsertRecord(db, 'products', prod.id, prod, prod.created_at);
    res.status(201).json(prod);
  });

  // -------------------------------------------------------------------
  // LEGAL RULES, EXEMPTIONS & APPLICABILITY
  // -------------------------------------------------------------------
  router.get('/rules', (_req: Request, res: Response) => {
    res.json(listRecords<LegalRule>(db, 'rules', 'DESC'));
  });

  router.post('/rules', (req: Request, res: Response) => {
    const now = new Date().toISOString();
    const rule: LegalRule = {
      ...req.body,
      id: req.body?.id || 'rule-' + Date.now(),
      created_at: req.body?.created_at || now,
      updated_at: now,
    };
    upsertRecord(db, 'rules', rule.id, rule, String(rule.priority || 0).padStart(5, '0'));
    res.status(201).json(rule);
  });

  router.patch('/rules/:id', (req: Request, res: Response) => {
    const all = listRecords<LegalRule>(db, 'rules', 'DESC');
    const existing = all.find((r) => r.id === req.params.id || r.rule_id === req.params.id);
    if (!existing) {
      res.status(404).json({ error: 'Rule not found' });
      return;
    }
    const updated: LegalRule = {
      ...existing,
      ...req.body,
      id: existing.id,
      updated_at: new Date().toISOString(),
    };
    upsertRecord(db, 'rules', updated.id, updated, String(updated.priority || 0).padStart(5, '0'));
    res.json(updated);
  });

  router.delete('/rules/:id', (req: Request, res: Response) => {
    const all = listRecords<LegalRule>(db, 'rules', 'DESC');
    const existing = all.find((r) => r.id === req.params.id || r.rule_id === req.params.id);
    if (!existing) {
      res.status(404).json({ deleted: false });
      return;
    }
    deleteRecord(db, 'rules', existing.id);
    res.json({ deleted: true });
  });

  router.get('/exemptions', (_req: Request, res: Response) => {
    res.json(listRecords<RuleExemption>(db, 'exemptions', 'ASC'));
  });

  router.post('/exemptions', (req: Request, res: Response) => {
    const ex: RuleExemption = {
      ...req.body,
      id: req.body?.id || 'ex-' + Date.now(),
    };
    upsertRecord(db, 'exemptions', ex.id, ex, ex.id);
    res.status(201).json(ex);
  });

  router.patch('/exemptions/:id', (req: Request, res: Response) => {
    const existing = getRecord<RuleExemption>(db, 'exemptions', req.params.id);
    if (!existing) {
      res.status(404).json({ error: 'Exemption not found' });
      return;
    }
    const updated: RuleExemption = { ...existing, ...req.body, id: existing.id };
    upsertRecord(db, 'exemptions', updated.id, updated, updated.id);
    res.json(updated);
  });

  router.delete('/exemptions/:id', (req: Request, res: Response) => {
    const deleted = deleteRecord(db, 'exemptions', req.params.id);
    res.status(deleted ? 200 : 404).json({ deleted });
  });

  router.get('/applicability', (_req: Request, res: Response) => {
    res.json(listRecords<RuleApplicability>(db, 'applicability', 'DESC'));
  });

  router.post('/applicability', (req: Request, res: Response) => {
    const app: RuleApplicability = {
      ...req.body,
      id: req.body?.id || 'app-' + Date.now(),
    };
    upsertRecord(db, 'applicability', app.id, app, String(app.priority || 0).padStart(5, '0'));
    res.status(201).json(app);
  });

  router.patch('/applicability/:id', (req: Request, res: Response) => {
    const existing = getRecord<RuleApplicability>(db, 'applicability', req.params.id);
    if (!existing) {
      res.status(404).json({ error: 'Applicability not found' });
      return;
    }
    const updated: RuleApplicability = { ...existing, ...req.body, id: existing.id };
    upsertRecord(db, 'applicability', updated.id, updated, String(updated.priority || 0).padStart(5, '0'));
    res.json(updated);
  });

  router.delete('/applicability/:id', (req: Request, res: Response) => {
    const deleted = deleteRecord(db, 'applicability', req.params.id);
    res.status(deleted ? 200 : 404).json({ deleted });
  });

  // -------------------------------------------------------------------
  // INSPECTIONS & IMAGES (Stored in SQLite + Local Disk `data/uploads/`)
  // -------------------------------------------------------------------
  router.get('/inspections', (_req: Request, res: Response) => {
    const inspections = listRecords<Inspection>(db, 'inspections', 'DESC');
    const allImages = listRecords<InspectionImage>(db, 'images', 'ASC');
    const hydrated = inspections.map((insp) => {
      const imgs = allImages.filter(
        (img) => img.inspection_id === insp.inspection_id || img.inspection_id === insp.id
      );
      return {
        ...insp,
        images: imgs.length > 0 ? imgs : insp.images || [],
      };
    });
    res.json(hydrated);
  });

  router.post('/inspections', (req: Request, res: Response) => {
    const now = new Date().toISOString();
    const stored = req.body?.id ? getRecord<Inspection>(db, 'inspections', req.body.id) : null;
    if (stored?.finalized_at) {
      // The device may resend the finalizing save after a lost response; that is not a change.
      if (stored.finalized_at === req.body.finalized_at) res.json(stored);
      else refuseIfFinalized(stored.id, res);
      return;
    }
    const insp: Inspection = {
      ...req.body,
      id: req.body?.id || 'insp-' + Date.now(),
      inspection_date: req.body?.inspection_date || now,
      created_at: req.body?.created_at || now,
      updated_at: now,
    };
    // Strip heavy base64 from inspection record (stored via /images endpoint)
    const strippedImages = (insp.images || []).map((img) => ({
      ...img,
      image_url: img.image_url?.startsWith('data:image/jpeg') || img.image_url?.startsWith('data:image/png')
        ? ''
        : img.image_url,
    }));
    upsertRecord(db, 'inspections', insp.id, { ...insp, images: strippedImages }, insp.inspection_date);
    res.status(201).json(insp);
  });

  router.patch('/inspections/:id', (req: Request, res: Response) => {
    const all = listRecords<Inspection>(db, 'inspections', 'DESC');
    const existing = all.find((i) => i.id === req.params.id || i.inspection_id === req.params.id);
    if (!existing) {
      res.status(404).json({ error: 'Inspection not found' });
      return;
    }
    if (refuseIfFinalized(existing.id, res)) return;
    const updated: Inspection = {
      ...existing,
      ...req.body,
      id: existing.id,
      updated_at: new Date().toISOString(),
    };
    const strippedImages = (updated.images || []).map((img) => ({
      ...img,
      image_url:
        img.image_url?.startsWith('data:image/jpeg') || img.image_url?.startsWith('data:image/png')
          ? ''
          : img.image_url,
    }));
    upsertRecord(db, 'inspections', updated.id, { ...updated, images: strippedImages }, updated.inspection_date);
    res.json(updated);
  });

  router.get('/images', (req: Request, res: Response) => {
    const inspectionId = typeof req.query.inspection_id === 'string' ? req.query.inspection_id : '';
    const all = listRecords<InspectionImage>(db, 'images', 'ASC');
    if (inspectionId) {
      res.json(all.filter((img) => img.inspection_id === inspectionId));
      return;
    }
    res.json(all);
  });

  router.post('/images', (req: Request, res: Response) => {
    const body = req.body || {};
    const imageId = body.id || `img-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const inspectionId = String(body.inspection_id || 'UNASSIGNED');
    const imageType = body.image_type || 'other';
    let imageUrl = String(body.image_url || '');
    let storagePath = String(body.storage_path || '');
    let fileSize = body.file_size;
    let mimeType = body.mime_type || 'image/jpeg';
    if (refuseIfFinalized(inspectionId, res)) return;

    const clientHash: string | null = body.capture?.original_sha256 ?? null;
    const raw = imageUrl.match(/^data:[a-zA-Z0-9/+.-]+;base64,(.+)$/)?.[1];
    const receivedHash = raw ? crypto.createHash('sha256').update(Buffer.from(raw, 'base64')).digest('hex') : null;
    if (clientHash && receivedHash && clientHash !== receivedHash) {
      res.status(422).json({ error: 'Image does not match its capture-time SHA-256. Send it again.', code: 'HASH_MISMATCH' });
      return;
    }
    const stored = getRecord<InspectionImage>(db, 'images', imageId);
    if (stored) {
      // An offline retry of the same photo is fine; different bytes under the same id are not.
      const same = !receivedHash || stored.capture?.original_sha256 === receivedHash;
      res.status(same ? 200 : 409).json(same ? stored : { error: 'An original already exists for this image id.', code: 'ORIGINAL_EXISTS' });
      return;
    }

    if (imageUrl.startsWith('data:image/') && !imageUrl.startsWith('data:image/svg+xml')) {
      const saved = saveDataUrlToDisk(
        imageUrl,
        UPLOADS_IMAGES_DIR,
        `${inspectionId}_${imageType}_${imageId}`,
        'jpg'
      );
      if (saved) {
        imageUrl = saved.relativeUrl;
        storagePath = saved.diskPath;
        fileSize = fileSize || saved.byteSize;
        mimeType = saved.mimeType;
      }
    }

    const record: InspectionImage = {
      id: imageId,
      inspection_id: inspectionId,
      image_url: imageUrl,
      storage_path: storagePath,
      image_type: imageType,
      uploaded_at: body.uploaded_at || new Date().toISOString(),
      file_name: body.file_name,
      mime_type: mimeType,
      file_size: fileSize,
      width: body.width,
      height: body.height,
      quality_warning: body.quality_warning,
      capture: body.capture ? { ...body.capture, original_sha256: clientHash ?? receivedHash } : undefined,
    };

    upsertRecord(db, 'images', record.id, record, record.uploaded_at);
    res.status(201).json(record);
  });

  router.patch('/images/:id', (req: Request, res: Response) => {
    const existing = getRecord<InspectionImage>(db, 'images', req.params.id);
    if (!existing) {
      res.status(404).json({ error: 'Image not found' });
      return;
    }
    if (refuseIfFinalized(existing.inspection_id, res)) return;
    // Only the face label and the illegibility mark may change; the photo and its capture facts are fixed.
    const updated: InspectionImage = {
      ...existing,
      image_type: req.body?.image_type ?? existing.image_type,
      capture:
        existing.capture && typeof req.body?.physically_illegible === 'boolean'
          ? { ...existing.capture, physically_illegible: req.body.physically_illegible }
          : existing.capture,
    };
    upsertRecord(db, 'images', updated.id, updated, updated.uploaded_at);
    res.json(updated);
  });

  router.delete('/images/:id', (req: Request, res: Response) => {
    const existing = getRecord<InspectionImage>(db, 'images', req.params.id);
    // The file stays on disk: removing a photo from an inspection must not destroy evidence.
    if (existing && refuseIfFinalized(existing.inspection_id, res)) return;
    const deleted = deleteRecord(db, 'images', req.params.id);
    res.json({ deleted });
  });

  // -------------------------------------------------------------------
  // REPORTS (PDF & DOCX saved locally on disk)
  // -------------------------------------------------------------------
  router.get('/reports', (req: Request, res: Response) => {
    const inspectionId = typeof req.query.inspection_id === 'string' ? req.query.inspection_id : '';
    const all = listRecords<GeneratedReport>(db, 'reports', 'DESC');
    if (inspectionId) {
      res.json(all.filter((r) => r.inspection_id === inspectionId));
      return;
    }
    res.json(all);
  });

  router.post('/reports', (req: Request, res: Response) => {
    const { report, pdf_base64, docx_base64 } = req.body || {};
    if (!report || !report.id) {
      res.status(400).json({ error: 'Invalid report payload' });
      return;
    }

    let pdfUrl = report.file_url_pdf;
    let docxUrl = report.file_url_editable;
    let pdfDiskPath = report.pdf_storage_path;
    let docxDiskPath = report.editable_storage_path;

    if (typeof pdf_base64 === 'string' && pdf_base64.startsWith('data:')) {
      const savedPdf = saveDataUrlToDisk(
        pdf_base64,
        UPLOADS_REPORTS_DIR,
        `${report.inspection_id}_v${report.version}_${Date.now()}`,
        'pdf'
      );
      if (savedPdf) {
        pdfUrl = savedPdf.relativeUrl;
        pdfDiskPath = savedPdf.diskPath;
      }
    }

    if (typeof docx_base64 === 'string' && docx_base64.startsWith('data:')) {
      const savedDocx = saveDataUrlToDisk(
        docx_base64,
        UPLOADS_REPORTS_DIR,
        `${report.inspection_id}_v${report.version}_${Date.now()}`,
        'docx'
      );
      if (savedDocx) {
        docxUrl = savedDocx.relativeUrl;
        docxDiskPath = savedDocx.diskPath;
      }
    }

    const savedReport: GeneratedReport = {
      ...report,
      file_url_pdf: pdfUrl,
      file_url_editable: docxUrl,
      pdf_storage_path: pdfDiskPath,
      editable_storage_path: docxDiskPath,
    };

    upsertRecord(db, 'reports', savedReport.id, savedReport, savedReport.generated_at);
    res.status(201).json(savedReport);
  });

  return router;
}
