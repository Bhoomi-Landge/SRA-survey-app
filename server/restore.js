// Puts a backup back in place. STOP THE APP FIRST.
//   npm run restore                 lists the backups
//   npm run restore -- <file name>  restores that one
// Before anything is replaced, the database as it is now is saved as one more backup,
// so a restore can itself be undone.
//
// This is also how to move to a real PostgreSQL server: set DATABASE_URL in .env, then restore the newest backup.
import './env.js';
import { copyFileSync, existsSync, mkdirSync, readdirSync } from 'node:fs';
import path from 'node:path';

const port = Number(process.env.PORT) || 5180;
const name = process.argv[2];

// Refuse while the app is running: it would keep writing while the data is being replaced.
if (name && await fetch(`http://localhost:${port}/api/me`, { signal: AbortSignal.timeout(1500) }).then(() => true, () => false)) {
  console.error(`The app is running on port ${port}. Stop it first, then run this again. Nothing was changed.`);
  process.exit(1);
}

// Listing only looks at the folder, so it also works while the app is running.
if (!name) {
  const dir = path.join(path.resolve(import.meta.dirname, '..', process.env.BACKUP_DIR || 'backups'), 'db');
  const found = existsSync(dir) ? readdirSync(dir).filter((f) => /^sra-[\d_-]+\.json\.gz$/.test(f)).sort().reverse() : [];
  console.log(found.length ? `Backups (newest first):\n  ${found.join('\n  ')}\n\nRestore one with:  npm run restore -- <file name>` : 'No backups found.');
  process.exit(0);
}

const { BACKUP_DIR, listBackups, readBackup, backupNow } = await import('./backup.js');
const { loadTables, closeDb, TABLES, UPLOADS } = await import('./db.js');

const all = listBackups().map((b) => b.name);
if (!all.includes(name)) {
  console.error(`No backup called "${name}". Run "npm run restore" to list them.`);
  await closeDb();
  process.exit(1);
}

let data;
try { data = readBackup(name); } catch (e) {
  console.error(`That backup is damaged (${e.message}). Nothing was changed.`);
  await closeDb();
  process.exit(1);
}

const before = await backupNow();
if (!before.ok) {
  console.error(`Could not save the current database first (${before.error}). Nothing was changed.`);
  await closeDb();
  process.exit(1);
}
await loadTables(data.tables); // all or nothing

// Bring back any uploaded file that is missing.
const mirror = path.join(BACKUP_DIR, 'uploads');
mkdirSync(UPLOADS, { recursive: true });
let files = 0;
if (existsSync(mirror)) {
  for (const f of readdirSync(mirror)) {
    if (!existsSync(path.join(UPLOADS, f))) { copyFileSync(path.join(mirror, f), path.join(UPLOADS, f)); files += 1; }
  }
}
await closeDb();
console.log(`Restored ${name}: ${TABLES.map((t) => `${data.tables[t].length} ${t}`).join(', ')}; ${files} missing file(s) brought back.
The database as it was just before is saved as ${before.name}. Start the app again.`);
