// SRA survey server: API + file storage, and it also serves the app itself.
//   npm run dev    -> development (app is served live through Vite)
//   npm run build && npm start -> production (serves the built app from dist/)
import './env.js'; // must stay first: the files below read their settings from .env
import express from 'express';
import http from 'node:http';
import path from 'node:path';
import { writeFileSync, readFileSync, existsSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { randomBytes, createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { q, transaction, UPLOADS, hash, verify, plotClusters, SAMPLE_CLUSTER_IDS } from './db.js';
import { digilocker } from './digilocker.js';
import { notifyCompleted, notificationsFor } from './notify.js';
import { backupNow, backupStatus, scheduleBackups, DB_DIR, NAME as BACKUP_NAME } from './backup.js';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = Number(process.env.PORT) || 5180;
const HOST = process.env.HOST || 'localhost'; // set HOST=0.0.0.0 to allow phones on the same network
const PROD = process.argv.includes('--prod') || process.env.NODE_ENV === 'production';

const app = express();
const server = http.createServer(app);
const now = () => new Date().toISOString();
const str = (v, max = 80) => String(v ?? '').trim().slice(0, max);
const bad = (res, code, error) => res.status(code).json({ error });

/* ---------- security plumbing ---------- */

app.disable('x-powered-by');
app.use('/api', express.json({ limit: '25mb' }));
// Every change must carry this header. Browsers will not let another site add it,
// which blocks cross-site request forgery against the login cookie.
app.use('/api', (req, res, next) => {
  if (req.method !== 'GET' && req.get('X-Requested-With') !== 'sra') return bad(res, 403, 'forbidden');
  next();
});

const sidOf = (req) => (req.headers.cookie || '').split(';').map((c) => c.trim().split('='))
  .find(([k]) => k === 'sid')?.[1];

const auth = (role) => async (req, res, next) => {
  const sid = sidOf(req);
  const user = sid && await q(`SELECT u.* FROM sessions s JOIN users u ON u.id = s.user_id
    WHERE s.token = ? AND s.expires > ? AND u.active = 1`).get(sid, now());
  if (!user) return bad(res, 401, 'unauthorized');
  if (role && ![].concat(role).includes(user.role)) return bad(res, 403, 'forbidden');
  req.user = user;
  next();
};
const admin = auth('admin');
const staff = auth(['admin', 'vendor']); // the main admin sees everything; a vendor admin only their own vendor's work
// Rows of a joined() list that belong to a vendor admin's own vendor (an admin gets all of them).
const forVendor = (user, rows) => (user.role === 'vendor' ? rows.filter((r) => r.svendor === user.vendor_id) : rows);
const vendorOwns = async (user, surveyorId) => user.role === 'vendor' && !!user.vendor_id
  && !!await q('SELECT 1 FROM users WHERE id = ? AND vendor_id = ?').get(surveyorId, user.vendor_id);
const pub = (u) => ({ id: u.id, username: u.username, name: u.name, phone: u.phone || '', role: u.role });
// The signed-in user, plus the name of the vendor (agency) they work for.
const withVendor = async (u) => ({ ...pub(u), vendor: u.vendor_id ? (await q('SELECT name FROM vendors WHERE id = ?').get(u.vendor_id))?.name || '' : '', vendorId: u.vendor_id || null });

/* ---------- login / account ---------- */

const fails = new Map(); // username -> { n, t }: five wrong passwords locks that name for a minute

app.post('/api/login', async (req, res) => {
  const username = str(req.body?.username).toLowerCase();
  const password = String(req.body?.password ?? '');
  const f = fails.get(username);
  if (f && f.n >= 5 && Date.now() - f.t < 60_000) return bad(res, 429, 'locked');
  const u = await q('SELECT * FROM users WHERE username = ? AND active = 1').get(username);
  if (!u || !verify(password, u.pass)) {
    fails.set(username, { n: (f?.n || 0) + 1, t: Date.now() });
    return bad(res, 401, 'invalid');
  }
  // Phone lock: when the admin has switched it on, the account works only on the first phone
  // (browser) it signs in from. Another phone is refused until the admin resets it.
  if (u.role === 'surveyor' && u.device_lock) {
    const raw = String(req.body?.device ?? '');
    if (!/^[a-f0-9]{32,64}$/.test(raw)) return bad(res, 403, 'device');
    const device = createHash('sha256').update(raw).digest('hex');
    if (!u.device_id) {
      // Registering a phone: if the admin recorded an IMEI, the surveyor must type the same number once.
      if (u.imei) {
        const typed = String(req.body?.imei ?? '').replace(/\D/g, '');
        if (!typed) return bad(res, 403, 'imei');
        if (typed !== u.imei) {
          fails.set(username, { n: (f?.n || 0) + 1, t: Date.now() });
          return bad(res, 403, 'imei_wrong');
        }
      }
      await q('UPDATE users SET device_id = ?, device_at = ? WHERE id = ?').run(device, now(), u.id);
    } else if (u.device_id !== device) return bad(res, 403, 'device');
  }
  fails.delete(username);
  const token = randomBytes(32).toString('hex');
  const week = 7 * 86400;
  await q('INSERT INTO sessions VALUES (?, ?, ?)').run(token, u.id, new Date(Date.now() + week * 1000).toISOString());
  res.setHeader('Set-Cookie', `sid=${token}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${week}${PROD ? '; Secure' : ''}`);
  res.json(await withVendor(u));
});

app.post('/api/logout', async (req, res) => {
  const sid = sidOf(req);
  if (sid) await q('DELETE FROM sessions WHERE token = ?').run(sid);
  res.setHeader('Set-Cookie', 'sid=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0');
  res.json({ ok: true });
});

app.get('/api/me', auth(), async (req, res) => res.json(await withVendor(req.user)));

app.patch('/api/me', auth(), async (req, res) => {
  const name = str(req.body?.name);
  if (!name) return bad(res, 400, 'name');
  await q('UPDATE users SET name = ?, phone = ? WHERE id = ?').run(name, str(req.body?.phone, 15), req.user.id);
  res.json(await withVendor(await q('SELECT * FROM users WHERE id = ?').get(req.user.id)));
});

app.post('/api/me/password', auth(), async (req, res) => {
  const next = String(req.body?.next ?? '');
  if (!verify(String(req.body?.current ?? ''), req.user.pass)) return bad(res, 400, 'wrong');
  if (next.length < 8) return bad(res, 400, 'short');
  await q('UPDATE users SET pass = ? WHERE id = ?').run(hash(next), req.user.id);
  await q('DELETE FROM sessions WHERE user_id = ? AND token != ?').run(req.user.id, sidOf(req)); // sign out other devices
  res.json({ ok: true });
});

/* ---------- clusters ---------- */

const clustersFor = async (user) => (user.role === 'admin'
  ? await q('SELECT data FROM clusters ORDER BY id').all()
  : user.role === 'vendor'
    ? await q(`SELECT c.data FROM clusters c JOIN vendor_clusters v ON v.cluster_id = c.id
         WHERE v.vendor_id = ? ORDER BY c.id`).all(user.vendor_id || 0)
    : await q(`SELECT c.data FROM clusters c JOIN assignments a ON a.cluster_id = c.id
         WHERE a.user_id = ? ORDER BY c.id`).all(user.id)
).map((r) => JSON.parse(r.data));

const OWNERSHIP = ['state', 'central', 'municipal', 'mhada', 'private', 'board'];
const num = (v) => (v === '' || v == null || Number.isNaN(Number(v)) ? null : Number(v));

function cleanCluster(b = {}) {
  const c = {
    id: str(b.id, 12).toUpperCase(),
    slum: str(b.slum), corp: str(b.corp), ward: str(b.ward, 12), district: str(b.district),
    taluka: str(b.taluka), village: str(b.village),
    scheme: b.scheme === 'yes' ? 'yes' : 'no', society: b.society === 'yes' ? 'yes' : 'no',
    ownership: (Array.isArray(b.ownership) ? b.ownership : []).filter((o) => OWNERSHIP.includes(o)),
    lat: num(b.lat), lng: num(b.lng), target: Math.max(0, Math.floor(num(b.target) || 0)),
  };
  const ok = /^[A-Z0-9_/-]{1,12}$/.test(c.id) && c.slum && c.corp && c.ward && c.district && c.taluka
    && c.village && c.ownership.length
    && (c.lat == null || Math.abs(c.lat) <= 90) && (c.lng == null || Math.abs(c.lng) <= 180);
  return ok ? c : null;
}

app.get('/api/clusters', auth(), async (req, res) => res.json(await clustersFor(req.user)));

app.post('/api/admin/clusters', admin, async (req, res) => {
  const c = cleanCluster(req.body);
  if (!c) return bad(res, 400, 'invalid');
  if (await q('SELECT 1 FROM clusters WHERE id = ?').get(c.id)) return bad(res, 409, 'exists');
  await q('INSERT INTO clusters VALUES (?, ?)').run(c.id, JSON.stringify(c));
  res.json(c);
});

app.patch('/api/admin/clusters/:id', admin, async (req, res) => {
  const c = cleanCluster({ ...req.body, id: req.params.id });
  if (!c) return bad(res, 400, 'invalid');
  if (!(await q('UPDATE clusters SET data = ? WHERE id = ?').run(JSON.stringify(c), c.id)).changes) return bad(res, 404, 'missing');
  res.json(c);
});

// Brings in the clusters from the survey shapefile (see tools/build-plots.py) and, optionally, clears the made-up demo
// clusters and demo surveys. A backup is taken first.
app.post('/api/admin/import-clusters', admin, async (req, res) => {
  const list = plotClusters();
  if (!list) return bad(res, 404, 'nomap');
  await backupNow();
  const out = { added: 0, kept: 0, demoSurveys: 0, demoClusters: 0 };
  if (req.body?.wipeDemo !== false) {
    const demo = (await q("SELECT id FROM surveys WHERE id LIKE 'demo%'").all()).map((r) => r.id);
    for (const id of demo) {
      await q('DELETE FROM invoice_items WHERE survey_id = ?').run(id);
      await q('DELETE FROM notifications WHERE survey_id = ?').run(id);
      await q('DELETE FROM surveys WHERE id = ?').run(id);
    }
    await q('DELETE FROM invoices WHERE NOT EXISTS (SELECT 1 FROM invoice_items i WHERE i.invoice_id = invoices.id)').run();
    // An invoice that lost some huts is worked out again from the huts it still has.
    await q('UPDATE invoices SET huts = (SELECT COUNT(*) FROM invoice_items i WHERE i.invoice_id = invoices.id)').run();
    await q('UPDATE invoices SET amount = ROUND((huts * rate)::numeric, 2)::double precision').run();
    out.demoSurveys = demo.length;
    // The starter "Demo Surveyor" goes too, unless it already has real surveys (then it is only switched off).
    const ds = await q("SELECT id FROM users WHERE username = 'surveyor' AND name = 'Demo Surveyor' AND role = 'surveyor'").get();
    if (ds) {
      await q('DELETE FROM assignments WHERE user_id = ?').run(ds.id);
      await q('DELETE FROM sessions WHERE user_id = ?').run(ds.id);
      if ((await q('SELECT COUNT(*)::int AS n FROM surveys WHERE surveyor_id = ?').get(ds.id)).n) {
        await q('UPDATE users SET active = 0 WHERE id = ?').run(ds.id);
      } else {
        await q('DELETE FROM alerts WHERE user_id = ?').run(ds.id);
        await q('DELETE FROM users WHERE id = ?').run(ds.id);
      }
      out.demoUser = true;
    }
    for (const id of SAMPLE_CLUSTER_IDS) {
      out.demoClusters += (await q('DELETE FROM clusters WHERE id = ?').run(id)).changes;
      await q('DELETE FROM assignments WHERE cluster_id = ?').run(id);
      await q('DELETE FROM vendor_clusters WHERE cluster_id = ?').run(id);
    }
  }
  for (const c of list) {
    const done = await q('INSERT INTO clusters VALUES (?, ?) ON CONFLICT (id) DO NOTHING').run(c.id, JSON.stringify(c));
    if (done.changes) out.added += 1; else out.kept += 1; // an existing cluster keeps what the admin already set
  }
  res.json(out);
});

/* ---------- files ---------- */

const TYPES = {
  'application/pdf': 'pdf', 'image/jpeg': 'jpg', 'image/png': 'png',
  'video/mp4': 'mp4', 'video/webm': 'webm', 'video/quicktime': 'mov', 'video/3gpp': '3gp',
};
const saveFile = (buffer, ext) => {
  const file = `${randomBytes(16).toString('hex')}.${ext}`; // name is never taken from the user
  writeFileSync(path.join(UPLOADS, file), buffer);
  return `/uploads/${file}`;
};

app.post('/api/files', auth(), express.raw({ type: Object.keys(TYPES), limit: '60mb' }), (req, res) => {
  const type = (req.get('Content-Type') || '').split(';')[0];
  if (!TYPES[type] || !Buffer.isBuffer(req.body) || !req.body.length) return bad(res, 415, 'type');
  let name = 'file';
  try { name = decodeURIComponent(req.get('X-File-Name') || 'file').slice(0, 120); } catch { /* keep default */ }
  res.json({ url: saveFile(req.body, TYPES[type]), name, type });
});

// Uploaded files are only readable when logged in.
app.use('/uploads', auth(), express.static(UPLOADS, {
  setHeaders: (res) => res.setHeader('X-Content-Type-Options', 'nosniff'),
}));

/* ---------- surveys: surveyor sync ---------- */

const JPEG = 'data:image/jpeg;base64,';
// Photos arrive embedded in the survey; store each as a real file and keep only its URL.
function extractImages(s) {
  const slots = [[s.owner, 'passbook'], ...['annexB', 'pre', 'cur', 'other'].map((k) => [s.docs?.files, k]),
    ...['hut', 'owner', 'family', 'extra', 'side', 'statement', 'video'].map((k) => [s.media, k])];
  for (const [obj, key] of slots) {
    const f = obj?.[key];
    if (!f || typeof f !== 'object') continue;
    if (typeof f.data === 'string' && f.data.startsWith(JPEG)) {
      f.url = saveFile(Buffer.from(f.data.slice(JPEG.length), 'base64'), 'jpg');
    }
    delete f.data;
    if (f.url && !/^\/uploads\/[a-f0-9]{32}\.[a-z0-9]{2,4}$/.test(f.url)) delete f.url;
  }
}

const fullSurvey = (r) => ({
  ...JSON.parse(r.data), id: r.id, status: 'submitted', remark: '',
  createdAt: r.created_at, updatedAt: r.updated_at, synced: true,
});

app.post('/api/sync', auth('surveyor'), async (req, res) => {
  const isObj = (v) => v && typeof v === 'object';
  for (const s of Array.isArray(req.body?.surveys) ? req.body.surveys : []) {
    if (!isObj(s) || !/^[a-z0-9]{4,40}$/i.test(s.id || '') || ![s.hut, s.owner, s.docs, s.media].every(isObj)) continue;
    if (!await q('SELECT 1 FROM clusters WHERE id = ?').get(String(s.clusterId))) continue;
    const old = await q('SELECT surveyor_id, status FROM surveys WHERE id = ?').get(s.id);
    if (old) continue; // a survey is submitted once; after that it cannot be changed
    // A new survey is accepted only for a cluster the admin has allotted to this surveyor.
    if (!old && !await q('SELECT 1 FROM assignments WHERE user_id = ? AND cluster_id = ?').get(req.user.id, String(s.clusterId))) continue;
    extractImages(s);
    const { id, status, remark, synced, ...data } = s;
    await q(`INSERT INTO surveys (id, cluster_id, surveyor_id, hut_no, status, remark, created_at, updated_at, data)
       VALUES (?, ?, ?, ?, 'submitted', '', ?, ?, ?)
       ON CONFLICT (id) DO NOTHING`)
      .run(id, String(s.clusterId), req.user.id, str(s.hut.hutNo, 12), str(s.createdAt, 30) || now(), now(), JSON.stringify(data));
    await q('DELETE FROM drafts WHERE id = ?').run(id); // the draft became the final survey
    notifyCompleted(s).catch(() => {}); // WhatsApp + email to the head of the family, once per survey
  }
  // Unfinished surveys are kept in their own table, so they follow the surveyor to any phone but never count as surveys.
  for (const s of Array.isArray(req.body?.drafts) ? req.body.drafts : []) {
    if (!isObj(s) || !/^[a-z0-9]{4,40}$/i.test(s.id || '') || ![s.hut, s.owner, s.docs, s.media].every(isObj)) continue;
    if (await q('SELECT 1 FROM surveys WHERE id = ?').get(s.id)) continue;
    const had = await q('SELECT surveyor_id FROM drafts WHERE id = ?').get(s.id);
    if (had && had.surveyor_id !== req.user.id) continue;
    if (!await q('SELECT 1 FROM assignments WHERE user_id = ? AND cluster_id = ?').get(req.user.id, String(s.clusterId))) continue;
    extractImages(s);
    const { id, status, remark, synced, ...data } = s;
    await q(`INSERT INTO drafts (id, surveyor_id, cluster_id, created_at, updated_at, data) VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT (id) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at WHERE drafts.surveyor_id = excluded.surveyor_id`)
      .run(id, req.user.id, String(s.clusterId), str(s.createdAt, 30) || now(), now(), JSON.stringify(data));
  }
  // The surveyor's emergency contacts live on their account, so any phone they sign in on shows the same list.
  if (Array.isArray(req.body?.contacts)) {
    const list = req.body.contacts.slice(0, 5)
      .map((c) => ({ id: str(c?.id, 20), name: str(c?.name, 30), phone: String(c?.phone ?? '').replace(/[^\d+]/g, '').slice(0, 16) }))
      .filter((c) => c.id && c.name && c.phone.replace(/\D/g, '').length >= 7);
    await q('UPDATE users SET contacts = ? WHERE id = ?').run(JSON.stringify(list), req.user.id);
  }
  for (const a of Array.isArray(req.body?.alerts) ? req.body.alerts : []) {
    if (!isObj(a) || !/^[a-z0-9]{4,40}$/i.test(a.id || '')) continue;
    await q('INSERT INTO alerts (id, user_id, at, lat, lng, acc) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT (id) DO NOTHING')
      .run(a.id, req.user.id, str(a.at, 30) || now(), num(a.pos?.lat), num(a.pos?.lng), num(a.pos?.acc));
  }
  res.json({
    surveys: (await q('SELECT * FROM surveys WHERE surveyor_id = ?').all(req.user.id)).map(fullSurvey),
    drafts: (await q('SELECT * FROM drafts WHERE surveyor_id = ?').all(req.user.id)).map((r) => ({
      ...JSON.parse(r.data), id: r.id, status: 'draft', createdAt: r.created_at, updatedAt: r.updated_at, synced: true,
    })),
    contacts: JSON.parse((await q('SELECT contacts FROM users WHERE id = ?').get(req.user.id))?.contacts || '[]'),
    clusters: await clustersFor(req.user),
  });
});

/* ---------- surveys: admin review ---------- */

const joined = async () => (await q(`SELECT s.*, u.name AS sname, u.username AS suser, u.vendor_id AS svendor FROM surveys s
  LEFT JOIN users u ON u.id = s.surveyor_id ORDER BY s.updated_at DESC`).all())
  .map((r) => ({ ...r, status: 'submitted', d: JSON.parse(r.data) })); // there is no approve / return step
const ownerName = (d) => [d.owner?.name, d.owner?.surname].filter(Boolean).join(' ');

// Other surveys (any surveyor) that carry the same Aadhaar or mobile number as this one.
const aadhaarOf = (o) => (/^\d{12}$/.test(o?.aadhaar || '') ? o.aadhaar : '');
const mobileOf = (o) => (/^\d{10}$/.test(o?.mobile || '') ? o.mobile : '');
function duplicatesOf(id, owner, rows) {
  const a = aadhaarOf(owner), m = mobileOf(owner);
  if (!a && !m) return [];
  return rows.filter((r) => r.id !== id).flatMap((r) => {
    const fields = [];
    if (a && aadhaarOf(r.d.owner) === a) fields.push('aadhaar');
    if (m && mobileOf(r.d.owner) === m) fields.push('mobile');
    return fields.length ? [{ fields, id: r.id, clusterId: r.cluster_id, hutNo: r.hut_no, name: ownerName(r.d),
      surveyor: r.sname || '', status: r.status }] : [];
  });
}

// The surveyor's phone asks before submitting. It learns only where the match is, not whose it is.
app.post('/api/duplicates', auth('surveyor'), async (req, res) => {
  const b = req.body || {};
  res.json(duplicatesOf(str(b.id, 40), { aadhaar: String(b.aadhaar ?? ''), mobile: String(b.mobile ?? '') }, await joined())
    .map((d) => ({ fields: d.fields, clusterId: d.clusterId, hutNo: d.hutNo })));
});

app.get('/api/admin/surveys', staff, async (req, res) => {
  const rows = forVendor(req.user, await joined());
  // Count each number once, so marking duplicates stays quick however many surveys there are.
  const seen = { a: new Map(), m: new Map() };
  const bump = (map, v) => { if (v) map.set(v, (map.get(v) || 0) + 1); };
  rows.forEach((r) => { bump(seen.a, aadhaarOf(r.d.owner)); bump(seen.m, mobileOf(r.d.owner)); });
  res.json(rows.map((r) => ({
    dup: seen.a.get(aadhaarOf(r.d.owner)) > 1 || seen.m.get(mobileOf(r.d.owner)) > 1,
    id: r.id, clusterId: r.cluster_id, slum: r.d.cluster?.slum || '', hutNo: r.hut_no, hutFloor: r.d.hut?.hutFloor || '',
    name: ownerName(r.d), surveyor: r.sname || '', status: r.status, updatedAt: r.updated_at, gps: r.d.gps || null,
    len: r.d.owner?.len || '', wid: r.d.owner?.wid || '', family: r.d.owner?.family || '',
  })));
});

// Scanning a hut's QR code: the code carries only the survey id, and the details are read from the database here.
// Aadhaar and other identity numbers are never sent; a surveyor can look up huts of the clusters allotted to them.
// Hut outlines drawn from the survey shapefile (see tools/build-plots.py): an index of clusters, then one file per cluster.
// They carry no resident names. Files are compressed once and kept in memory.
const PLOTS = path.join(ROOT, 'server', 'plots');
const plotCache = new Map();
function sendPlots(res, name) {
  const file = path.join(PLOTS, `${name}.json`);
  if (!plotCache.has(name)) {
    if (!existsSync(file)) return name === 'index' ? res.json([]) : bad(res, 404, 'missing');
    plotCache.set(name, gzipSync(readFileSync(file)));
  }
  res.set({ 'Content-Type': 'application/json', 'Content-Encoding': 'gzip', 'Cache-Control': 'private, max-age=3600' });
  res.send(plotCache.get(name));
}
app.get('/api/plots', auth(), (req, res) => sendPlots(res, 'index'));
app.get('/api/plots/:id', auth(), (req, res) => {
  if (!/^[A-Za-z0-9_-]{1,40}$/.test(req.params.id) || req.params.id === 'index') return bad(res, 404, 'missing');
  sendPlots(res, req.params.id);
});

app.get('/api/hut/:id', auth(), async (req, res) => {
  const id = String(req.params.id || '');
  if (!/^[a-z0-9]{4,40}$/i.test(id)) return bad(res, 400, 'invalid');
  const r = await q(`SELECT s.*, u.name AS sname FROM surveys s LEFT JOIN users u ON u.id = s.surveyor_id WHERE s.id = ?`).get(id);
  if (!r) return bad(res, 404, 'missing');
  if (req.user.role !== 'admin' && r.surveyor_id !== req.user.id && !await vendorOwns(req.user, r.surveyor_id)
    && !await q('SELECT 1 FROM assignments WHERE user_id = ? AND cluster_id = ?').get(req.user.id, r.cluster_id)) return bad(res, 403, 'forbidden');
  const d = JSON.parse(r.data);
  const o = d.owner || {};
  res.json({
    id: r.id, clusterId: r.cluster_id, slum: d.cluster?.slum || '', ward: d.cluster?.ward || '',
    hutNo: r.hut_no, hutFloor: d.hut?.hutFloor || '', name: ownerName(d), status: 'submitted',
    family: o.family || '', len: o.len || '', wid: o.wid || '', special: !!o.special, since: o.since || '',
    remarks: o.remarks || '', surveyor: r.sname || '', updatedAt: r.updated_at, gps: d.gps || null,
    ownership: d.hut?.ownership || [], hutUse: d.hut?.hutUse || '',
    mobile: o.mobile || '', addr: o.addr || '', pin: o.pin || '', gender: o.gender || '', village: d.cluster?.village || '',
    taluka: d.cluster?.taluka || '', district: d.cluster?.district || '',
  });
});

app.get('/api/admin/surveys/:id', staff, async (req, res) => {
  const r = await q(`SELECT s.*, u.name AS sname FROM surveys s LEFT JOIN users u ON u.id = s.surveyor_id
    WHERE s.id = ?`).get(req.params.id);
  if (!r || (req.user.role === 'vendor' && !await vendorOwns(req.user, r.surveyor_id))) return bad(res, 404, 'missing');
  const full = fullSurvey(r);
  res.json({ ...full, surveyorName: r.sname || '', reviewedAt: r.reviewed_at, notifications: await notificationsFor(r.id),
    duplicates: duplicatesOf(r.id, full.owner, forVendor(req.user, await joined())) });
});

// Admin can send the completion messages again (for example after the accounts are set up).
app.post('/api/admin/surveys/:id/notify', admin, async (req, res) => {
  const r = await q('SELECT * FROM surveys WHERE id = ?').get(req.params.id);
  if (!r) return bad(res, 404, 'missing');
  await notifyCompleted(fullSurvey(r));
  res.json({ notifications: await notificationsFor(r.id) });
});

digilocker(app, auth, { port: PORT, prod: PROD });

/* ---------- reports ---------- */
// Each report returns { cols, rows }. cols are translation keys the app turns into headings.
// A report is given the surveys, the clusters and the surveyors, already read from the database.

const REPORTS = {
  cluster: (rows, clusters) => ({
    cols: ['clusterId', 'slumNameCol', 'wardNo', 'target', 'statTotal', 'pctTarget'],
    rows: clusters.map((c) => {
      const n = rows.filter((r) => r.cluster_id === c.id).length;
      return [c.id, c.slum, c.ward, c.target || '—', n, c.target ? `${Math.round((n / c.target) * 100)}%` : '—'];
    }),
  }),
  surveyor: (rows, clusters, surveyors) => ({
    cols: ['surveyor', 'username', 'statTotal', 'lastActivity'],
    rows: surveyors.map((u) => {
      const m = rows.filter((r) => r.surveyor_id === u.id);
      return [u.name, u.username, m.length, m.length ? m.map((r) => r.updated_at).sort().pop().slice(0, 10) : '—'];
    }),
  }),
  daily: (rows) => {
    const days = {};
    rows.forEach((r) => {
      const day = r.created_at.slice(0, 10);
      (days[day] ||= [day, 0])[1] += 1;
    });
    return { cols: ['date', 'statTotal'], rows: Object.values(days).sort((a, b) => b[0].localeCompare(a[0])) };
  },
  proof: (rows, clusters) => ({
    cols: ['clusterId', 'slumNameCol', 'statTotal', 'docPre', 'after2000c'],
    rows: clusters.map((c) => {
      const m = rows.filter((r) => r.cluster_id === c.id);
      const after = m.filter((r) => r.d.docs?.after2000).length;
      return [c.id, c.slum, m.length, m.length - after, after];
    }).filter((r) => r[2]),
  }),
  // Clusters with huts still to do against their target, or with no survey in the last 7 days.
  behind: (rows, clusters) => {
    const weekAgo = new Date(Date.now() - 7 * 86400000).toISOString();
    return {
      cols: ['clusterId', 'slumNameCol', 'target', 'done', 'remaining', 'last7', 'lastActivity'],
      rows: clusters.map((c) => {
        const m = rows.filter((r) => r.cluster_id === c.id);
        const done = m.length;
        const recent = m.filter((r) => r.updated_at >= weekAgo).length;
        const last = m.length ? m.map((r) => r.updated_at).sort().pop().slice(0, 10) : '—';
        const left = c.target ? Math.max(c.target - done, 0) : null;
        return { left, recent, row: [c.id, c.slum, c.target || '—', done, left ?? '—', recent, last] };
      }).filter((x) => x.left > 0 || x.recent === 0)
        .sort((a, b) => a.recent - b.recent || (b.left || 0) - (a.left || 0))
        .map((x) => x.row),
    };
  },
  // Every pair of surveys that share an Aadhaar or mobile number, grouped by the number.
  duplicates: (rows) => {
    const out = [];
    for (const [key, pick] of [['aadhaar', aadhaarOf], ['curMobile', mobileOf]]) {
      const groups = {};
      rows.forEach((r) => { const v = pick(r.d.owner); if (v) (groups[v] ||= []).push(r); });
      Object.entries(groups).filter(([, g]) => g.length > 1).forEach(([v, g]) => g.forEach((r) => out.push(
        [[key], v, r.cluster_id, r.hut_no, ownerName(r.d) || '—', r.sname || '—'])));
    }
    return { cols: ['dupField', 'dupValue', 'clusterId', 'hutNo', 'name', 'surveyor'], rows: out };
  },
  missing: (rows) => ({
    cols: ['clusterId', 'hutNo', 'name', 'surveyor', 'missing'],
    rows: rows.map((r) => {
      const miss = [];
      if (!r.d.docs?.files?.annexB) miss.push('annexBShort');
      if (!r.d.media?.hut) miss.push('photoHut');
      if (!r.d.media?.owner) miss.push('photoOwner');
      if (!r.d.gps) miss.push('gps');
      if (!r.d.owner?.aadhaar) miss.push('aadhaar');
      return [r.cluster_id, r.hut_no, ownerName(r.d) || '—', r.sname || '—', miss];
    }).filter((r) => r[4].length),
  }),
};
const reportInputs = async (user) => [
  forVendor(user, await joined()), await clustersFor(user),
  user.role === 'vendor'
    ? await q("SELECT id, name, username FROM users WHERE role = 'surveyor' AND vendor_id = ? ORDER BY name").all(user.vendor_id || 0)
    : await q("SELECT id, name, username FROM users WHERE role = 'surveyor' ORDER BY name").all(),
];

app.get('/api/admin/report/:type', staff, async (req, res) => {
  const make = Object.hasOwn(REPORTS, req.params.type) && REPORTS[req.params.type];
  if (!make) return bad(res, 404, 'missing');
  res.json(make(...await reportInputs(req.user)));
});

app.get('/api/admin/overview', staff, async (req, res) => {
  const inputs = await reportInputs(req.user);
  const [rows] = inputs;
  const daily = REPORTS.daily(rows);
  res.json({
    totals: {
      statTotal: rows.length,
      surveyors: inputs[2].length,
      activeAlerts: (await q("SELECT COUNT(*)::int AS n FROM alerts WHERE status = 'active'").get()).n,
    },
    cluster: REPORTS.cluster(...inputs), surveyor: REPORTS.surveyor(...inputs),
    daily: { ...daily, rows: daily.rows.slice(0, 14) },
  });
});

/* ---------- users ---------- */

// The main admin manages every user. A vendor admin manages only the surveyors of their own vendor.
const isVendor = (req) => req.user.role === 'vendor';
const mine = (req, u) => !isVendor(req) || (u.role === 'surveyor' && !!req.user.vendor_id && u.vendor_id === req.user.vendor_id);

app.get('/api/admin/users', staff, async (req, res) => {
  const assigned = await q('SELECT user_id, cluster_id FROM assignments').all();
  const all = (await q('SELECT * FROM users ORDER BY role, name').all()).filter((u) => mine(req, u));
  res.json(all.map((u) => ({
    ...pub(u), active: !!u.active, clusters: assigned.filter((a) => a.user_id === u.id).map((a) => a.cluster_id),
    imei: u.imei || '', deviceLock: !!u.device_lock, deviceAt: u.device_id ? u.device_at : null, vendorId: u.vendor_id || null,
  })));
});

const vendorOf = async (v) => { // an existing vendor's id, or null
  const id = Number(v);
  return Number.isInteger(id) && id > 0 && await q('SELECT 1 FROM vendors WHERE id = ?').get(id) ? id : null;
};
const imeiOf = (v) => { const d = String(v ?? '').replace(/\D/g, ''); return d.length === 15 ? d : ''; };

async function setClusters(userId, ids) {
  await q('DELETE FROM assignments WHERE user_id = ?').run(userId);
  // A surveyor of a vendor can only be given clusters that the vendor itself has been given.
  const u = await q('SELECT vendor_id FROM users WHERE id = ?').get(userId);
  const allowed = u?.vendor_id ? (await q('SELECT cluster_id FROM vendor_clusters WHERE vendor_id = ?').all(u.vendor_id)).map((r) => r.cluster_id) : null;
  for (const id of Array.isArray(ids) ? ids : []) {
    if (allowed && !allowed.includes(String(id))) continue;
    if (await q('SELECT 1 FROM clusters WHERE id = ?').get(String(id))) {
      await q('INSERT INTO assignments VALUES (?, ?) ON CONFLICT DO NOTHING').run(userId, String(id));
    }
  }
}

app.post('/api/admin/users', staff, async (req, res) => {
  const b = { ...(req.body || {}) };
  if (isVendor(req)) { // a vendor admin can only add surveyors, always into their own vendor
    if (!req.user.vendor_id) return bad(res, 403, 'forbidden');
    b.role = 'surveyor'; b.vendorId = req.user.vendor_id;
  }
  const username = str(b.username, 30).toLowerCase();
  const name = str(b.name);
  const password = String(b.password ?? '');
  if (!/^[a-z0-9._-]{3,30}$/.test(username) || !name || !['admin', 'surveyor', 'vendor'].includes(b.role)) return bad(res, 400, 'invalid');
  if (b.role === 'vendor' && !await vendorOf(b.vendorId)) return bad(res, 400, 'novendor');
  if (password.length < 8) return bad(res, 400, 'short');
  if (await q('SELECT 1 FROM users WHERE username = ?').get(username)) return bad(res, 409, 'exists');
  const { id } = await q('INSERT INTO users (username, name, phone, role, pass, created_at) VALUES (?, ?, ?, ?, ?, ?) RETURNING id')
    .get(username, name, str(b.phone, 15), b.role, hash(password), now());
  if (b.role === 'vendor') await q('UPDATE users SET vendor_id = ? WHERE id = ?').run(await vendorOf(b.vendorId), id);
  if (b.role === 'surveyor') {
    await q('UPDATE users SET imei = ?, device_lock = ?, vendor_id = ? WHERE id = ?').run(imeiOf(b.imei), b.deviceLock ? 1 : 0, await vendorOf(b.vendorId), id);
    await setClusters(id, b.clusters);
  }
  res.json({ ok: true });
});

app.patch('/api/admin/users/:id', staff, async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) return bad(res, 404, 'missing');
  const u = await q('SELECT * FROM users WHERE id = ?').get(id);
  const b = { ...(req.body || {}) };
  if (u && !mine(req, u)) return bad(res, 404, 'missing');
  if (isVendor(req)) b.vendorId = req.user.vendor_id;
  const name = str(b.name);
  const password = String(b.password ?? '');
  if (!u) return bad(res, 404, 'missing');
  if (!name) return bad(res, 400, 'invalid');
  if (password && password.length < 8) return bad(res, 400, 'short');
  const active = id === req.user.id ? 1 : (b.active ? 1 : 0); // an admin cannot lock themself out
  await q('UPDATE users SET name = ?, phone = ?, active = ? WHERE id = ?').run(name, str(b.phone, 15), active, id);
  if (password) await q('UPDATE users SET pass = ? WHERE id = ?').run(hash(password), id);
  if (password || !active) await q('DELETE FROM sessions WHERE user_id = ? AND token != ?').run(id, sidOf(req) || '');
  if (u.role === 'vendor') {
    const vid = await vendorOf(b.vendorId);
    if (vid) await q('UPDATE users SET vendor_id = ? WHERE id = ?').run(vid, id);
  }
  if (u.role === 'surveyor') {
    await q('UPDATE users SET imei = ?, device_lock = ?, vendor_id = ? WHERE id = ?').run(imeiOf(b.imei), b.deviceLock ? 1 : 0, await vendorOf(b.vendorId), id);
    await setClusters(id, b.clusters);
    if (b.resetDevice) { // forget the registered phone and sign the surveyor out everywhere
      await q('UPDATE users SET device_id = NULL, device_at = NULL WHERE id = ?').run(id);
      await q('DELETE FROM sessions WHERE user_id = ?').run(id);
    }
  }
  res.json({ ok: true });
});

