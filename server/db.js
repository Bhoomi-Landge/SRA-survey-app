// Database: PostgreSQL.
//
//   With DATABASE_URL set in .env (postgres://user:password@host:5432/dbname) the app uses that PostgreSQL
//   server. This is what a real installation should use. Add DATABASE_SSL=1 if the server needs SSL.
//
//   Without it, the app runs PostgreSQL inside itself and keeps the data in server/data/pg.
//   Nothing has to be installed, which suits a laptop or a small pilot, but only this one app can use it.
//
// The SQL is the same either way, so moving from one to the other is a backup and a restore.
import './env.js';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { CLUSTERS } from '../src/data/clusters.js';

export const DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), 'data');
export const UPLOADS = path.join(DIR, 'uploads');
mkdirSync(UPLOADS, { recursive: true });

export const EXTERNAL = !!process.env.DATABASE_URL;
let run;   // (sql, params) -> { rows, count }
let batch; // several statements at once, no parameters
let tx;    // (fn) -> runs fn(run) inside one transaction: all of it is saved, or none of it
let end;

if (EXTERNAL) {
  const { default: pg } = await import('pg');
  const pool = new pg.Pool({
    connectionString: process.env.DATABASE_URL, max: 10,
    ssl: process.env.DATABASE_SSL === '1' ? { rejectUnauthorized: false } : undefined,
  });
  pool.on('error', (e) => console.error('Database connection error:', e.message));
  const shape = (r) => ({ rows: r.rows, count: r.rowCount ?? 0 });
  run = async (sql, params) => shape(await pool.query(sql, params));
  batch = (sql) => pool.query(sql);
  tx = async (fn) => {
    const c = await pool.connect();
    try {
      await c.query('BEGIN');
      const out = await fn(async (sql, params) => shape(await c.query(sql, params)));
      await c.query('COMMIT');
      return out;
    } catch (e) {
      await c.query('ROLLBACK');
      throw e;
    } finally {
      c.release();
    }
  };
  end = () => pool.end();
} else {
  const { PGlite } = await import('@electric-sql/pglite');
  const lite = new PGlite(path.join(DIR, 'pg'));
  await lite.waitReady;
  const shape = (r) => ({ rows: r.rows, count: r.affectedRows ?? 0 });
  run = async (sql, params) => shape(await lite.query(sql, params));
  batch = (sql) => lite.exec(sql);
  tx = (fn) => lite.transaction((t) => fn(async (sql, params) => shape(await t.query(sql, params))));
  end = () => lite.close();
}

// Queries are written with ? for each value; PostgreSQL wants $1, $2, ...
const numbered = (sql) => { let i = 0; return sql.replace(/\?/g, () => `$${++i}`); };

// q(sql).get(...values) -> first row or undefined · .all(...) -> rows · .run(...) -> { changes }
const on = (runner) => (text) => {
  const sql = numbered(text);
  return {
    get: async (...p) => (await runner(sql, p)).rows[0],
    all: async (...p) => (await runner(sql, p)).rows,
    run: async (...p) => ({ changes: (await runner(sql, p)).count }),
  };
};
export const q = on((sql, p) => run(sql, p));
export const exec = (sql) => batch(sql);
// transaction(async (q2) => ...) runs the queries made with q2 as one unit: all saved, or none.
export const transaction = (fn) => tx((runner) => fn(on(runner)));
export const closeDb = () => end();

export const TABLES = ['vendors', 'vendor_clusters', 'users', 'sessions', 'clusters', 'assignments', 'surveys', 'alerts', 'notifications', 'invoices', 'invoice_items'];
// Tables added later: backups made before they existed simply have none of them.
export const OPTIONAL_TABLES = ['vendors', 'vendor_clusters', 'invoices', 'invoice_items'];

