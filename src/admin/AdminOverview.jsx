import { useState } from 'react';
import { useT } from '../i18n';
import { Screen } from '../components/Layout';
import HutMap from '../components/HutMap';
import { IcDownload } from '../components/icons';
import { api } from '../api';
import { useApi, Loading, DataTable, downloadCsv, when } from './common';

/* ---------- Dashboard ---------- */

export function AdminHome({ nav, user }) {
  const { t } = useT();
  const { data, failed } = useApi('/api/admin/overview');
  const max = data ? Math.max(1, ...data.daily.rows.map((r) => r[1])) : 1;

  return (
    <Screen nav={nav} admin="adminHome" plain title={t('a_dashboard')} subtitle={user.name}>
      {!data ? <Loading failed={failed} /> : (
        <>
          <section className="panel">
            <div className="stats six">
              {Object.entries(data.totals).filter(([k]) => k !== 'activeAlerts').map(([k, v]) => (
                <div key={k} ><b>{v}</b><span>{t(k)}</span></div>
              ))}
            </div>
          </section>
          <div className="cols">
            <section className="panel">
              <h3 className="cap">{t('r_cluster')}</h3>
              <DataTable {...data.cluster} />
            </section>
            <section className="panel">
              <h3 className="cap">{t('r_surveyor')}</h3>
              <DataTable {...data.surveyor} />
            </section>
          </div>
          <section className="panel">
            <div className="panel-head">
              <h3 className="cap">{t('r_daily')}</h3>
            </div>
            {data.daily.rows.map(([date, n]) => (
              <div className="bar-row dated" key={date}>
                <span>{date.slice(5)}</span>
                <div className="bar"><i className="ok" style={{ width: `${(n / max) * 100}%` }} /></div>
                <span>{n}</span>
              </div>
            ))}
            {!data.daily.rows.length && <p className="empty">{t('noData')}</p>}
          </section>
          <Backups nav={nav} />
        </>
      )}
    </Screen>
  );
}

// Daily copies of the database: when the last one ran, a button to run one now, and downloads.
function Backups({ nav }) {
  const { t, locale } = useT();
  const { data, reload } = useApi('/api/admin/backups');
  const [busy, setBusy] = useState(false);
  if (!data) return null;
  const run = async () => {
    setBusy(true);
    try {
      const r = await api.post('/api/admin/backups');
      nav.toast(t(r.last?.ok ? 'bkDone' : 'bkFail'));
    } catch { nav.toast(t('serverDown')); }
    await reload();
    setBusy(false);
  };
  const mb = (n) => (n < 1048576 ? `${Math.max(1, Math.round(n / 1024))} KB` : `${(n / 1048576).toFixed(1)} MB`);
  return (
    <section className="panel">
      <div className="panel-head">
        <h3 className="cap">{t('bkTitle')}</h3>
        <button className="btn ghost sm" disabled={busy} onClick={run}>{t('bkNow')}</button>
      </div>
      {data.last && !data.last.ok && <p className="notice bad">{t('bkFail')}: {data.last.error}</p>}
      <p className="muted">
        {data.list.length ? `${t('bkLast')}: ${when(data.list[0].at, locale)}` : t('bkNone')}
        {' · '}{t('bkKept', { n: data.list.length, k: data.keep })}{' · '}{t('bkFiles', { n: data.uploads })}
      </p>
      {data.list.slice(0, 5).map((b) => (
        <div className="row-between" key={b.name}>
          <span>{when(b.at, locale)} <span className="muted">· {mb(b.size)}</span></span>
          <a className="link" href={`/api/admin/backups/${b.name}`} download>{t('bkDownload')}</a>
        </div>
      ))}
      <p className="hint">{t('bkNote', { f: data.folder })}</p>
    </section>
  );
}

/* ---------- Reports ---------- */

const REPORTS = ['cluster', 'behind', 'surveyor', 'daily', 'proof', 'missing', 'duplicates'];

export function AdminReports({ nav }) {
  const { t } = useT();
  const [type, setType] = useState('cluster');
  const { data, failed } = useApi(`/api/admin/report/${type}`);

  return (
    <Screen nav={nav} admin="adminReports" plain title={t('a_reports')}>
      <div className="list-tools">
        <select value={type} aria-label={t('a_reports')} onChange={(e) => setType(e.target.value)}>
          {REPORTS.map((r) => <option key={r} value={r}>{t(`r_${r}`)}</option>)}
        </select>
        <button className="btn add" disabled={!data?.rows.length} onClick={() => downloadCsv(t, `sra-${type}`, data)}>
          <IcDownload />{t('downloadCsv')}
        </button>
      </div>
      <section className="panel">
        {data ? <DataTable {...data} /> : <Loading failed={failed} />}
      </section>
    </Screen>
  );
}

/* ---------- Map ---------- */

export function AdminMap({ nav }) {
  const { t } = useT();
  const surveys = useApi('/api/admin/surveys');
  const clusters = useApi('/api/clusters');
  const ready = surveys.data && clusters.data;

  return (
    <Screen nav={nav} admin="adminMap" flush={!!ready} title={t('mapTitle')} subtitle={t('mapSub')}>
      {ready
        ? <HutMap clusters={clusters.data} surveys={surveys.data} onOpen={(id) => nav.go('adminSurvey', { id })} />
        : <Loading failed={surveys.failed || clusters.failed} />}
    </Screen>
  );
}
