import { useMemo, useState } from 'react';
import { useT, LANGS } from '../i18n';
import { Screen } from '../components/Layout';
import { IcUser, IcSurvey, IcChart, IcLogout, IcChevL, IcChevR } from '../components/icons';
import { loadSurveys, isDone } from '../storage';

const dateOf = (s) => new Date(s.createdAt || s.updatedAt);

// Side menu, opened from the avatar: profile and password, unfinished surveys, language, sign out.
function Drawer({ nav, user, drafts, onClose }) {
  const { t, lang, setLang } = useT();
  const items = [
    [IcUser, t('profilePw'), () => nav.go('profile')],
    [IcSurvey, `${t('editSurveys')}${drafts ? ` (${drafts})` : ''}`, () => nav.tab('clusters', { view: 'draft' })],
    [IcChart, t('myReport'), () => nav.go('myReport')],
  ];
  return (
    <div className="drawer-back" onClick={onClose}>
      <aside className="drawer" role="dialog" aria-modal="true" aria-label={t('menu')} onClick={(e) => e.stopPropagation()}>
        <div className="drawer-head">
          <span className="avatar">{user.name.charAt(0).toUpperCase()}</span>
          <div><b>{user.name}</b><span>{user.username}{user.vendor ? ` · ${user.vendor}` : ''}</span></div>
        </div>
        {items.map(([Icon, label, go]) => (
          <button key={label} className="drawer-item" onClick={go}><Icon />{label}</button>
        ))}
        <label className="drawer-lang">
          <span>{t('language')}</span>
          <select value={lang} onChange={(e) => setLang(e.target.value)}>
            {LANGS.map((l) => <option key={l.code} value={l.code}>{l.label}</option>)}
          </select>
        </label>
        <button className="drawer-item out" onClick={nav.logout}><IcLogout />{t('logout')}</button>
      </aside>
    </div>
  );
}

export default function Home({ nav, user }) {
  const { t, locale } = useT();
  const surveys = useMemo(loadSurveys, []);
  const [month, setMonth] = useState(() => {
    const d = new Date();
    return new Date(d.getFullYear(), d.getMonth(), 1);
  });
  const shift = (n) => setMonth((m) => new Date(m.getFullYear(), m.getMonth() + n, 1));

  const [menu, setMenu] = useState(false);
  const submitted = surveys.filter(isDone).length;
  const drafts = surveys.length - submitted;
  const stats = [['statTotal', surveys.length], ['status_draft', drafts], ['status_submitted', submitted]];

  // Group this month's surveys by day + cluster (table) and by day (bars).
  const { rows } = useMemo(() => {
    const byRow = new Map();
    surveys.forEach((s) => {
      const d = dateOf(s);
      if (d.getFullYear() !== month.getFullYear() || d.getMonth() !== month.getMonth()) return;
      const day = d.getDate();
      const rk = `${day}|${s.clusterId}`;
      const r = byRow.get(rk) || { day, id: s.clusterId, slum: s.cluster.slum, n: 0, done: 0 };
      r.n += 1; r.done += isDone(s) ? 1 : 0;
      byRow.set(rk, r);
    });
    return { rows: [...byRow.values()].sort((a, b) => a.day - b.day) };
  }, [surveys, month]);

  return (
    <Screen nav={nav} tab="home" plain
      avatar={user.name.charAt(0).toUpperCase()} title={user.name} subtitle={t('surveyorName')}
      onAvatar={() => setMenu(true)}
      overlay={menu ? <Drawer nav={nav} user={user} drafts={drafts} onClose={() => setMenu(false)} /> : null}>

      <section className="panel">
        <div className="stats three">
          {stats.map(([k, v]) => (
            <div key={k}><b>{v}</b><span>{t(k)}</span></div>
          ))}
        </div>
      </section>

      <section className="panel">
        <div className="panel-head">
          <h3 className="cap">{t('dailyProgress')}</h3>
          <div className="month">
            <button className="icon-btn sm" aria-label="Previous month" onClick={() => shift(-1)}><IcChevL /></button>
            <span>{month.toLocaleDateString(locale, { month: 'short', year: 'numeric' })}</span>
            <button className="icon-btn sm" aria-label="Next month" onClick={() => shift(1)}><IcChevR /></button>
          </div>
        </div>
        <table className="mini">
          <thead>
            <tr><th>{t('day')}</th><th>{t('cluster')}</th><th className="num">{t('huts')}</th><th className="num">{t('done')}</th></tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={`${r.day}${r.id}`}>
                <td><b>{r.day}</b></td><td>{r.slum} · {r.id}</td><td className="num">{r.n}</td><td className="num">{r.done}</td>
              </tr>
            ))}
            {!rows.length && <tr><td colSpan={4} className="empty">{t('noActivity')}</td></tr>}
          </tbody>
        </table>
      </section>

    </Screen>
  );
}
