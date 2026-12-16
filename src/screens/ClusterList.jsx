import { useState } from 'react';
import { useT } from '../i18n';
import { Screen } from '../components/Layout';
import { allClusters, loadSurveys, isDone } from '../storage';
import { api } from '../api';
import { IcCamera } from '../components/icons';
import ScanQr from '../components/ScanQr';
import { hutPayload, parseHutPayload, lookupHut, localHut, HutSheet } from '../components/HutQr';

// The Survey tab. New: the clusters the admin assigned. Incomplete: surveys that can still be edited and
// have photos or documents added. Submitted: final, view only.
export default function ClusterList({ nav, params }) {
  const { t } = useT();
  const [view, setView] = useState(params.view || 'new');
  const [q, setQ] = useState(params.q || '');
  const [clusters] = useState(allClusters);
  const [surveys] = useState(loadSurveys);
  const [scan, setScan] = useState(false);
  const [info, setInfo] = useState(null);
  const needle = q.trim().toLowerCase();
  const of = (v) => surveys.filter((s) => (v === 'submitted') === isDone(s));
  const rows = view === 'new'
    ? clusters.filter((c) => c.id.toLowerCase().includes(needle))
    : of(view)
      .filter((s) => `${s.hut.hutNo} ${s.owner.surname} ${s.owner.name} ${s.clusterId}`.toLowerCase().includes(needle))
      .sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''));
  const open = (s) => nav.go('survey', { id: s.id, tab: 0 });
  const target = view === 'new' ? null : rows[0]; // with no printed QR yet, the scanner reads the first hut's code
  const onQr = async (txt) => {
    setScan(false);
    const id = parseHutPayload(txt);
    const mine = surveys.find((x) => x.id === id);
    if (!id) return setInfo({ error: 'qrNotFound' });
    setInfo({ wait: true });
    setInfo({ ...(await lookupHut(id, api, mine ? localHut(mine) : null)), open: mine });
  };
  const row = (key, go, cells) => (
    <tr key={key} tabIndex={0} role="button" onClick={go} onKeyDown={(e) => e.key === 'Enter' && go()}>
      {cells.map((c, i) => <td key={i}>{c}</td>)}
    </tr>
  );
  const views = [['new', t('viewNew')], ['draft', t('status_draft')], ['submitted', t('status_submitted')]];

  return (
    <Screen nav={nav} tab="clusters" plain bare>
      <div className="segments" role="tablist">
        {views.map(([v, label]) => (
          <button key={v} role="tab" aria-selected={view === v} className={view === v ? 'on' : ''}
            onClick={() => { setView(v); setQ(''); }}>{label}{v === 'draft' && of(v).length ? ` (${of(v).length})` : ''}</button>
        ))}
      </div>
      <input className="search" value={q} onChange={(e) => setQ(e.target.value)}
        placeholder={t(view === 'new' ? 'searchCluster' : 'searchSurvey')} aria-label={t(view === 'new' ? 'searchCluster' : 'searchSurvey')} />
      {target && <button className="btn ghost" onClick={() => setScan(true)}><IcCamera /> {t('scanQr')}</button>}
      {scan && <ScanQr auto={hutPayload(target.id)} onClose={() => setScan(false)} onResult={onQr} />}
      {info && <HutSheet info={info} onClose={() => setInfo(null)} onOpen={info.open ? () => open(info.open) : null} />}
      <table className="grid">
        <thead>
          {view === 'new'
            ? <tr><th>{t('clusterId')}</th><th>{t('slumNameCol')}</th><th>{t('wardNo')}</th><th>{t('hutsDone')}</th></tr>
            : <tr><th>{t('clusterId')}</th><th>{t('hutNo')}</th><th>{t('name')}</th></tr>}
        </thead>
        <tbody>
          {rows.map((r) => (view === 'new'
            ? row(r.id, () => nav.go('cluster', { cluster: r }), [r.id, r.slum, r.ward, `${surveys.filter((x) => x.clusterId === r.id).length}/${r.target || '?'}`])
            : row(r.id, () => open(r), [r.clusterId, `${r.hut.hutNo} (${r.hut.hutFloor})`,
              [r.owner.name, r.owner.surname].filter(Boolean).join(' ') || '—'])))}
          {!rows.length && (
            <tr><td colSpan={view === 'new' ? 4 : 3} className="empty">
              {view !== 'new' ? t('noSurveys') : clusters.length ? t('noResults') : t('noClusters')}
            </td></tr>
          )}
        </tbody>
      </table>
    </Screen>
  );
}
