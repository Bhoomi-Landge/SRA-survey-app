import { useMemo, useState } from 'react';
import { useT } from '../i18n';
import { Screen } from '../components/Layout';
import { IcChevL, IcChevR } from '../components/icons';
import { loadSurveys } from '../storage';

// The surveyor's own monthly summary, worked out from the surveys on this device (works offline).
export default function MyReport({ nav }) {
  const { t, locale } = useT();
  const surveys = useMemo(loadSurveys, []);
  const [month, setMonth] = useState(() => {
    const d = new Date();
    return new Date(d.getFullYear(), d.getMonth(), 1);
  });
  const shift = (n) => setMonth((m) => new Date(m.getFullYear(), m.getMonth() + n, 1));

  const rows = useMemo(() => {
    const g = {};
    surveys.forEach((s) => {
      const d = new Date(s.createdAt || s.updatedAt);
      if (d.getFullYear() !== month.getFullYear() || d.getMonth() !== month.getMonth()) return;
      const r = g[s.clusterId] || (g[s.clusterId] = { id: s.clusterId, slum: s.cluster.slum, draft: 0, submitted: 0 });
      if (r[s.status] != null) r[s.status] += 1;
    });
    return Object.values(g);
  }, [surveys, month]);
  const total = (k) => rows.reduce((a, r) => a + r[k], 0);
  const done = total('submitted'), drafts = total('draft'), all = done + drafts;

  return (
    <Screen nav={nav} plain title={t('myReport')} onBack={nav.back}>
      <div className="month wide">
        <button className="icon-btn sm" aria-label="Previous month" onClick={() => shift(-1)}><IcChevL /></button>
        <span>{month.toLocaleDateString(locale, { month: 'long', year: 'numeric' })}</span>
        <button className="icon-btn sm" aria-label="Next month" onClick={() => shift(1)}><IcChevR /></button>
      </div>

      <section className="panel summary">
        <span className="cap">{t('statTotal')}</span>
        <b className="summary-total">{all}</b>
        <div className="bar thin"><i className="ok" style={{ width: `${all ? (done / all) * 100 : 0}%` }} /></div>
        <div className="summary-split">
          <span><i className="dot ok" />{t('status_submitted')}<b>{done}</b></span>
          <span><i className="dot draft" />{t('status_draft')}<b>{drafts}</b></span>
        </div>
      </section>

      <section className="panel report-list">
        {rows.map((r) => (
          <div className="report-row" key={r.id}>
            <div><b>{r.slum}</b><span>{r.id}{r.draft ? ` · ${r.draft} ${t('status_draft')}` : ''}</span></div>
            <b className="report-n">{r.draft + r.submitted}</b>
          </div>
        ))}
        {!rows.length && <p className="empty">{t('noActivity')}</p>}
      </section>
    </Screen>
  );
}