/* ---------- vendors and invoices ---------- */
// A vendor is an agency. Its surveyors are the users linked to it; the huts they survey are its work.
// Payment is by outcome: rate x huts. Each hut goes into one invoice only (invoice_items.survey_id is unique).

const money = (n) => Math.round((Number(n) || 0) * 100) / 100;
const vendorStats = `
  (SELECT COUNT(*)::int FROM users u WHERE u.vendor_id = v.id AND u.role = 'surveyor') AS surveyors,
  (SELECT COUNT(*)::int FROM surveys s JOIN users u ON u.id = s.surveyor_id WHERE u.vendor_id = v.id) AS huts,
  (SELECT COUNT(*)::int FROM invoice_items i JOIN invoices n ON n.id = i.invoice_id WHERE n.vendor_id = v.id) AS billed,
  (SELECT COALESCE(SUM(n.amount), 0) FROM invoices n WHERE n.vendor_id = v.id) AS billed_amount`;
const vendorOut = (v) => ({
  id: v.id, name: v.name, contact: v.contact || '', phone: v.phone || '', rate: v.rate || 0, active: !!v.active,
  surveyors: v.surveyors, huts: v.huts, billed: v.billed, pending: v.huts - v.billed,
  billedAmount: money(v.billed_amount), pendingAmount: money((v.huts - v.billed) * (v.rate || 0)),
});

