// Backups: a dated copy of the whole database once a day, plus a mirror of every uploaded file.
//
//   backups/db/sra-2026-12-07_020000.json.gz   one file per backup; the newest BACKUP_KEEP (default 30) are kept
//   backups/uploads/                           every photo, PDF and video (they never change, so each is copied once)
//
// A backup file holds every table as plain rows, so it can be restored into any PostgreSQL:
// the built-in one or a real server. That is also how to move from one to the other.
//
// Settings (in .env):
//   BACKUP_DIR   where to put them (default: the "backups" folder beside the app).
//                Point this at another drive or a synced folder so a disk failure cannot take both copies.
//   BACKUP_KEEP  how many daily copies to keep (default 30)
//
// To go back to a backup: stop the app, then run   npm run restore -- <file name>
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { gunzipSync, gzipSync } from 'node:zlib';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { dumpTables, TABLES, OPTIONAL_TABLES, UPLOADS } from './db.js';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
export const BACKUP_DIR = path.resolve(ROOT, process.env.BACKUP_DIR || 'backups');
export const DB_DIR = path.join(BACKUP_DIR, 'db');
export const UPLOADS_COPY = path.join(BACKUP_DIR, 'uploads');
export const KEEP = Math.max(1, Number(process.env.BACKUP_KEEP) || 30);
export const NAME = /^sra-\d{4}-\d{2}-\d{2}_\d{6}\.json\.gz$/;

const stamp = (d = new Date()) => {
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}_${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
};

export function listBackups() {
  if (!existsSync(DB_DIR)) return [];
  return readdirSync(DB_DIR).filter((f) => NAME.test(f)).sort().reverse().map((name) => {
    const st = statSync(path.join(DB_DIR, name));
    return { name, at: st.mtime.toISOString(), size: st.size };
  });
}

// Reads a backup file back and checks it is whole. Returns { at, tables }.
export function readBackup(name) {
  const data = JSON.parse(gunzipSync(readFileSync(path.join(DB_DIR, name))).toString('utf8'));
  for (const t of OPTIONAL_TABLES) if (data.tables && data.tables[t] === undefined) data.tables[t] = [];
  if (data.format !== 'sra-backup-1' || !TABLES.every((t) => Array.isArray(data.tables?.[t]))) throw new Error('not a complete backup file');
  return data;
}

// Copies upload files that are not in the mirror yet. Returns how many were copied.
function mirrorUploads() {
  mkdirSync(UPLOADS_COPY, { recursive: true });
  let copied = 0;
  for (const f of readdirSync(UPLOADS)) {
    const to = path.join(UPLOADS_COPY, f);
    if (!existsSync(to)) { copyFileSync(path.join(UPLOADS, f), to); copied += 1; }
  }
  return copied;
}

let last = null; // result of the most recent attempt, shown to the admin

// Safe while the app is in use.
export async function backupNow() {
  try {
    mkdirSync(DB_DIR, { recursive: true });
    const tables = await dumpTables();
    const name = `sra-${stamp()}.json.gz`;
    const file = path.join(DB_DIR, name);
    writeFileSync(file, gzipSync(JSON.stringify({ format: 'sra-backup-1', at: new Date().toISOString(), tables })));
    // Read the copy back and compare, so a damaged backup is noticed today and not on the day it is needed.
    let ok = false;
    try { const back = readBackup(name); ok = TABLES.every((t) => back.tables[t].length === tables[t].length); } catch { /* ok stays false */ }
    if (!ok) { rmSync(file, { force: true }); throw new Error('the copy did not match the database'); }
    const files = mirrorUploads();
    for (const old of listBackups().slice(KEEP)) rmSync(path.join(DB_DIR, old.name), { force: true });
    last = { ok: true, at: new Date().toISOString(), name, surveys: tables.surveys.length, files };
  } catch (e) {
    console.error('Backup failed:', e.message);
    last = { ok: false, at: new Date().toISOString(), error: e.message };
  }
  return last;
}

export const backupStatus = () => ({
  last, keep: KEEP, list: listBackups(),
  uploads: existsSync(UPLOADS_COPY) ? readdirSync(UPLOADS_COPY).length : 0,
  folder: process.env.BACKUP_DIR ? BACKUP_DIR : 'backups',
});

// Runs a backup when the newest one is more than a day old: checked at start-up and then every hour.
export function scheduleBackups() {
  const due = () => {
    const newest = listBackups()[0];
    if (!newest || Date.now() - new Date(newest.at).getTime() > 24 * 3600 * 1000) backupNow();
  };
  due();
  setInterval(due, 3600 * 1000).unref();
}
