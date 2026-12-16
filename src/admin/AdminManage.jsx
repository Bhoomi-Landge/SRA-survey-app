import { useState } from 'react';
import { useT } from '../i18n';
import { Screen } from '../components/Layout';
import { Row, Radio } from '../components/fields';
import { IcPlus } from '../components/icons';
import { OWNERSHIP } from '../data/options';
import { api } from '../api';
import { useApi, Loading } from './common';
import MapPicker from '../components/MapPicker';
import ClusterPicker from './ClusterPicker';

const toggle = (list, v, on) => (on ? [...list, v] : list.filter((x) => x !== v));

/* ---------- Users ---------- */

const BLANK_USER = {
  username: '', name: '', phone: '', role: 'surveyor', password: '', active: true, clusters: [],
  imei: '', deviceLock: true, deviceAt: null, resetDevice: false, vendorId: '',
};

// IMEI numbers end in a check digit (Luhn), which catches most typing mistakes.
const imeiOk = (v) => /^\d{15}$/.test(v) && [...v].reverse()
  .reduce((sum, ch, i) => { const d = Number(ch) * (i % 2 ? 2 : 1); return sum + (d > 9 ? d - 9 : d); }, 0) % 10 === 0;

export function AdminUsers({ nav, user }) {
  const { t } = useT();
  const users = useApi('/api/admin/users');
  const clusters = useApi('/api/clusters');
  const vendors = useApi(user.role === 'vendor' ? null : '/api/admin/vendors');
  const [f, setF] = useState(null); // the user being created/edited, or null
  const [err, setErr] = useState({});
  const set = (k, v) => setF((p) => ({ ...p, [k]: v }));
  const isVendor = user.role === 'vendor'; // a vendor admin manages only their own surveyors
  const BLANK = isVendor ? { ...BLANK_USER, role: 'surveyor', vendorId: user.vendorId } : BLANK_USER;

  const save = async () => {
    const e = {};
    if (!f.id && !/^[a-z0-9._-]{3,30}$/.test(f.username)) e.username = t('errReq');
    if (!f.name.trim()) e.name = t('errReq');
    if (f.phone && f.phone.length !== 10) e.phone = t('errMobile');
    if ((!f.id || f.password) && f.password.length < 8) e.password = t('pwShort');
    if (f.role === 'surveyor' && f.imei && !imeiOk(f.imei)) e.imei = t('errImei');
    if (f.role === 'vendor' && !f.vendorId) e.vendor = t('vendorNeed');
    setErr(e);
    if (Object.keys(e).length) return;
    try {
      if (f.id) await api.patch(`/api/admin/users/${f.id}`, f);
      else await api.post('/api/admin/users', f);
      nav.toast(t('userSaved'));
      setF(null);
      users.reload();
    } catch (ex) {
      if (ex.status === 409) setErr({ username: t('userExists') });
      else nav.toast(t('serverDown'));
    }
  };

  if (f) {
    return (
      <Screen nav={nav} wide title={isVendor ? (f.id ? t('editSurveyor') : t('newSurveyor')) : f.id ? t('editUser') : t('newUser')} subtitle={f.id ? f.username : undefined}
        actions={(
          <div className="actions">
            <button className="btn ghost" onClick={() => setF(null)}>{t('cancel')}</button>
            <button className="btn" onClick={save}>{t('save')}</button>
          </div>
        )}>
        {!f.id && (
          <>
            <Row label={t('username')} req error={err.username}>
              <input value={f.username} maxLength={30} autoCapitalize="none" autoComplete="off"
                onChange={(e) => set('username', e.target.value.toLowerCase().replace(/[^a-z0-9._-]/g, ''))} />
            </Row>
            {!isVendor && <Row label={t('role')}>
              <Radio name="role" value={f.role} onChange={(v) => set('role', v)}
                options={[['surveyor', t('role_surveyor')], ['vendor', t('role_vendor')], ['admin', t('role_admin')]]} />
            </Row>}
          </>
        )}
        <Row label={t('fullName')} req error={err.name}>
          <input value={f.name} maxLength={80} onChange={(e) => set('name', e.target.value)} />
        </Row>
        <Row label={t('phone')} error={err.phone}>
          <input inputMode="numeric" value={f.phone} onChange={(e) => set('phone', e.target.value.replace(/\D/g, '').slice(0, 10))} />
        </Row>
        <Row label={f.id ? t('pwOptional') : t('password')} req={!f.id} error={err.password}>
          <input type="password" autoComplete="new-password" value={f.password} onChange={(e) => set('password', e.target.value)} />
        </Row>
        {f.id && f.id !== user.id && (
          <label className="check">
            <input type="checkbox" checked={f.active} onChange={(e) => set('active', e.target.checked)} />{t('active')}
          </label>
        )}
        {!isVendor && (f.role === 'surveyor' || f.role === 'vendor') && (
          <Row label={t('vendorCol')} req={f.role === 'vendor'} error={err.vendor}>
            <select value={f.vendorId || ''} onChange={(e) => set('vendorId', e.target.value)}>
              <option value="">{t('noVendor')}</option>
              {(vendors.data || []).map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}
            </select>
          </Row>
        )}
        {f.role === 'vendor' && <p className="hint">{t('vendorAdminHint')}</p>}
        {f.role === 'surveyor' && (
          <>
            <hr />
            <h3 className="sub">{t('phoneHeading')}</h3>
            <Row label={t('imei')} error={err.imei}>
              <input inputMode="numeric" placeholder="*#06#" value={f.imei}
                onChange={(e) => set('imei', e.target.value.replace(/\D/g, '').slice(0, 15))} />
            </Row>
            <p className="hint">{t('imeiHint')}</p>
            <label className="check">
              <input type="checkbox" checked={f.deviceLock} onChange={(e) => set('deviceLock', e.target.checked)} />{t('deviceLock')}
            </label>
            {f.id && (
              <div className="dl">
                <span className={`pill ${f.deviceAt && !f.resetDevice ? 'approved' : ''}`}>
                  {f.resetDevice ? t('deviceWillReset') : f.deviceAt ? `${t('deviceOn')} ${new Date(f.deviceAt).toLocaleDateString()}` : t('deviceNone')}
                </span>
                {f.deviceAt && !f.resetDevice && (
                  <button type="button" className="link" onClick={() => set('resetDevice', true)}>{t('deviceReset')}</button>
                )}
              </div>
            )}
            <hr />
            <h3 className="sub">{t('assignClusters')} ({f.clusters.length})</h3>
            <ClusterPicker all={(() => { // a vendor's surveyor can only be given the vendor's own clusters
              const own = (vendors.data || []).find((v) => String(v.id) === String(f.vendorId))?.clusters || [];
              return (clusters.data || []).filter((c) => !own.length || own.includes(c.id));
            })()} value={f.clusters} onChange={(v) => set('clusters', v)} />
          </>
        )}
      </Screen>
    );
  }

  return (
    <Screen nav={nav} admin="adminUsers" plain title={isVendor ? t('a_mySurveyors') : t('a_users')}>
      <div className="list-tools end">
        <button className="btn add" onClick={() => { setErr({}); setF(BLANK); }}><IcPlus />{isVendor ? t('newSurveyor') : t('newUser')}</button>
      </div>
      {!users.data ? <Loading failed={users.failed} /> : (
        <div className="scroll-x">
          <table className="grid auto">
            <thead>
              <tr><th>{t('fullName')}</th><th>{t('username')}</th><th>{t('role')}</th><th>{t('vendorCol')}</th><th>{t('clusters')}</th><th>{t('imei')}</th><th>{t('phoneCol')}</th><th>{t('status')}</th></tr>
            </thead>
            <tbody>
              {users.data.map((u) => (
                <tr key={u.id} tabIndex={0} role="button"
                  onClick={() => { setErr({}); setF({ ...u, password: '', resetDevice: false }); }}
                  onKeyDown={(e) => { if (e.key === 'Enter') { setErr({}); setF({ ...u, password: '', resetDevice: false }); } }}>
                  <td>{u.name}</td><td>{u.username}</td><td>{t(`role_${u.role}`)}</td>
                  <td>{(vendors.data || []).find((v) => v.id === u.vendorId)?.name || '—'}</td>
                  <td>{u.role === 'surveyor' ? (u.clusters.length ? `${u.clusters.length} · ${u.clusters.slice(0, 6).join(', ')}${u.clusters.length > 6 ? '…' : ''}` : '0') : '—'}</td>
                  <td>{u.imei || '—'}</td>
                  <td>{u.role !== 'surveyor' || !u.deviceLock ? '—' : u.deviceAt ? t('deviceBound') : t('deviceNone')}</td>
                  <td><span className={`pill ${u.active ? 'approved' : 'returned'}`}>{u.active ? t('active') : t('inactive')}</span></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Screen>
  );
}

/* ---------- Clusters ---------- */

const BLANK_CLUSTER = {
  id: '', slum: '', corp: '', ward: '', district: '', taluka: '', village: '',
  scheme: 'no', society: 'no', ownership: [], lat: '', lng: '', target: '',
};
const TEXT_FIELDS = [
  ['slum', 'slumName'], ['corp', 'corpName'], ['ward', 'wardName'],
  ['district', 'district'], ['taluka', 'taluka'], ['village', 'village'],
];

export function AdminClusters({ nav }) {
  const { t, L } = useT();
  const clusters = useApi('/api/clusters');
  const [f, setF] = useState(null);
  const [isNew, setIsNew] = useState(false);
  const [err, setErr] = useState({});
  const [q, setQ] = useState('');
  const [ask, setAsk] = useState(false); // the "load from map data" box
  const [wipe, setWipe] = useState(true);
  const [busy, setBusy] = useState(false);
  const set = (k, v) => setF((p) => ({ ...p, [k]: v }));
  const yn = [['yes', t('yes')], ['no', t('no')]];
  const importNow = async () => {
    setBusy(true);
    try {
      const r = await api.post('/api/admin/import-clusters', { wipeDemo: wipe });
      nav.toast(t('importDone', { a: r.added, s: r.demoSurveys, c: r.demoClusters }));
      setAsk(false);
      clusters.reload();
    } catch (e) { nav.toast(t(e.status === 404 ? 'importNone' : 'serverDown')); }
    setBusy(false);
  };
  const open = (c, fresh) => {
    setErr({});
    setIsNew(fresh);
    setF({ ...BLANK_CLUSTER, ...c, lat: c.lat ?? '', lng: c.lng ?? '', target: c.target || '' });
  };

  const save = async () => {
    const e = {};
    TEXT_FIELDS.forEach(([k]) => { if (!String(f[k]).trim()) e[k] = t('errReq'); });
    if (!f.id) e.id = t('errReq');
    if (!f.ownership.length) e.ownership = t('errReq');
    if ((f.lat === '') !== (f.lng === '') || Math.abs(f.lat) > 90 || Math.abs(f.lng) > 180) e.pos = t('errNum');
    setErr(e);
    if (Object.keys(e).length) return nav.toast(t('errFix'));
    try {
      if (isNew) await api.post('/api/admin/clusters', f);
      else await api.patch(`/api/admin/clusters/${encodeURIComponent(f.id)}`, f);
      nav.toast(t('clusterSaved'));
      setF(null);
      clusters.reload();
    } catch (ex) {
      if (ex.status === 409) setErr({ id: t('clusterExists') });
      else nav.toast(t('serverDown'));
    }
  };

  if (f) {
    const decimal = (v) => v.replace(/[^0-9.-]/g, '').slice(0, 11);
    return (
      <Screen nav={nav} wide title={isNew ? t('newCluster') : t('editCluster')} subtitle={isNew ? undefined : f.id}
        actions={(
          <div className="actions">
            <button className="btn ghost" onClick={() => setF(null)}>{t('cancel')}</button>
            <button className="btn" onClick={save}>{t('save')}</button>
          </div>
        )}>
        {isNew && (
          <Row label={t('clusterNo')} req error={err.id}>
            <input value={f.id} maxLength={12} placeholder="KE_174" autoCapitalize="characters"
              onChange={(e) => set('id', e.target.value.toUpperCase().replace(/[^A-Z0-9_-]/g, ''))} />
          </Row>
        )}
        {TEXT_FIELDS.map(([k, label]) => (
          <Row key={k} label={t(label)} req error={err[k]}>
            <input value={f[k]} maxLength={80} onChange={(e) => set(k, e.target.value)} />
          </Row>
        ))}
        <Row label={t('schemeSubmitted')}>
          <Radio name="scheme" value={f.scheme} onChange={(v) => set('scheme', v)} options={yn} />
        </Row>
        <Row label={t('societyPlanned')}>
          <Radio name="society" value={f.society} onChange={(v) => set('society', v)} options={yn} />
        </Row>
        <hr />
        <h3 className="sub">{t('landOwnership')}<span className="req">*</span></h3>
        <div className="checks">
          {OWNERSHIP.map((o) => (
            <label key={o.v}>
              <input type="checkbox" checked={f.ownership.includes(o.v)}
                onChange={(e) => set('ownership', toggle(f.ownership, o.v, e.target.checked))} />
              {L(o)}
            </label>
          ))}
        </div>
        {err.ownership && <div className="err">{err.ownership}</div>}
        <hr />
        <Row label={`${t('lat')} / ${t('lng')}`} error={err.pos}>
          <div className="split">
            <input inputMode="decimal" placeholder="19.1368" aria-label={t('lat')} value={f.lat}
              onChange={(e) => set('lat', decimal(e.target.value))} />
            <input inputMode="decimal" placeholder="72.8585" aria-label={t('lng')} value={f.lng}
              onChange={(e) => set('lng', decimal(e.target.value))} />
          </div>
        </Row>
        <p className="hint">{t('pickHint')}</p>
        <MapPicker lat={f.lat} lng={f.lng} others={(clusters.data || []).filter((c) => c.id !== f.id)}
          onPick={(lat, lng) => setF((p) => ({ ...p, lat: String(lat), lng: String(lng) }))} />        <Row label={t('target')}>
          <input inputMode="numeric" value={f.target} onChange={(e) => set('target', e.target.value.replace(/\D/g, '').slice(0, 5))} />
        </Row>
      </Screen>
    );
  }

  return (
    <Screen nav={nav} admin="adminClusters" plain title={t('clusters')}>
      <div className="list-tools wrap">
        <input className="search" placeholder={t('searchCluster')} aria-label={t('searchCluster')} value={q} onChange={(e) => setQ(e.target.value)} />
        <button className="btn ghost sm" onClick={() => setAsk(true)}>{t('importClusters')}</button>
        <button className="btn add" onClick={() => open({}, true)}><IcPlus />{t('newCluster')}</button>
      </div>
      {ask && (
        <div className="sheet-back" role="dialog" aria-modal="true" aria-label={t('importClusters')}>
          <div className="sheet">
            <h3>{t('importClusters')}</h3>
            <p className="note">{t('importAsk')}</p>
            <label className="check"><input type="checkbox" checked={wipe} onChange={(e) => setWipe(e.target.checked)} />{t('importWipe')}</label>
            <div className="actions">
              <button className="btn ghost" onClick={() => setAsk(false)}>{t('cancel')}</button>
              <button className="btn" disabled={busy} onClick={importNow}>{t('importGo')}</button>
            </div>
          </div>
        </div>
      )}
      {!clusters.data ? <Loading failed={clusters.failed} /> : (
        <div className="scroll-x">
          <table className="grid auto">
            <thead>
              <tr><th>{t('clusterId')}</th><th>{t('slumNameCol')}</th><th>{t('villageNameCol')}</th><th>{t('taluka')}</th><th>{t('wardNo')}</th><th>{t('target')}</th></tr>
            </thead>
            <tbody>
              {clusters.data.filter((c) => !q.trim() || `${c.id} ${c.slum} ${c.village} ${c.taluka} ${c.ward}`.toLowerCase().includes(q.trim().toLowerCase())).slice(0, 400).map((c) => (
                <tr key={c.id} tabIndex={0} role="button" onClick={() => open(c, false)}
                  onKeyDown={(e) => e.key === 'Enter' && open(c, false)}>
                  <td>{c.id}</td><td>{c.slum}</td><td>{c.village}</td><td>{c.taluka}</td><td>{c.ward}</td><td>{c.target || '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Screen>
  );
}