app.get('/api/admin/vendors', admin, async (req, res) => {
  const owned = await q('SELECT vendor_id, cluster_id FROM vendor_clusters ORDER BY cluster_id').all();
  res.json((await q(`SELECT v.*, ${vendorStats} FROM vendors v ORDER BY v.name`).all())
    .map((v) => ({ ...vendorOut(v), clusters: owned.filter((o) => o.vendor_id === v.id).map((o) => o.cluster_id) })));
});

function vendorFields(b) {
  const name = str(b.name), rate = Number(b.rate);
  if (!name || !Number.isFinite(rate) || rate < 0 || rate > 1000000) return null;
  return [name, str(b.contact), str(b.phone, 15), money(rate)];
}

async function setVendorClusters(vendorId, ids) {
  await q('DELETE FROM vendor_clusters WHERE vendor_id = ?').run(vendorId);
  for (const id of Array.isArray(ids) ? ids : []) {
    // One cluster belongs to one vendor only: a cluster another vendor already has is skipped.
    if (await q('SELECT 1 FROM vendor_clusters WHERE cluster_id = ? AND vendor_id <> ?').get(String(id), vendorId)) continue;
    if (await q('SELECT 1 FROM clusters WHERE id = ?').get(String(id))) {
      await q('INSERT INTO vendor_clusters VALUES (?, ?) ON CONFLICT DO NOTHING').run(vendorId, String(id));
    }
  }
}