// The clusters in the survey shapefile (server/plots/index.json, made by tools/build-plots.py), shaped as app clusters.
export const SAMPLE_CLUSTER_IDS = CLUSTERS.map((c) => c.id); // the made-up clusters the app used to start with
export function plotClusters() {
  const file = path.join(DIR, '..', 'plots', 'index.json');
  if (!existsSync(file)) return null;
  const list = JSON.parse(readFileSync(file, 'utf8'));
  return list.length ? list.map((c) => ({
    id: c.id, slum: c.slum, corp: 'Municipal Corporation of Greater Mumbai', ward: c.ward, district: c.district,
    taluka: c.taluka, village: c.village, scheme: 'no', society: 'no', ownership: [], lat: c.lat, lng: c.lng, target: c.n,
  })) : null;
}

await exec(`
  CREATE TABLE IF NOT EXISTS users (
    id SERIAL PRIMARY KEY, username TEXT UNIQUE NOT NULL, name TEXT NOT NULL, phone TEXT DEFAULT '',
    role TEXT NOT NULL, pass TEXT NOT NULL,
    active INTEGER DEFAULT 1, created_at TEXT,
    imei TEXT DEFAULT '', device_lock INTEGER DEFAULT 0, device_id TEXT, device_at TEXT
  );
  CREATE TABLE IF NOT EXISTS sessions (token TEXT PRIMARY KEY, user_id INTEGER NOT NULL, expires TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS clusters (id TEXT PRIMARY KEY, data TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS assignments (user_id INTEGER, cluster_id TEXT, PRIMARY KEY (user_id, cluster_id));
  CREATE TABLE IF NOT EXISTS surveys (
    id TEXT PRIMARY KEY, cluster_id TEXT, surveyor_id INTEGER, hut_no TEXT, status TEXT, remark TEXT DEFAULT '',
    created_at TEXT, updated_at TEXT, reviewed_at TEXT, reviewed_by INTEGER, data TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS alerts (
    id TEXT PRIMARY KEY, user_id INTEGER, at TEXT, lat DOUBLE PRECISION, lng DOUBLE PRECISION, acc DOUBLE PRECISION,
    status TEXT DEFAULT 'active', resolved_at TEXT
  );
  CREATE TABLE IF NOT EXISTS notifications (
    survey_id TEXT NOT NULL, channel TEXT NOT NULL, dest TEXT, status TEXT NOT NULL, detail TEXT, at TEXT NOT NULL,
    PRIMARY KEY (survey_id, channel)
  );
  CREATE TABLE IF NOT EXISTS vendors (
    id SERIAL PRIMARY KEY, name TEXT NOT NULL, contact TEXT DEFAULT '', phone TEXT DEFAULT '',
    rate DOUBLE PRECISION DEFAULT 0, active INTEGER DEFAULT 1, created_at TEXT
  );
  ALTER TABLE users ADD COLUMN IF NOT EXISTS vendor_id INTEGER;
  ALTER TABLE users ADD COLUMN IF NOT EXISTS contacts TEXT DEFAULT '[]';
  CREATE TABLE IF NOT EXISTS drafts (
    id TEXT PRIMARY KEY, surveyor_id INTEGER NOT NULL, cluster_id TEXT, created_at TEXT, updated_at TEXT, data TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS drafts_by_surveyor ON drafts (surveyor_id);
  ALTER TABLE users DROP CONSTRAINT IF EXISTS users_role_check;
  ALTER TABLE users ADD CONSTRAINT users_role_check CHECK (role IN ('admin', 'surveyor', 'vendor'));
  CREATE TABLE IF NOT EXISTS vendor_clusters (vendor_id INTEGER NOT NULL, cluster_id TEXT NOT NULL, PRIMARY KEY (vendor_id, cluster_id));
  CREATE TABLE IF NOT EXISTS invoices (
    id SERIAL PRIMARY KEY, vendor_id INTEGER NOT NULL, no TEXT DEFAULT '', created_at TEXT NOT NULL,
    period_from TEXT, period_to TEXT, huts INTEGER NOT NULL, rate DOUBLE PRECISION NOT NULL, amount DOUBLE PRECISION NOT NULL,
    status TEXT DEFAULT 'pending', paid_at TEXT
  );
  CREATE TABLE IF NOT EXISTS invoice_items (invoice_id INTEGER NOT NULL, survey_id TEXT PRIMARY KEY);
  CREATE INDEX IF NOT EXISTS invoice_items_by_invoice ON invoice_items (invoice_id);
  CREATE INDEX IF NOT EXISTS surveys_by_surveyor ON surveys (surveyor_id);
  CREATE INDEX IF NOT EXISTS surveys_by_cluster ON surveys (cluster_id, hut_no);
  CREATE INDEX IF NOT EXISTS surveys_by_status ON surveys (status, updated_at);
  CREATE INDEX IF NOT EXISTS sessions_by_user ON sessions (user_id);
  CREATE INDEX IF NOT EXISTS alerts_by_status ON alerts (status, at);
`);
await q('DELETE FROM sessions WHERE expires < ?').run(new Date().toISOString()); // old logins

