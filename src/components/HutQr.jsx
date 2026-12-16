import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { useT } from '../i18n';
import { OWNERSHIP, HUT_USE } from '../data/options';

// What a hut's QR code holds. Only the survey id: the details are fetched from the database when it is scanned.
export const QR_PREFIX = 'SRA-HUT|';
export const hutPayload = (id) => `${QR_PREFIX}${id}`;
export const parseHutPayload = (text) => (String(text || '').startsWith(QR_PREFIX) ? String(text).slice(QR_PREFIX.length).trim() : null);

const png = (id) => QRCode.toDataURL(hutPayload(id), { width: 480, margin: 2, errorCorrectionLevel: 'M' });
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

// Opens the browser's print window with one label (QR + cluster and hut number) per hut.
export async function printLabels(huts) {
  const imgs = await Promise.all(huts.map((h) => png(h.id)));
  const w = window.open('', '_blank');
  if (!w) return false;
  w.document.write(`<!doctype html><title>QR labels</title><style>
    body{font-family:Arial,sans-serif;margin:12px}
    .g{display:grid;grid-template-columns:repeat(3,1fr);gap:10px}
    .l{border:1px dashed #999;padding:8px;text-align:center;break-inside:avoid}
    .l img{width:100%;max-width:170px}
    .l b{display:block;font-size:15px}.l span{font-size:12px;color:#444}
  </style><div class="g">${huts.map((h, i) => `<div class="l"><img src="${imgs[i]}" alt=""><b>${esc(h.clusterId)} · ${esc(h.hutNo)}${h.hutFloor ? ` (${esc(h.hutFloor)})` : ''}</b><span>${esc(h.slum || '')}</span></div>`).join('')}</div>
    <script>window.onload=function(){setTimeout(function(){window.print()},300)}<\/script>`);
  w.document.close();
  return true;
}

// The generator shown on a hut's admin page: the code itself, plus download and print.
export default function HutQr({ hut }) {
  const { t } = useT();
  const [src, setSrc] = useState('');
  useEffect(() => { let on = true; png(hut.id).then((u) => on && setSrc(u)); return () => { on = false; }; }, [hut.id]);
  const name = `QR_${hut.clusterId}_${hut.hutNo}`.replace(/[^\w-]+/g, '_');
  return (
    <div className="hut-qr">
      {src && <img src={src} alt={t('qrGenTitle')} width="180" height="180" />}
      <div>
        <p className="note">{t('qrGenNote')}</p>
        <div className="inline-actions">
          <a className="btn ghost sm" href={src} download={`${name}.png`}>{t('qrDownload')}</a>
          <button className="btn ghost sm" onClick={() => printLabels([hut])}>{t('qrPrint')}</button>
        </div>
      </div>
    </div>
  );
}

// Looks a scanned hut up in the database. If the hut is not there yet (or there is no network) and the caller has
// it on this phone, that copy is shown instead. Returns { hut, local } or { error }.
export async function lookupHut(id, api, local) {
  try { return { hut: await api.get(`/api/hut/${encodeURIComponent(id)}`) }; }
  catch (e) {
    if (e.status === 403) return { error: 'qrForbidden' };
    if (local) return { hut: local, local: true };
    return { error: e.status === 404 ? 'qrNotFound' : 'serverDown' };
  }
}

// The hut as saved on this phone, in the same shape the server sends.
export const localHut = (s) => {
  const ow = s.owner || {};
  return {
    id: s.id, clusterId: s.clusterId, slum: s.cluster?.slum, hutNo: s.hut?.hutNo, hutFloor: s.hut?.hutFloor,
    name: [ow.name, ow.surname].filter(Boolean).join(' '), status: s.status, family: ow.family, len: ow.len, wid: ow.wid,
    since: ow.since, remarks: ow.remarks, gps: s.gps, special: !!ow.special, mobile: ow.mobile, addr: ow.addr, pin: ow.pin,
    gender: ow.gender, ward: s.cluster?.ward, village: s.cluster?.village, taluka: s.cluster?.taluka, district: s.cluster?.district,
    ownership: s.hut?.ownership || [], hutUse: s.hut?.hutUse,
  };
};

// The pop-up that shows a scanned hut's details.
export function HutSheet({ info, onClose, onOpen }) {
  const { t, L } = useT();
  const h = info.hut;
  const opt = (list, v) => { const o = list.find((x) => x.v === v); return o ? L(o) : v; };
  const rows = h ? [
    ['clusterNo', `${h.clusterId}${h.slum ? ` · ${h.slum}` : ''}`],
    ['wardName', h.ward], ['village', h.village], ['taluka', h.taluka], ['district', h.district],
    ['hutNo', `${h.hutNo}${h.hutFloor ? ` (${h.hutFloor})` : ''}`],
    ['hutUse', h.hutUse ? opt(HUT_USE, h.hutUse) : ''],
    ['landOwnership', (h.ownership || []).map((v) => opt(OWNERSHIP, v)).join(', ')],
    ['dwellerName', h.name], ['gender', h.gender ? t(h.gender === 'f' ? 'female' : 'male') : ''],
    ['curMobile', h.mobile], ['curAddr', [h.addr, h.pin].filter(Boolean).join(' - ')],
    ['status', t(`status_${h.status}`)],
    ['familyCount', h.family], ['hutArea', h.len && h.wid ? `${h.len} × ${h.wid} = ${(h.len * h.wid).toFixed(2)} ${t('sqm')}` : ''],
    ['special', h.special ? t('yes') : ''],
    ['since', h.since], ['surveyor', h.surveyor], ['remarks', h.remarks],
    ['gps', Number.isFinite(h.gps?.lat) && Number.isFinite(h.gps?.lng) ? `${h.gps.lat.toFixed(5)}, ${h.gps.lng.toFixed(5)}` : ''],
  ].filter(([, v]) => v !== '' && v != null) : [];
  return (
    <div className="sheet-back" role="dialog" aria-modal="true" aria-label={t('qrHutTitle')}>
      <div className="sheet">
        <h3>{t('qrHutTitle')}</h3>
        {info.wait && <p className="note">{t('qrLookup')}</p>}
        {info.local && <p className="note">{t('qrLocal')}</p>}
        {info.error && <p className="notice bad">{t(info.error)}</p>}
        {h && <dl className="kv">{rows.map(([k, v]) => <div key={k}><dt>{t(k)}</dt><dd>{v}</dd></div>)}</dl>}
        {Number.isFinite(h?.gps?.lat) && Number.isFinite(h?.gps?.lng) && (
          <p><a className="btn ghost sm" target="_blank" rel="noreferrer"
            href={`https://www.google.com/maps/dir/?api=1&destination=${h.gps.lat},${h.gps.lng}`}>{t('qrDirections')}</a></p>
        )}
        <div className="actions">
          <button className="btn ghost" onClick={onClose}>{t('qrClose')}</button>
          {onOpen && h && <button className="btn" onClick={onOpen}>{t('qrOpenHut')}</button>}
        </div>
      </div>
    </div>
  );
}
