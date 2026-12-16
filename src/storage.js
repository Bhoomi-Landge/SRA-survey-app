// The surveyor's working copy lives on the device (so the app works offline)
// and is exchanged with the server by syncNow().
import { api, uploadFile } from './api';

// Each signed-in user gets their own storage, so two surveyors can share one phone.
let uid = 'anon';
const key = (name) => `sra_${name}_${uid}`;
const read = (name, fallback = []) => {
  try {
    return JSON.parse(localStorage.getItem(key(name))) ?? fallback;
  } catch {
    return fallback;
  }
};
const write = (name, value) => localStorage.setItem(key(name), JSON.stringify(value)); // throws if storage is full

export function setStorageUser(username) {
  if (uid === username) return;
  uid = username;
  // One-time move of surveys saved before accounts existed.
  const legacy = localStorage.getItem('sra_surveys');
  if (legacy && username === 'surveyor' && !localStorage.getItem(key('surveys'))) {
    try {
      write('surveys', JSON.parse(legacy).map((s) => ({
        ...s, status: s.status === 'completed' ? 'submitted' : s.status, synced: false,
      })));
      localStorage.removeItem('sra_surveys');
    } catch { /* leave the old data where it is */ }
  }
}

/* ---------- surveys ---------- */
// status: draft (can be edited) -> submitted (final, view only). Older approved / returned records count as submitted.

export const loadSurveys = () => read('surveys').map((s) => (s.status === 'draft' ? s : { ...s, status: 'submitted' }));
export const getSurvey = (id) => loadSurveys().find((s) => s.id === id) || null;
export const isDone = (s) => s.status !== 'draft';

export function saveSurvey(survey) {
  const all = loadSurveys();
  const now = new Date().toISOString();
  // Any edit means the record must be uploaded again.
  const rec = { ...survey, createdAt: survey.createdAt || now, updatedAt: now, synced: false };
  const i = all.findIndex((s) => s.id === rec.id);
  if (i >= 0) all[i] = rec;
  else all.push(rec);
  write('surveys', all);
  if (rec.status === 'draft') queueSync(); // drafts are kept on the server too
  return rec;
}

/* ---------- clusters (assigned by the admin, cached for offline use) ---------- */

export const allClusters = () => read('clusters');

/* ---------- emergency alerts ---------- */

export const loadAlerts = () => read('alerts');
export function addAlert(alert) {
  write('alerts', [{ ...alert, id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6), sent: false }, ...loadAlerts()]);
}

/* ---------- emergency contacts (kept on the phone, so they work with no network) ---------- */

export const loadContacts = () => read('contacts');
export function saveContacts(list) {
  write('contacts', list);
  write('contactsDirty', true); // until the server has them
  queueSync(500);
}

/* ---------- sync ---------- */

export const lastSync = () => read('lastSync', null);
export const refusedCount = () => read('refused', 0); // surveys the server would not take at the last sync

// Sends submitted surveys and unsent alerts, then takes back assigned clusters.
// Returns how many surveys were uploaded. Throws when the server cannot be reached.
// One sync at a time: a call made while another is running waits for it, then runs again with the latest changes.
let running = null;
export function syncNow() {
  const p = (running || Promise.resolve()).catch(() => {}).then(runSync);
  running = p;
  p.catch(() => {}).then(() => { if (running === p) running = null; });
  return p;
}

// Saved drafts and contacts go to the server a few seconds after the last change (silently, if online).
let timer;
export function queueSync(ms = 3000) {
  clearTimeout(timer);
  timer = setTimeout(() => syncNow().catch(() => {}), ms);
}

async function runSync() {
  const push = loadSurveys().filter((s) => s.status === 'submitted' && !s.synced);
  const drafts = loadSurveys().filter((s) => s.status === 'draft' && !s.synced);
  const alerts = loadAlerts().filter((a) => !a.sent);
  const dirty = read('contactsDirty', false);
  // Surveys carry their photos, so they go up two at a time to stay under the server's size limit.
  let res;
  for (let i = 0; i === 0 || i < push.length; i += 2) {
    res = await api.post('/api/sync', { surveys: push.slice(i, i + 2), alerts: i ? [] : alerts, ...(i === 0 && dirty ? { contacts: loadContacts() } : {}) });
  }
  for (let i = 0; i < drafts.length; i += 2) res = await api.post('/api/sync', { drafts: drafts.slice(i, i + 2) });

  const pushed = new Map(push.map((s) => [s.id, s.updatedAt]));
  const draftPushed = new Map(drafts.map((s) => [s.id, s.updatedAt]));
  const server = new Map(res.surveys.map((s) => [s.id, s]));
  const serverDrafts = new Map((res.drafts || []).map((s) => [s.id, s]));
  let uploaded = 0, refused = 0;
  const merged = loadSurveys().map((s) => {
    const r = server.get(s.id);
    server.delete(s.id);
    if (!r && s.status === 'draft') {
      serverDrafts.delete(s.id);
      // Saved on the server and not touched since: the server has it.
      return draftPushed.get(s.id) === s.updatedAt ? { ...s, synced: true } : s;
    }
    if (!r) { if (pushed.has(s.id)) refused += 1; return s; } // sent, but the server did not keep it
    // Uploaded and not touched since: keep the server's copy (photos become links, which frees space on the phone).
    if (pushed.has(s.id) && pushed.get(s.id) === s.updatedAt) { uploaded += 1; return r; }
    return r; // submitted surveys are final, so the server's copy is the record
  });
  const have = new Set(merged.map((s) => s.id));
  const others = [...serverDrafts.values()].filter((d) => !have.has(d.id) && !server.has(d.id)); // drafts started on another phone
  write('surveys', [...merged, ...server.values(), ...others]); // anything left was made on another device
  write('clusters', res.clusters);
  if (Array.isArray(res.contacts)) { write('contacts', res.contacts); write('contactsDirty', false); }
  const sentIds = new Set(alerts.map((a) => a.id));
  write('alerts', loadAlerts().map((a) => (sentIds.has(a.id) ? { ...a, sent: true } : a)));
  write('refused', refused);
  write('lastSync', new Date().toISOString());
  return uploaded;
}

/* ---------- blank records ---------- */

export const newOwner = () => ({
  ownedFloors: '', informant: 'self', gender: 'm',
  surname: '', name: '', father: '',
  aadhaar: '', aAddr: '', aPin: '', aMobile: '',
  same: false, addr: '', pin: '', mobile: '',
  voterType: '14', voter: ['', '', '', ''], voter10: '',
  constName: '', constNo: '', vYear: '', vPart: '', vSerial: '',
  family: '', email: '',
  len: '', wid: '', special: false, remarks: '', since: '',
});

export const newDocs = () => ({
  pre2000: '', current: '', after2000: false, selfDecl: 'no',
  files: { annexB: null, pre: null, cur: null, other: null },
});

export const newMedia = () => ({ family: null, owner: null, hut: null, side: null, statement: null, video: null });

/* ---------- picked files ---------- */

// Photos are downscaled and kept on the device until the survey syncs.
// PDFs and videos are too large for that, so they go straight to the server (needs internet).
export function readFile(file, max = 1000) {
  if (!file.type.startsWith('image/')) return uploadFile(file);
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const k = Math.min(1, max / Math.max(img.width, img.height));
      const c = document.createElement('canvas');
      c.width = Math.round(img.width * k);
      c.height = Math.round(img.height * k);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url);
      resolve({ name: file.name, type: 'image/jpeg', data: c.toDataURL('image/jpeg', 0.7) });
    };
    img.onerror = reject;
    img.src = url;
  });
}
