import { useState } from 'react';
import { useT } from '../i18n';
import { Screen } from '../components/Layout';
import { api } from '../api';
import {
  OWNERSHIP, HUT_USE, OWNED_FLOORS, INFORMANT, PRE2000_DOCS, CURRENT_DOCS,
} from '../data/options';
import { useApi, Loading, when } from './common';
import HutQr, { printLabels } from '../components/HutQr';

/* ---------- Submitted surveys ---------- */

export function AdminSurveys({ nav }) {
  const { t, locale } = useT();
  const { data, failed } = useApi('/api/admin/surveys');
  const [cluster, setCluster] = useState('');
  const [q, setQ] = useState('');
  const needle = q.trim().toLowerCase();
  const clusters = data ? [...new Set(data.map((s) => s.clusterId))].sort() : [];
  const rows = (data || []).filter((s) => (!cluster || s.clusterId === cluster)
    && `${s.hutNo} ${s.name} ${s.surveyor}`.toLowerCase().includes(needle));

  return (
    <Screen nav={nav} admin="adminSurveys" plain title={t('a_review')}>
      <div className="list-tools wrap">
        <select value={cluster} aria-label={t('cluster')} onChange={(e) => setCluster(e.target.value)}>
          <option value="">{t('allClustersOpt')}</option>
          {clusters.map((c) => <option key={c} value={c}>{c}</option>)}
        </select>
        <input className="search" placeholder={t('searchSurvey')} aria-label={t('searchSurvey')}
          value={q} onChange={(e) => setQ(e.target.value)} />
        <button className="btn ghost sm" disabled={!rows.length || rows.length > 300}
          title={rows.length > 300 ? t('qrTooMany') : ''}
          onClick={() => printLabels(rows.map((s) => ({ id: s.id, clusterId: s.clusterId, hutNo: s.hutNo, hutFloor: s.hutFloor, slum: s.slum })))}>
          {t('qrLabels')}
        </button>
      </div>
      {!data ? <Loading failed={failed} /> : (
        <div className="scroll-x">
          <table className="grid auto">
            <thead>
              <tr>
                <th>{t('clusterId')}</th><th>{t('hutNo')}</th><th>{t('name')}</th>
                <th>{t('surveyor')}</th><th>{t('updated')}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((s) => (
                <tr key={s.id} tabIndex={0} role="button" onClick={() => nav.go('adminSurvey', { id: s.id })}
                  onKeyDown={(e) => e.key === 'Enter' && nav.go('adminSurvey', { id: s.id })}>
                  <td>{s.clusterId}</td><td>{s.hutNo} ({s.hutFloor})</td><td>{s.name || '—'}{s.dup && <span className="pill alert" style={{ marginLeft: 6 }}>{t('dupTag')}</span>}</td>
                  <td>{s.surveyor}</td><td>{when(s.updatedAt, locale)}</td>
                </tr>
              ))}
              {!rows.length && <tr><td colSpan={5} className="empty">{t('noData')}</td></tr>}
            </tbody>
          </table>
        </div>
      )}
    </Screen>
  );
}

/* ---------- One survey: read-only view ---------- */

function FileView({ label, f }) {
  return (
    <div className="kv-file">
      <span>{label}</span>
      {!f ? <em>—</em> : f.url ? (
        <a href={f.url} target="_blank" rel="noreferrer">
          {f.type?.startsWith('image/') ? <img className="thumb" src={f.url} alt={label} /> : f.name}
        </a>
      ) : <em>{f.name}</em>}
    </div>
  );
}