app.post('/api/admin/vendors', admin, async (req, res) => {
  const f = vendorFields(req.body || {});
  if (!f) return bad(res, 400, 'invalid');
  const { id } = await q('INSERT INTO vendors (name, contact, phone, rate, created_at) VALUES (?, ?, ?, ?, ?) RETURNING id').get(...f, now());
  await setVendorClusters(id, req.body.clusters);
  res.json({ id });
});

app.patch('/api/admin/vendors/:id', admin, async (req, res) => {
  const id = Number(req.params.id);
  const f = vendorFields(req.body || {});
  if (!Number.isInteger(id) || !f) return bad(res, 400, 'invalid');
  const done = await q('UPDATE vendors SET name = ?, contact = ?, phone = ?, rate = ?, active = ? WHERE id = ?').run(...f, req.body.active === false ? 0 : 1, id);
  if (!done.changes) return bad(res, 404, 'missing');
  if (Array.isArray(req.body.clusters)) await setVendorClusters(id, req.body.clusters);
  res.json({ ok: true });
});

app.get('/api/admin/vendors/:id', staff, async (req, res) => {
  const id = Number(req.params.id);
  const v = Number.isInteger(id) && (req.user.role !== 'vendor' || id === req.user.vendor_id) && await q(`SELECT v.*, ${vendorStats} FROM vendors v WHERE v.id = ?`).get(id);
  if (!v) return bad(res, 404, 'missing');
  const assigned = await q('SELECT user_id, cluster_id FROM assignments').all();
  const team = await q(`SELECT u.id, u.name, u.username, u.active,
      (SELECT COUNT(*)::int FROM surveys s WHERE s.surveyor_id = u.id) AS huts
    FROM users u WHERE u.vendor_id = ? AND u.role = 'surveyor' ORDER BY u.name`).all(id);
  const billing = req.user.role !== 'vendor'; // a vendor admin never sees rates or invoices
  res.json({
    ...vendorOut(v), ...(billing ? {} : { rate: 0, billed: 0, pending: 0, billedAmount: 0, pendingAmount: 0 }),
    clusters: (await q('SELECT cluster_id FROM vendor_clusters WHERE vendor_id = ? ORDER BY cluster_id').all(id)).map((o) => o.cluster_id),
    invoices: !billing ? [] : (await q('SELECT * FROM invoices WHERE vendor_id = ? ORDER BY id DESC').all(id))
      .map((n) => ({ id: n.id, no: n.no, createdAt: n.created_at, from: n.period_from, to: n.period_to, huts: n.huts, rate: n.rate, amount: n.amount, status: n.status, paidAt: n.paid_at })),
    team: team.map((u) => ({ id: u.id, name: u.name, username: u.username, active: !!u.active, huts: u.huts,
      clusters: assigned.filter((a) => a.user_id === u.id).map((a) => a.cluster_id) })),
  });
});

