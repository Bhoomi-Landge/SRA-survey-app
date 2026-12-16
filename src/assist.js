// Free helpers for the surveyor. No AI service is used: these are plain rules,
// the browser's own voice typing, and text reading that runs on the phone.

// Things worth a second look before a survey is submitted. Returns translation keys.
// These do not block submission; required fields are checked separately.
export function checkSurvey(s) {
  const o = s.owner, d = s.docs, m = s.media;
  const w = [];
  if (!m.family) w.push('w_noFamilyPhoto');
  if (o.since && (o.since >= '2000-01-01') !== !!d.after2000) w.push('w_sinceVsProof');
  const voter = o.voterType === '14' ? o.voter.join('') : o.voter10;
  if (voter && voter.length !== Number(o.voterType)) w.push('w_voter');
  if (parseFloat(o.len) * parseFloat(o.wid) > 100) w.push('w_bigArea');
  if (parseInt(o.family, 10) > 15) w.push('w_family');
  if (o.aadhaar && /^(\d)\1{11}$/.test(o.aadhaar)) w.push('w_aadhaarFake');
  return w;
}

// Voice typing, where the browser has it (Chrome on Android does; it needs internet).
const Speech = typeof window !== 'undefined' && (window.SpeechRecognition || window.webkitSpeechRecognition);
export const canListen = !!Speech;

export function listen(locale, onText, onEnd) {
  const r = new Speech();
  r.lang = locale;
  r.interimResults = false;
  r.onresult = (e) => onText(e.results[0][0].transcript.trim());
  r.onend = onEnd;
  r.onerror = onEnd;
  r.start();
  return r;
}

// Pulls the 12-digit Aadhaar number and a 6-digit pincode out of text read from a photo.
export function pickAadhaar(text) {
  const groups = text.match(/(?:\d{4}[ \t]?){3,}/g) || [];
  // A 16-digit run is the Virtual ID printed under the number, not the Aadhaar number.
  const aadhaar = groups.map((g) => g.replace(/\D/g, '')).find((g) => g.length === 12) || '';
  const rest = groups.reduce((t, g) => t.replace(g, ' '), text);
  const pin = (rest.match(/(?<!\d)[1-9]\d{5}(?!\d)/) || [''])[0];
  return { aadhaar, pin };
}

// Reads the photo on this device. The photo itself is not uploaded anywhere;
// the reading engine is downloaded the first time, so the first scan needs internet.
export async function scanAadhaar(file) {
  const { createWorker } = await import('tesseract.js');
  const worker = await createWorker('eng');
  try {
    const { data } = await worker.recognize(file);
    return pickAadhaar(data.text);
  } finally {
    await worker.terminate();
  }
}