export function AdminSurveyDetail({ nav, params, user }) {
  const { t, L, locale } = useT();
  const { data: s, failed, reload } = useApi(`/api/admin/surveys/${params.id}`);
  const [busy, setBusy] = useState(false);

  const back = <div className="actions"><button className="btn ghost" onClick={nav.back}>{t('back')}</button></div>;
  if (!s) return <Screen nav={nav} wide plain title={t('a_review')} actions={back}><Loading failed={failed} /></Screen>;

  const opt = (list, v) => { const o = list.find((x) => x.v === v); return o ? L(o) : v; };
  const yn = (v) => (v === 'yes' || v === true ? t('yes') : t('no'));
  // Older records may lack newer fields, so nothing here assumes a field exists.
  const o = s.owner || {}, d = { ...s.docs, files: s.docs?.files || {} }, m = s.media || {}, c = s.cluster || {}, hut = s.hut || {};
  const voter = o.voterType === '14' ? (o.voter || []).filter(Boolean).join('/') : o.voter10;
  const area = o.len && o.wid ? `${o.len} × ${o.wid} = ${(o.len * o.wid).toFixed(2)} ${t('sqm')}` : '';

  const sections = [
    [t('cluster'), [
      ['clusterNo', s.clusterId], ['slumName', c.slum], ['wardName', c.ward], ['village', c.village],
      ['taluka', c.taluka], ['district', c.district],
      ['landOwnership', (hut.ownership || []).map((v) => opt(OWNERSHIP, v)).join(', ')],
      ['schemeSubmitted', yn(hut.scheme)], ['societyPlanned', yn(hut.society)],
      ['hutNoSurvey', hut.hutNo], ['hutUse', opt(HUT_USE, hut.hutUse)], ['hutFloor', hut.hutFloor],
    ]],
    [t('tabOwner'), [
      ['dwellerName', [o.name, o.father, o.surname].filter(Boolean).join(' ')],
      ['gender', o.gender === 'f' ? t('female') : t('male')], ['informant', opt(INFORMANT, o.informant)],
      ['ownedFloors', opt(OWNED_FLOORS, o.ownedFloors)], ['aadhaar', o.aadhaar],
      ['aadhaarAddr', o.aAddr], ['aadhaarPin', o.aPin], ['aadhaarMobile', o.aMobile],
      ['curAddr', o.addr], ['curPin', o.pin], ['curMobile', o.mobile], ['email', o.email],
      ['voterNo', voter], ['constName', o.constName], ['constNo', o.constNo],
      ['vYear', o.vYear], ['vPart', o.vPart], ['vSerial', o.vSerial],
      ['familyCount', o.family], ['dlSource', o.dl ? t(o.dl.mode === 'live' ? 'dlVerified' : 'dlDemoTag') : t('dlTyped')],
      ['hutArea', area], ['special', yn(o.special)], ['remarks', o.remarks], ['since', o.since],
      ['gps', Number.isFinite(s.gps?.lat) && Number.isFinite(s.gps?.lng) ? `${s.gps.lat.toFixed(5)}, ${s.gps.lng.toFixed(5)} (±${Math.round(s.gps.acc || 0)} m)` : ''],
    ]],
    [t('tabDoc'), [
      ['docPre', opt(PRE2000_DOCS, d.pre2000)], ['docCur', opt(CURRENT_DOCS, d.current)],
      ['after2000c', yn(d.after2000)], ['selfDeclQ', yn(d.selfDecl)],
    ]],
  ];
  const files = [
    ['annexBShort', d.files.annexB], ['docPre', d.files.pre], ['docCur', d.files.cur], ['docOther', d.files.other],
    ['photoFamily', m.family], ['photoOwner', m.owner], ['photoHut', m.hut], ['photoSide', m.side],
    ['videoStatement', m.statement], ['video', m.video],
  ];

  return (
    <Screen nav={nav} wide plain title={`${t('hutNo')} ${hut.hutNo || ''} ·${s.clusterId}`}
      subtitle={`${t('surveyor')}: ${s.surveyorName} · ${when(s.updatedAt, locale)}`}
      actions={back}>

      {s.duplicates?.length > 0 && (
        <section className="panel">
          <h3 className="cap">{t('dupTitle')}</h3>
          <p className="notice bad">{t('dupIntro')}</p>
          <div className="scroll-x">
            <table className="grid auto">
              <thead><tr><th>{t('dupField')}</th><th>{t('clusterId')}</th><th>{t('hutNo')}</th><th>{t('name')}</th><th>{t('surveyor')}</th></tr></thead>
              <tbody>
                {s.duplicates.map((x) => (
                  <tr key={x.id} tabIndex={0} role="button" onClick={() => nav.go('adminSurvey', { id: x.id })}
                    onKeyDown={(e) => e.key === 'Enter' && nav.go('adminSurvey', { id: x.id })}>
                    <td>{x.fields.map((f) => t(f === 'aadhaar' ? 'aadhaar' : 'curMobile')).join(', ')}</td>
                    <td>{x.clusterId}</td><td>{x.hutNo}</td><td>{x.name || '—'}</td><td>{x.surveyor || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {sections.map(([title, rows]) => (
        <section className="panel" key={title}>
          <h3 className="cap">{title}</h3>
          <dl className="kv">
            {rows.map(([k, v]) => (
              <div key={k}><dt>{t(k)}</dt><dd>{v || '—'}</dd></div>
            ))}
          </dl>
        </section>
      ))}

      <section className="panel">
        <h3 className="cap">{t('qrGenTitle')}</h3>
        <HutQr hut={{ id: s.id, clusterId: s.clusterId, hutNo: hut.hutNo, hutFloor: hut.hutFloor, slum: c.slum }} />
      </section>

      <section className="panel">
        <h3 className="cap">{t('tabMedia')}</h3>
        <div className="kv-files">
          {files.map(([k, f]) => <FileView key={k} label={t(k)} f={f} />)}
        </div>
      </section>

      {user?.role !== 'vendor' && <section className="panel">
        <h3 className="cap">{t('notifyTitle')}</h3>
        <dl className="kv">
          {['whatsapp', 'email'].map((ch) => {
            const n = (s.notifications || []).find((x) => x.channel === ch);
            return (
              <div key={ch}>
                <dt>{t(`ch_${ch}`)}</dt>
                <dd>{n ? `${t(`n_${n.status}`)}${n.dest ? ` · ${n.dest}` : ''}${n.status === 'failed' && n.detail ? ` · ${n.detail}` : ''}` : '—'}</dd>
              </div>
            );
          })}
        </dl>
        {['whatsapp', 'email'].some((ch) => (s.notifications || []).find((x) => x.channel === ch)?.status !== 'sent') && (
          <div className="inline-actions end">
            <button className="btn ghost sm" disabled={busy} onClick={async () => {
              setBusy(true);
              try { await api.post(`/api/admin/surveys/${s.id}/notify`, {}); reload(); } catch { nav.toast(t('serverDown')); }
              setBusy(false);
            }}>{t('notifyAgain')}</button>
          </div>
        )}
      </section>}

    </Screen>
  );
}