// Bills every hut of this vendor that is not in an invoice yet (up to the chosen date, if one is given).
app.post('/api/admin/vendors/:id/invoices', admin, async (req, res) => {
  const id = Number(req.params.id);
  const v = Number.isInteger(id) && await q('SELECT * FROM vendors WHERE id = ?').get(id);
  if (!v) return bad(res, 404, 'missing');
  if (!(v.rate > 0)) return bad(res, 400, 'norate');
  const upto = /^\d{4}-\d{2}-\d{2}$/.test(req.body?.upto || '') ? `${req.body.upto}T23:59:59.999Z` : '9999';
  try {
    const out = await transaction(async (t) => {
      const n = await t('INSERT INTO invoices (vendor_id, created_at, huts, rate, amount) VALUES (?, ?, 0, ?, 0) RETURNING id').get(id, now(), v.rate);
      await t(`INSERT INTO invoice_items (invoice_id, survey_id)
        SELECT ?, s.id FROM surveys s JOIN users u ON u.id = s.surveyor_id
        WHERE u.vendor_id = ? AND s.created_at <= ? AND NOT EXISTS (SELECT 1 FROM invoice_items i WHERE i.survey_id = s.id)`).run(n.id, id, upto);
      const sum = await t(`SELECT COUNT(*)::int AS huts, MIN(s.created_at) AS a, MAX(s.created_at) AS b
        FROM invoice_items i JOIN surveys s ON s.id = i.survey_id WHERE i.invoice_id = ?`).get(n.id);
      if (!sum.huts) throw Object.assign(new Error('nothing'), { nothing: true });
      await t('UPDATE invoices SET no = ?, huts = ?, amount = ?, period_from = ?, period_to = ? WHERE id = ?')
        .run(`INV-${String(n.id).padStart(4, '0')}`, sum.huts, money(sum.huts * v.rate), sum.a, sum.b, n.id);
      return n.id;
    });
    res.json({ id: out });
  } catch (e) {
    if (e.nothing) return bad(res, 409, 'nothing');
    throw e;
  }
});

