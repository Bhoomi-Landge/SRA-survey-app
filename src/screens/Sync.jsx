import { useEffect, useState } from 'react';
import { useT } from '../i18n';
import { Screen } from '../components/Layout';
import { IcSync } from '../components/icons';
import { loadSurveys, lastSync, syncNow, isDone, refusedCount } from '../storage';

function useOnline() {
  const [on, setOn] = useState(navigator.onLine);
  useEffect(() => {
    const up = () => setOn(true), down = () => setOn(false);
    window.addEventListener('online', up);
    window.addEventListener('offline', down);
    return () => { window.removeEventListener('online', up); window.removeEventListener('offline', down); };
  }, []);
  return on;
}

export default function Sync({ nav }) {
  const { t, locale } = useT();
  const [surveys, setSurveys] = useState(loadSurveys);
  const [busy, setBusy] = useState(false);
  const online = useOnline();
  const pending = surveys.filter((s) => s.status === 'submitted' && !s.synced);
  const last = lastSync();

  const sync = async () => {
    if (!online) return nav.toast(t('offline'));
    setBusy(true);
    try {
      const n = await syncNow(); // also brings back newly assigned clusters
      setSurveys(loadSurveys());
      nav.toast(n ? t('syncDone', { n }) : t('syncNone'));
    } catch {
      nav.toast(t('syncFail'));
    }
    setBusy(false);
  };

  // One progress card per cluster that has at least one survey.
  const groups = Object.values(surveys.reduce((acc, s) => {
    const g = acc[s.clusterId] || (acc[s.clusterId] = { id: s.clusterId, slum: s.cluster?.slum || '', n: 0, d: 0 });
    g.n += 1;
    if (isDone(s)) g.d += 1;
    return acc;
  }, {}));

  return (
    <Screen nav={nav} tab="sync" plain bare>
      <section className="panel row-between">
        <div>
          <b className="big">{t('uploadQueue')}</b>
          <div className="muted">{t('nPending', { n: pending.length })}</div>
          <div className="muted sm">
            <i className={`dot ${online ? 'ok' : 'wait'}`} />{online ? t('online') : t('offlineShort')}
            {' · '}{t('lastSync')}: {last ? new Date(last).toLocaleString(locale, { dateStyle: 'medium', timeStyle: 'short' }) : t('never')}
          </div>
        </div>
        <button className="btn pill-btn" disabled={busy} onClick={sync}>
          <IcSync />{busy ? t('syncing') : t('syncNow')}
        </button>
      </section>

      {refusedCount() > 0 && <p className="notice bad">{t('syncRefused', { n: refusedCount() })}</p>}

      <h3 className="cap">{t('clusterProgress')}</h3>
      {groups.map((g) => (
        <button key={g.id} className="panel packet" onClick={() => nav.tab('clusters', { view: g.d === g.n ? 'submitted' : 'draft', q: g.id })}>
          <div className="row-between">
            <b>{g.slum} · {g.id}</b>
            <span className={`pill ${g.d === g.n ? 'approved' : 'draft'}`}>
              {g.d === g.n ? t('done') : t('inProgress')}
            </span>
          </div>
          <div className="muted">{t('nOfDone', { d: g.d, n: g.n })}</div>
          <div className="bar thin"><i className="ink" style={{ width: `${(g.d / g.n) * 100}%` }} /></div>
        </button>
      ))}
      {!groups.length && <p className="empty">{t('noSurveys')}</p>}
    </Screen>
  );
}
