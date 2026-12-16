import { useState } from 'react';
import { useT } from '../i18n';
import { Screen } from '../components/Layout';
import { Row } from '../components/fields';
import { IcPlus, IcDownload } from '../components/icons';
import { api } from '../api';
import { useApi, Loading, downloadCsv, when } from './common';
import ClusterPicker from './ClusterPicker';

const inr = (n) => `₹ ${Number(n || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
const BLANK = { name: '', contact: '', phone: '', rate: '', active: true, clusters: [] };

// Add or edit one vendor (an agency).
function VendorForm({ nav, init, onDone, onCancel }) {
  const { t } = useT();
  const [f, setF] = useState({ ...BLANK, ...init, rate: init?.rate ? String(init.rate) : '' });
  const [err, setErr] = useState({});
  const all = useApi('/api/clusters');
  const others = useApi('/api/admin/vendors');
  const taken = {}; // clusters that another vendor already has (one cluster belongs to one vendor)
  (others.data || []).filter((o) => o.id !== f.id).forEach((o) => o.clusters.forEach((c) => { taken[c] = o.name; }));
  const set = (k, v) => setF((p) => ({ ...p, [k]: v }));
  const save = async () => {
    const e = {};
    if (!f.name.trim()) e.name = t('errReq');
    if (f.phone && f.phone.length !== 10) e.phone = t('errMobile');
    if (!(Number(f.rate) >= 0) || f.rate === '') e.rate = t('errReq');
    setErr(e);
    if (Object.keys(e).length) return;
    try {
      const res = f.id ? await api.patch(`/api/admin/vendors/${f.id}`, f) : await api.post('/api/admin/vendors', f);
      nav.toast(t('saved'));
      onDone(res.id || f.id);
    } catch { nav.toast(t('serverDown')); }
  };
  return (
    <Screen nav={nav} wide title={f.id ? t('editVendor') : t('newVendor')}
      actions={(
        <div className="actions">
          <button className="btn ghost" onClick={onCancel}>{t('cancel')}</button>
          <button className="btn" onClick={save}>{t('save')}</button>
        </div>
      )}>
      <Row label={t('vendorName')} req error={err.name}>
        <input value={f.name} maxLength={80} onChange={(e) => set('name', e.target.value)} />
      </Row>
      <Row label={t('contactPerson')}>
        <input value={f.contact} maxLength={80} onChange={(e) => set('contact', e.target.value)} />
      </Row>
      <Row label={t('phone')} error={err.phone}>
        <input inputMode="numeric" value={f.phone} onChange={(e) => set('phone', e.target.value.replace(/\D/g, '').slice(0, 10))} />
      </Row>
      <Row label={t('ratePerHut')} req error={err.rate}>
        <input inputMode="decimal" value={f.rate} onChange={(e) => set('rate', e.target.value.replace(/[^0-9.]/g, '').slice(0, 9))} />
      </Row>
      {f.id && (
        <label className="check">
          <input type="checkbox" checked={f.active} onChange={(e) => set('active', e.target.checked)} />{t('active')}
        </label>
      )}
      <hr />
      <h3 className="sub">{t('vendorClusters')} ({f.clusters.length})</h3>
      <p className="hint">{t('vendorClustersHint')}</p>
      {Object.keys(taken).length > 0 && <p className="hint">{t('clustersTaken', { n: Object.keys(taken).length })}</p>}
      <ClusterPicker all={all.data || []} taken={taken} value={f.clusters} onChange={(v) => set('clusters', v)} />
    </Screen>
  );
}

/* ---------- Vendor list ---------- */

export function AdminVendors({ nav }) {
  const { t } = useT();
  const { data, failed, reload } = useApi('/api/admin/vendors');
  const [adding, setAdding] = useState(false);

  if (adding) {
    return <VendorForm nav={nav} onCancel={() => setAdding(false)} onDone={(id) => { setAdding(false); nav.go('adminVendor', { id }); }} />;
  }
  const sum = (k) => (data || []).reduce((a, v) => a + v[k], 0);
  return (
    <Screen nav={nav} admin="adminVendors" plain title={t('a_vendors')}>
      <div className="list-tools end">
        <button className="btn add" onClick={() => setAdding(true)}><IcPlus />{t('newVendor')}</button>
      </div>
      {!data ? <Loading failed={failed} /> : (
        <>
          <section className="panel">
            <div className="stats three">
              <div><b>{sum('huts')}</b><span>{t('vHuts')}</span></div>
              <div><b>{inr(sum('billedAmount'))}</b><span>{t('vBilled')}</span></div>
              <div><b>{inr(sum('pendingAmount'))}</b><span>{t('vPending')}</span></div>
            </div>
          </section>
          <div className="scroll-x">
            <table className="grid auto">
              <thead>
                <tr><th>{t('vendorCol')}</th><th className="num">{t('vSurveyors')}</th><th className="num">{t('clusters')}</th><th className="num">{t('huts')}</th>
                  <th className="num">{t('vBilled')}</th><th className="num">{t('vPending')}</th></tr>
              </thead>
              <tbody>
                {data.map((v) => (
                  <tr key={v.id} tabIndex={0} role="button" onClick={() => nav.go('adminVendor', { id: v.id })}
                    onKeyDown={(e) => e.key === 'Enter' && nav.go('adminVendor', { id: v.id })}>
                    <td>{v.name}{!v.active && <span className="pill alert" style={{ marginLeft: 6 }}>{t('inactive')}</span>}</td>
                    <td className="num">{v.surveyors}</td><td className="num">{v.clusters.length}</td><td className="num">{v.huts}</td>
                    <td className="num">{inr(v.billedAmount)}</td><td className="num">{inr(v.pendingAmount)}</td>
                  </tr>
                ))}
                {!data.length && <tr><td colSpan={6} className="empty">{t('noVendors')}</td></tr>}
              </tbody>
            </table>
          </div>
        </>
      )}
    </Screen>
  );
}

/* ---------- One vendor ---------- */

// A vendor admin's own page: the same view, read-only, with the side menu.
export const VendorSelf = (props) => <AdminVendor {...props} params={{ id: props.user.vendorId }} />;

export function AdminVendor({ nav, params, user }) {
  const self = user?.role === 'vendor';
  const { t, locale } = useT();
  const { data: v, failed, reload } = useApi(`/api/admin/vendors/${params.id}`);
  const [editing, setEditing] = useState(false);
  const [ask, setAsk] = useState(false); // the "create invoice" box
  const [upto, setUpto] = useState('');
  const [busy, setBusy] = useState(false);
  const back = self ? null : <div className="actions"><button className="btn ghost" onClick={nav.back}>{t('back')}</button></div>;
  if (!v) return <Screen nav={nav} wide plain admin={self ? 'adminVendors' : undefined} title={t(self ? 'a_myVendor' : 'a_vendors')} actions={back}><Loading failed={failed} /></Screen>;
  if (editing) return <VendorForm nav={nav} init={v} onCancel={() => setEditing(false)} onDone={() => { setEditing(false); reload(); }} />;

  const create = async () => {
    setBusy(true);
    try {
      const res = await api.post(`/api/admin/vendors/${v.id}/invoices`, { upto });
      nav.toast(t('invoiceMade'));
      setAsk(false);
      nav.go('adminInvoice', { id: res.id });
    } catch (e) {
      nav.toast(t(e.status === 409 ? 'invoiceNone' : e.message === 'norate' ? 'invoiceNoRate' : 'serverDown'));
    }
    setBusy(false);
  };

  return (
    <Screen nav={nav} wide plain admin={self ? 'adminVendors' : undefined} title={v.name} subtitle={self ? undefined : `${t('ratePerHut')}: ${inr(v.rate)}`} actions={back}>
      {!self && (
        <div className="inline-actions end">
          <button className="btn ghost sm" onClick={() => setEditing(true)}>{t('editVendor')}</button>
          <button className="btn sm" onClick={() => { setUpto(''); setAsk(true); }}>{t('createInvoice')}</button>
        </div>
      )}

      <section className="panel">
        <div className={`stats ${self ? 'one' : 'three'}`}>
          <div><b>{v.huts}</b><span>{t('vWorkDone')}</span></div>
          {!self && <div><b>{v.billed}</b><span>{t('vBilledHuts')}</span></div>}
          {!self && <div><b>{v.pending}</b><span>{t('vPendingHuts')} · {inr(v.pendingAmount)}</span></div>}
        </div>
      </section>

      {!self && <section className="panel">
        <h3 className="cap">{t('invoices')}</h3>
        <div className="scroll-x">
          <table className="mini">
            <thead><tr><th>{t('invoiceNo')}</th><th>{t('date')}</th><th className="num">{t('huts')}</th><th className="num">{t('amount')}</th><th>{t('status')}</th></tr></thead>
            <tbody>
              {v.invoices.map((n) => (
                <tr key={n.id} tabIndex={0} role="button" onClick={() => nav.go('adminInvoice', { id: n.id })}
                  onKeyDown={(e) => e.key === 'Enter' && nav.go('adminInvoice', { id: n.id })}>
                  <td><b>{n.no}</b></td><td>{when(n.createdAt, locale).split(',')[0]}</td>
                  <td className="num">{n.huts}</td><td className="num">{inr(n.amount)}</td>
                  <td><span className={`pill ${n.status === 'paid' ? 'approved' : ''}`}>{t(n.status === 'paid' ? 'paid' : 'unpaid')}</span></td>
                </tr>
              ))}
              {!v.invoices.length && <tr><td colSpan={5} className="empty">{t('noInvoices')}</td></tr>}
            </tbody>
          </table>
        </div>
      </section>}

      <section className="panel">
        <h3 className="cap">{t('vendorClusters')} ({v.clusters.length})</h3>
        <p className="note">{v.clusters.join(', ') || '—'}</p>
      </section>

      <section className="panel">
        <h3 className="cap">{t('vTeam')}</h3>
        <div className="scroll-x">
          <table className="mini">
            <thead><tr><th>{t('surveyor')}</th><th>{t('clusters')}</th><th className="num">{t('huts')}</th></tr></thead>
            <tbody>
              {v.team.map((u) => (
                <tr key={u.id}><td>{u.name}</td><td>{u.clusters.join(', ') || '—'}</td><td className="num">{u.huts}</td></tr>
              ))}
              {!v.team.length && <tr><td colSpan={3} className="empty">{t('noTeam')}</td></tr>}
            </tbody>
          </table>
        </div>
      </section>

      {ask && (
        <div className="sheet-back" role="dialog" aria-modal="true" aria-label={t('createInvoice')}>
          <div className="sheet">
            <h3>{t('createInvoice')}</h3>
            <p className="note">{t('invoiceAsk', { n: v.pending, a: inr(v.pendingAmount) })}</p>
            <Row label={t('invoiceUpto')}><input type="date" value={upto} onChange={(e) => setUpto(e.target.value)} /></Row>
            <div className="actions">
              <button className="btn ghost" onClick={() => setAsk(false)}>{t('cancel')}</button>
              <button className="btn" disabled={busy} onClick={create}>{t('createInvoice')}</button>
            </div>
          </div>
        </div>
      )}
    </Screen>
  );
}

/* ---------- One invoice: a sheet that can be printed or saved as PDF ---------- */

export function AdminInvoice({ nav, params, user }) {
  const self = user?.role === 'vendor';
  const { t, locale } = useT();
  const { data: n, failed, reload } = useApi(`/api/admin/invoices/${params.id}`);
  const [busy, setBusy] = useState(false);
  const back = <div className="actions"><button className="btn ghost" onClick={nav.back}>{t('back')}</button></div>;
  if (!n) return <Screen nav={nav} wide plain title={t('invoiceNo')} actions={back}><Loading failed={failed} /></Screen>;
  const paid = n.status === 'paid';
  const day = (iso) => (iso ? new Date(iso).toLocaleDateString(locale, { day: 'numeric', month: 'short', year: 'numeric' }) : '—');
  const toggle = async () => {
    setBusy(true);
    try { await api.patch(`/api/admin/invoices/${n.id}`, { status: paid ? 'pending' : 'paid' }); await reload(); } catch { nav.toast(t('serverDown')); }
    setBusy(false);
  };

  return (
    <Screen nav={nav} wide plain title={n.no} subtitle={n.vendor.name} actions={back}>
      <div className="inline-actions end no-print">
        {!self && <button className="btn ghost sm" disabled={busy} onClick={toggle}>{t(paid ? 'markUnpaid' : 'markPaid')}</button>}
        <button className="btn ghost sm" onClick={() => downloadCsv(t, `${n.no}`, {
          cols: ['clusterId', 'hutNo', 'date', 'surveyor'], rows: n.items.map((i) => [i.clusterId, i.hutNo, day(i.at), i.surveyor]),
        })}><IcDownload />{t('downloadCsv')}</button>
        <button className="btn sm" onClick={() => window.print()}>{t('printInvoice')}</button>
      </div>

      <section className="panel invoice">
        <div className="row-between">
          <div><h2 className="inv-title">{t('invoiceNo')} {n.no}</h2><span className="muted">{day(n.createdAt)}</span></div>
          <span className={`pill ${paid ? 'approved' : ''}`}>{t(paid ? 'paid' : 'unpaid')}</span>
        </div>
        <dl className="kv">
          <div><dt>{t('vendorCol')}</dt><dd>{n.vendor.name}</dd></div>
          <div><dt>{t('contactPerson')}</dt><dd>{[n.vendor.contact, n.vendor.phone].filter(Boolean).join(' · ') || '—'}</dd></div>
          <div><dt>{t('period')}</dt><dd>{day(n.from)} – {day(n.to)}</dd></div>
          <div><dt>{t('huts')} × {t('ratePerHut')}</dt><dd>{n.huts} × {inr(n.rate)}</dd></div>
        </dl>
        <div className="inv-total"><span>{t('amount')}</span><b>{inr(n.amount)}</b></div>
        <div className="scroll-x">
          <table className="mini">
            <thead><tr><th>#</th><th>{t('clusterId')}</th><th>{t('hutNo')}</th><th>{t('date')}</th><th>{t('surveyor')}</th></tr></thead>
            <tbody>
              {n.items.map((i, k) => (
                <tr key={i.id}><td>{k + 1}</td><td>{i.clusterId}</td><td>{i.hutNo}</td><td>{day(i.at)}</td><td>{i.surveyor || '—'}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </Screen>
  );
}