app.get('/api/admin/invoices/:id', admin, async (req, res) => {
  const id = Number(req.params.id);
  const n = Number.isInteger(id) && await q('SELECT * FROM invoices WHERE id = ?').get(id);
  if (!n || (req.user.role === 'vendor' && n.vendor_id !== req.user.vendor_id)) return bad(res, 404, 'missing');
  const v = await q('SELECT * FROM vendors WHERE id = ?').get(n.vendor_id);
  const items = await q(`SELECT s.id, s.cluster_id, s.hut_no, s.created_at, u.name AS sname
    FROM invoice_items i JOIN surveys s ON s.id = i.survey_id LEFT JOIN users u ON u.id = s.surveyor_id
    WHERE i.invoice_id = ? ORDER BY s.cluster_id, s.hut_no`).all(id);
  res.json({
    id: n.id, no: n.no, createdAt: n.created_at, from: n.period_from, to: n.period_to, huts: n.huts, rate: n.rate, amount: n.amount,
    status: n.status, paidAt: n.paid_at, vendor: { id: n.vendor_id, name: v?.name || '', contact: v?.contact || '', phone: v?.phone || '' },
    items: items.map((s) => ({ id: s.id, clusterId: s.cluster_id, hutNo: s.hut_no, at: s.created_at, surveyor: s.sname || '' })),
  });
});

