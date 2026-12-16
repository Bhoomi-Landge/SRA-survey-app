import { useEffect, useRef, useState } from 'react';
import { useT } from '../i18n';
import { Screen } from '../components/Layout';
import { IcBot, IcSend } from '../components/icons';
import { loadSurveys, lastSync, allClusters, isDone } from '../storage';

// A rule-based helper: it answers from the data saved on this device. It is not an AI model.
const SUGGESTIONS = [
  ['sync', 'q_sync'], ['pending', 'q_pending'], ['today', 'q_today'], ['clusters', 'clusters'],
  ['lookup', 'q_lookup'], ['profile', 'q_profile'], ['alert', 'q_alert'],
  ['docs', 'q_docs'], ['offline', 'q_offline'], ['voice', 'q_voice'],
];

const KEYWORDS = [
  [/sync|upload/, 'sync'], [/pending|draft/, 'pending'], [/today/, 'today'],
  [/document|proof|annex/, 'docs'], [/offline|network|internet/, 'offline'],
  [/voice|speak|mic|scan|aadhaar/, 'voice'], [/cluster/, 'clusters'], [/profile/, 'profile'], [/alert|emergency/, 'alert'],
];

const ownerName = (s) => [s.owner.name, s.owner.surname].filter(Boolean).join(' ') || '—';

export default function Assistant({ nav, user }) {
  const { t, locale } = useT();
  const [msgs, setMsgs] = useState(() => [{ from: 'bot', text: t('a_hello') }]);
  const [text, setText] = useState('');
  const end = useRef();
  useEffect(() => { end.current?.scrollIntoView({ block: 'end' }); }, [msgs]);

  const answer = (kind, q) => {
    const all = loadSurveys();
    const done = all.filter(isDone);
    const hutCols = [t('clusterId'), t('hutNo'), t('name'), t('status')];
    const hutRow = (s) => [s.clusterId, `${s.hut.hutNo} (${s.hut.hutFloor})`, ownerName(s), t(`status_${s.status}`)];

    switch (kind) {
      case 'sync': {
        const last = lastSync();
        return { text: t('a_sync', {
          n: done.filter((s) => !s.synced).length,
          t: last ? new Date(last).toLocaleString(locale, { dateStyle: 'medium', timeStyle: 'short' }) : t('never'),
        }) };
      }
      case 'pending': {
        const drafts = all.filter((s) => !isDone(s));
        return drafts.length
          ? { title: t('q_pending'), cols: hutCols, rows: drafts.map(hutRow) }
          : { text: t('a_noPending') };
      }
      case 'today': {
        const today = new Date().toDateString();
        const g = {};
        all.filter((s) => new Date(s.createdAt || s.updatedAt).toDateString() === today).forEach((s) => {
          const r = g[s.clusterId] || (g[s.clusterId] = [s.clusterId, s.cluster.slum, 0, 0]);
          r[2] += 1;
          if (isDone(s)) r[3] += 1;
        });
        const rows = Object.values(g);
        return rows.length
          ? { title: `${t('q_today')} · ${new Date().toLocaleDateString(locale, { day: 'numeric', month: 'short' })}`,
            cols: [t('clusterId'), t('slumNameCol'), t('huts'), t('done')], rows }
          : { text: t('a_noToday') };
      }
      case 'clusters':
        return { title: t('clusters'), cols: [t('clusterId'), t('slumNameCol'), t('wardNo'), t('huts')],
          rows: allClusters().map((c) => [c.id, c.slum, c.ward, all.filter((s) => s.clusterId === c.id).length]) };
      case 'lookup':
        return { text: t('a_lookup') };
      case 'profile':
        return { text: t('a_profile', { name: user.name, user: user.username, n: all.length, d: done.length }) };
      case 'alert':
      case 'docs':
      case 'offline':
      case 'voice':
        return { text: t(`a_${kind}`) };
      default: {
        const needle = q.toLowerCase();
        const hits = all.filter((s) => `${s.hut.hutNo} ${s.owner.name} ${s.owner.surname} ${s.clusterId}`.toLowerCase().includes(needle));
        return hits.length ? { title: q, cols: hutCols, rows: hits.map(hutRow) } : { text: t('a_notFound') };
      }
    }
  };

  const ask = (kind, label) =>
    setMsgs((m) => [...m, { from: 'me', text: label }, { from: 'bot', ...answer(kind, label) }]);

  const submit = (e) => {
    e.preventDefault();
    const q = text.trim();
    if (!q) return;
    setText('');
    const hit = KEYWORDS.find(([re]) => re.test(q.toLowerCase()));
    ask(hit ? hit[1] : 'search', q);
  };

  const composer = (
    <div className="composer">
      <div className="cap">{t('suggestions')}</div>
      <div className="chips two">
        {SUGGESTIONS.map(([kind, key]) => (
          <button key={kind} className="chip" onClick={() => ask(kind, t(key))}>{t(key)}</button>
        ))}
      </div>
      <form onSubmit={submit}>
        <input value={text} placeholder={t('askPh')} aria-label={t('askPh')} maxLength={80}
          onChange={(e) => setText(e.target.value)} />
        <button className="icon-btn dark" aria-label={t('send')} disabled={!text.trim()}><IcSend /></button>
      </form>
    </div>
  );

  return (
    <Screen nav={nav} tab="assistant" plain bare actions={composer}>
      <div className="chat">
        {msgs.map((m, i) => (
          <div key={i} className={`msg ${m.from}`}>
            {m.from === 'bot' && <div className="msg-who"><IcBot />{t('asstTitle')}</div>}
            {m.title && <b>{m.title}</b>}
            {m.text && <div>{m.text}</div>}
            {m.rows && (
              <table className="mini">
                <thead><tr>{m.cols.map((c) => <th key={c}>{c}</th>)}</tr></thead>
                <tbody>
                  {m.rows.map((r, j) => <tr key={j}>{r.map((c, k) => <td key={k}>{c}</td>)}</tr>)}
                </tbody>
              </table>
            )}
          </div>
        ))}
        <div ref={end} />
      </div>
    </Screen>
  );
}
