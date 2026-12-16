// Tells the head of the family, by WhatsApp and by email, that their survey is complete.
// Sent once per survey, the first time it reaches the server as submitted.
//
// Both channels need an account that only the department can open, set in .env:
//   WhatsApp (Meta WhatsApp Business Cloud API; the message must be an approved template):
//     WHATSAPP_TOKEN, WHATSAPP_PHONE_ID, WHATSAPP_TEMPLATE (default survey_completed),
//     WHATSAPP_LANG (default en), WHATSAPP_API_VERSION (default v21.0)
//     Template body with four blanks: {{1}} name, {{2}} hut number, {{3}} cluster, {{4}} date
//   Email (any SMTP mailbox):
//     SMTP_HOST, SMTP_PORT (default 587), SMTP_USER, SMTP_PASS, MAIL_FROM
// Until they are set, nothing is sent and the admin sees "Not set up" against the survey.
import { q } from './db.js';

const record = (id, channel, dest, status, detail = '') => q(
  `INSERT INTO notifications VALUES (?, ?, ?, ?, ?, ?)
   ON CONFLICT (survey_id, channel) DO UPDATE SET dest = excluded.dest, status = excluded.status, detail = excluded.detail, at = excluded.at`,
).run(id, channel, dest, status, String(detail).slice(0, 300), new Date().toISOString());

export const notificationsFor = (id) => q('SELECT channel, dest, status, detail, at FROM notifications WHERE survey_id = ?').all(id);
const alreadySent = async (id, channel) => !!await q("SELECT 1 FROM notifications WHERE survey_id = ? AND channel = ? AND status = 'sent'").get(id, channel);

async function whatsapp(to, f) {
  const { WHATSAPP_TOKEN: token, WHATSAPP_PHONE_ID: phone } = process.env;
  if (!token || !phone) return ['not_set'];
  const r = await fetch(`https://graph.facebook.com/${process.env.WHATSAPP_API_VERSION || 'v21.0'}/${phone}/messages`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      messaging_product: 'whatsapp', to: `91${to}`, type: 'template',
      template: {
        name: process.env.WHATSAPP_TEMPLATE || 'survey_completed',
        language: { code: process.env.WHATSAPP_LANG || 'en' },
        components: [{ type: 'body', parameters: [f.name, f.hutNo, f.cluster, f.date].map((text) => ({ type: 'text', text })) }],
      },
    }),
    signal: AbortSignal.timeout(20000),
  });
  if (r.ok) return ['sent'];
  const body = await r.json().catch(() => ({}));
  return ['failed', body.error?.message || `HTTP ${r.status}`];
}

async function email(to, f) {
  const { SMTP_HOST: host, SMTP_USER: user, SMTP_PASS: pass } = process.env;
  if (!host || !user || !pass) return ['not_set'];
  const mailer = await import('nodemailer');
  const createTransport = mailer.createTransport || mailer.default.createTransport;
  const port = Number(process.env.SMTP_PORT) || 587;
  await createTransport({ host, port, secure: port === 465, auth: { user, pass } }).sendMail({
    from: process.env.MAIL_FROM || user,
    to,
    subject: `SRA survey completed - Hut ${f.hutNo}, ${f.cluster}`,
    text: [
      `Dear ${f.name},`,
      '',
      `The Slum Rehabilitation Authority survey of your hut no. ${f.hutNo} in cluster ${f.cluster} was completed on ${f.date}.`,
      'It will now be checked by the office. You do not need to do anything.',
      '',
      `प्रिय ${f.name},`,
      '',
      `क्लस्टर ${f.cluster} मधील आपल्या झोपडी क्र. ${f.hutNo} चे झोपडपट्टी पुनर्वसन प्राधिकरणाचे सर्वेक्षण ${f.date} रोजी पूर्ण झाले आहे.`,
      'आता कार्यालयाकडून त्याची तपासणी केली जाईल. आपल्याला काहीही करण्याची गरज नाही.',
      '',
      `Reference / संदर्भ: ${f.ref}`,
    ].join('\n'),
  });
  return ['sent'];
}

// s is the survey as stored; never throws, and does not hold up the surveyor's sync.
export async function notifyCompleted(s) {
  const o = s.owner || {};
  const f = {
    name: [o.name, o.surname].filter(Boolean).join(' ') || 'Resident',
    hutNo: String(s.hut?.hutNo || ''), cluster: `${s.clusterId}${s.cluster?.slum ? ` (${s.cluster.slum})` : ''}`,
    date: new Date().toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Asia/Kolkata' }),
    ref: s.id,
  };
  const mobile = /^[6-9]\d{9}$/.test(o.mobile || '') ? o.mobile : '';
  const mail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(o.email || '') ? o.email : '';
  for (const [channel, dest, send] of [['whatsapp', mobile, whatsapp], ['email', mail, email]]) {
    if (await alreadySent(s.id, channel)) continue;
    if (!dest) { await record(s.id, channel, '', 'no_address'); continue; }
    try {
      const [status, detail] = await send(dest, f);
      await record(s.id, channel, dest, status, detail);
    } catch (e) {
      await record(s.id, channel, dest, 'failed', e.message).catch(() => {});
    }
  }
}
