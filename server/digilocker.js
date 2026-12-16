// DigiLocker: fetch the resident's e-Aadhaar with their consent and hand the details to the survey form.
//
// How it really works (this is DigiLocker's rule, not ours): nobody can pull an Aadhaar record from a
// number alone. The resident signs in to DigiLocker and approves with the OTP sent to their
// Aadhaar-linked mobile. Only then does DigiLocker release the e-Aadhaar to this server.
//
// To go live the department must register as a DigiLocker "Requester" (partner) and put these in .env:
//   DIGILOCKER_CLIENT_ID, DIGILOCKER_CLIENT_SECRET
//   DIGILOCKER_REDIRECT_URI  (must match the one registered; default http://localhost:<port>/api/digilocker/callback)
//   DIGILOCKER_BASE          (default https://digilocker.meripehchaan.gov.in/public/oauth2)
// Without them, a development server fills in sample details; a production server answers 'not configured'.
import { randomBytes, createHash } from 'node:crypto';

const TEN_MIN = 10 * 60 * 1000;
const pending = new Map(); // state -> { userId, last4, verifier, at, status, data }. Kept in memory only, never on disk.

const cfg = (port) => ({
  id: process.env.DIGILOCKER_CLIENT_ID,
  secret: process.env.DIGILOCKER_CLIENT_SECRET,
  redirect: process.env.DIGILOCKER_REDIRECT_URI || `http://localhost:${port}/api/digilocker/callback`,
  base: (process.env.DIGILOCKER_BASE || 'https://digilocker.meripehchaan.gov.in/public/oauth2').replace(/\/$/, ''),
});

const b64url = (buf) => buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unescapeXml = (v) => v.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
const attr = (xml, tag, name) => {
  const m = xml.match(new RegExp(`<${tag}\\b[^>]*?\\s${name}="([^"]*)"`));
  return m ? unescapeXml(m[1]).trim() : '';
};

// Picks the fields the form needs out of the e-Aadhaar XML. The photo is deliberately not kept.
export function parseEAadhaar(xml) {
  const part = (n) => attr(xml, 'Poa', n);
  const address = ['house', 'street', 'lm', 'loc', 'vtc', 'po', 'subdist', 'dist', 'state']
    .map(part).filter((v, i, all) => v && all.indexOf(v) === i).join(', ');
  return {
    last4: attr(xml, 'UidData', 'uid').replace(/\D/g, '').slice(-4),
    name: attr(xml, 'Poi', 'name'),
    gender: attr(xml, 'Poi', 'gender').toUpperCase().slice(0, 1),
    dob: attr(xml, 'Poi', 'dob'),
    careOf: part('co'),
    address,
    pin: part('pc'),
  };
}

const sample = (last4) => ({
  last4, name: 'Ramesh Shankar Patil', gender: 'M', dob: '01-01-1980', careOf: 'S/O Shankar Patil',
  address: 'Room 12, Sample Chawl, Sample Nagar, Jogeshwari East, Mumbai, Maharashtra', pin: '400060',
});

const page = (title, text) => `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${title}</title><body style="font:16px system-ui;margin:0;min-height:100vh;display:grid;place-items:center;background:#faf6ee;color:#2b1b17">
<div style="text-align:center;padding:24px"><h2 style="margin:0 0 8px">${title}</h2><p>${text}</p></div>
<script>setTimeout(function(){window.close()},1500)</script>`;

export function digilocker(app, auth, { port, prod }) {
  const sweep = () => { for (const [k, v] of pending) if (Date.now() - v.at > TEN_MIN) pending.delete(k); };

  // Step 1: the surveyor's phone asks to start. Only the last four digits are sent, to compare later.
  app.post('/api/digilocker/start', auth('surveyor'), (req, res) => {
    sweep();
    const last4 = String(req.body?.last4 ?? '').replace(/\D/g, '');
    if (last4.length !== 4) return res.status(400).json({ error: 'invalid' });
    const c = cfg(port);
    const state = randomBytes(24).toString('hex');
    if (!c.id || !c.secret) {
      // Development servers answer with sample details so the form can be tried. A production server does so only
      // while DIGILOCKER_DEMO=1 is set in .env (for trials); remove it before real surveys are taken.
      if (prod && process.env.DIGILOCKER_DEMO !== '1') return res.status(503).json({ error: 'not_configured' });
      pending.set(state, { userId: req.user.id, last4, at: Date.now(), status: 'done', mode: 'demo', data: sample(last4) });
      return res.json({ mode: 'demo', state });
    }
    const verifier = b64url(randomBytes(48));
    pending.set(state, { userId: req.user.id, last4, verifier, at: Date.now(), status: 'pending', mode: 'live' });
    const p = new URLSearchParams({
      response_type: 'code', client_id: c.id, redirect_uri: c.redirect, state,
      code_challenge: b64url(createHash('sha256').update(verifier).digest()), code_challenge_method: 'S256',
    });
    res.json({ mode: 'live', state, url: `${c.base}/1/authorize?${p}` });
  });

  // Step 2: DigiLocker sends the resident's browser back here after they approve (or refuse).
  app.get('/api/digilocker/callback', async (req, res) => {
    const entry = pending.get(String(req.query.state || ''));
    res.setHeader('Cache-Control', 'no-store');
    if (!entry || entry.status !== 'pending') return res.status(400).send(page('Link expired', 'Go back to the survey app and try again.'));
    const fail = (why) => {
      entry.status = 'error'; entry.error = why;
      res.send(page('Could not fetch Aadhaar', 'Go back to the survey app. You can try again or type the details.'));
    };
    if (!req.query.code) return fail('denied');
    try {
      const c = cfg(port);
      const tok = await fetch(`${c.base}/1/token`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          grant_type: 'authorization_code', code: String(req.query.code), client_id: c.id, client_secret: c.secret,
          redirect_uri: c.redirect, code_verifier: entry.verifier,
        }),
        signal: AbortSignal.timeout(20000),
      });
      if (!tok.ok) return fail('token');
      const { access_token: token } = await tok.json();
      const doc = await fetch(`${c.base}/3/xml/eaadhaar`, {
        headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(20000),
      });
      if (!doc.ok) return fail('document');
      const data = parseEAadhaar(await doc.text());
      if (!data.name) return fail('empty');
      entry.status = 'done'; entry.data = data;
      res.send(page('Aadhaar received', 'You can go back to the survey app now.'));
    } catch {
      fail('network');
    }
  });

  // Step 3: the survey form collects the result once, then it is forgotten.
  app.get('/api/digilocker/result/:state', auth('surveyor'), (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const entry = pending.get(req.params.state);
    if (!entry || entry.userId !== req.user.id) return res.status(404).json({ error: 'missing' });
    if (entry.status === 'pending') return res.json({ status: 'pending' });
    pending.delete(req.params.state);
    if (entry.status === 'error') return res.json({ status: 'error', error: entry.error });
    res.json({ status: 'done', mode: entry.mode, match: !entry.data.last4 || entry.data.last4 === entry.last4, data: entry.data });
  });
}