app.patch('/api/admin/invoices/:id', admin, async (req, res) => {
  const paid = req.body?.status === 'paid';
  if (!paid && req.body?.status !== 'pending') return bad(res, 400, 'invalid');
  const done = await q('UPDATE invoices SET status = ?, paid_at = ? WHERE id = ?').run(paid ? 'paid' : 'pending', paid ? now() : null, Number(req.params.id));
  if (!done.changes) return bad(res, 404, 'missing');
  res.json({ ok: true });
});

/* ---------- backups ---------- */

app.get('/api/admin/backups', admin, (req, res) => res.json(backupStatus()));
app.post('/api/admin/backups', admin, async (req, res) => { await backupNow(); res.json(backupStatus()); });
// Lets the admin keep a copy somewhere else. The file holds everything, so it is admin-only.
app.get('/api/admin/backups/:name', admin, (req, res) => {
  if (!BACKUP_NAME.test(req.params.name)) return bad(res, 404, 'missing');
  res.download(path.join(DB_DIR, req.params.name), req.params.name, (err) => { if (err && !res.headersSent) bad(res, 404, 'missing'); });
});

/* ---------- alerts ---------- */

app.get('/api/admin/alerts', admin, async (req, res) => res.json(await q(`SELECT a.*, u.name, u.phone FROM alerts a
  LEFT JOIN users u ON u.id = a.user_id ORDER BY a.at DESC LIMIT 200`).all()));