// Passwords are stored only as salted scrypt hashes.
export function hash(password) {
  const salt = randomBytes(16).toString('hex');
  return `${salt}:${scryptSync(password, salt, 64).toString('hex')}`;
}
export function verify(password, stored) {
  const [salt, key] = stored.split(':');
  const a = Buffer.from(key, 'hex');
  const b = scryptSync(password, salt, 64);
  return a.length === b.length && timingSafeEqual(a, b);
}

// Replaces the contents of every table with the rows given ({ users: [rows], ... }).
// Used when moving the old SQLite data across and when restoring a backup. All or nothing.
export const loadTables = (tables) => tx(async (runner) => {
  const tq = on(runner);
  for (const t of [...TABLES].reverse()) await tq(`DELETE FROM ${t}`).run();
  for (const t of TABLES) {
    for (const row of tables[t] || []) {
      const cols = Object.keys(row);
      await tq(`INSERT INTO ${t} (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`).run(...cols.map((c) => row[c]));
    }
  }
  // New users must get ids after the ones just loaded.
  for (const t of ['users', 'vendors', 'invoices']) {
    await tq(`SELECT setval(pg_get_serial_sequence('${t}', 'id'), COALESCE((SELECT MAX(id) FROM ${t}), 0) + 1, false)`).get();
  }
});

export const dumpTables = async () => {
  const out = {};
  for (const t of TABLES) out[t] = await q(`SELECT * FROM ${t}`).all();
  return out;
};

const empty = !(await q('SELECT COUNT(*)::int AS n FROM users').get()).n;
const OLD = path.join(DIR, 'sra.db');

if (empty && existsSync(OLD)) {
  // First start after the move to PostgreSQL: bring everything across from the old SQLite file.
  // The old file is left where it is, untouched, as a fallback.
  const { DatabaseSync } = await import('node:sqlite');
  const old = new DatabaseSync(OLD, { readOnly: true });
  const has = (t) => !!old.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(t);
  const tables = {};
  for (const t of TABLES) tables[t] = has(t) ? old.prepare(`SELECT * FROM ${t}`).all().map((r) => ({ ...r })) : [];
  old.close();
  await loadTables(tables);
  console.log(`Moved the old database into PostgreSQL: ${TABLES.map((t) => `${tables[t].length} ${t}`).join(', ')}.`);
} else if (empty) {
  // Brand-new installation: one admin account and the clusters from the map data.
  // CHANGE THESE PASSWORDS (Profile > Change password) before real use,
  // or set ADMIN_PASSWORD / SURVEYOR_PASSWORD before the first start.
  const now = new Date().toISOString();
  const add = q('INSERT INTO users (username, name, role, pass, created_at) VALUES (?, ?, ?, ?, ?) RETURNING id');
  await add.get('admin', 'Administrator', 'admin', hash(process.env.ADMIN_PASSWORD || 'admin@123'), now);
  const real = plotClusters(); // a new installation starts with the real clusters when the map data is there
  if (real) {
    for (const c of real) await q('INSERT INTO clusters VALUES (?, ?)').run(c.id, JSON.stringify(c));
  } else {
    for (const c of CLUSTERS) {
      await q('INSERT INTO clusters VALUES (?, ?)').run(c.id, JSON.stringify({ ...c, scheme: 'no', society: 'no', target: 0 }));
    }
  }
}