app.post('/api/admin/alerts/:id/resolve', admin, async (req, res) => {
  await q("UPDATE alerts SET status = 'resolved', resolved_at = ? WHERE id = ?").run(now(), req.params.id);
  res.json({ ok: true });
});

/* ---------- errors, then the app itself ---------- */

// The Android app: sent as a real APK download, so phones install it instead of saving a .zip.
app.get('/SRA-Survey.apk', (req, res) => {
  res.setHeader('Content-Type', 'application/vnd.android.package-archive');
  res.setHeader('Content-Disposition', 'attachment; filename="SRA-Survey.apk"');
  res.sendFile(path.join(ROOT, 'public', 'SRA-Survey.apk'), (e) => { if (e && !res.headersSent) res.status(404).end(); });
});

app.use('/api', (req, res) => bad(res, 404, 'not found'));
app.use((err, req, res, next) => {
  if (!req.path.startsWith('/api')) return next(err);
  if (err.type === 'entity.too.large') return bad(res, 413, 'too large');
  console.error(err);
  bad(res, err.status === 400 ? 400 : 500, 'server error');
});

if (PROD) {
  app.use(express.static(path.join(ROOT, 'dist')));
  app.use((req, res) => res.sendFile(path.join(ROOT, 'dist', 'index.html')));
} else {
  const { createServer } = await import('vite');
  const vite = await createServer({ root: ROOT, appType: 'spa', server: { middlewareMode: true, hmr: { server } } });
  app.use(vite.middlewares);
}

scheduleBackups();
server.listen(PORT, HOST, () => console.log(`SRA survey app running at http://${HOST}:${PORT}${PROD ? '' : ' (development)'}`));
