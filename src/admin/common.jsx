import { useCallback, useEffect, useState } from 'react';
import { useT } from '../i18n';
import { api } from '../api';

// Loads a URL; returns { data, failed, reload }.
export function useApi(url) {
  const [data, setData] = useState(null);
  const [failed, setFailed] = useState(false);
  const reload = useCallback(
    () => (url ? api.get(url) : Promise.resolve(null)).then((d) => { setData(d); setFailed(false); }).catch(() => setFailed(true)),
    [url]
  );
  useEffect(() => { reload(); }, [reload]);
  return { data, failed, reload };
}

export function Loading({ failed }) {
  const { t } = useT();
  return <p className="empty">{failed ? t('loadFail') : t('loading')}</p>;
}

// A cell is plain text, or a list of translation keys (e.g. the "missing" column).
const cellText = (t, c) => (Array.isArray(c) ? c.map((k) => t(k)).join(', ') : c);

// Server reports arrive as { cols: [translation keys], rows: [[cells]] }.
export function DataTable({ cols, rows }) {
  const { t } = useT();
  return (
    <div className="scroll-x">
      <table className="mini">
        <thead><tr>{cols.map((c) => <th key={c}>{t(c)}</th>)}</tr></thead>
        <tbody>
          {rows.map((r, i) => <tr key={i}>{r.map((c, j) => <td key={j}>{cellText(t, c)}</td>)}</tr>)}
          {!rows.length && <tr><td colSpan={cols.length} className="empty">{t('noData')}</td></tr>}
        </tbody>
      </table>
    </div>
  );
}

// Saves a report as a CSV file that Excel opens directly.
export function downloadCsv(t, name, { cols, rows }) {
  const esc = (v) => {
    let s = String(cellText(t, v));
    if (/^[=+\-@]/.test(s)) s = `'${s}`; // stop Excel treating typed text as a formula
    return `"${s.replace(/"/g, '""')}"`;
  };
  const csv = `﻿${[cols.map((c) => t(c)), ...rows].map((r) => r.map(esc).join(',')).join('\r\n')}`;
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = `${name}-${new Date().toISOString().slice(0, 10)}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

export const when = (iso, locale) =>
  (iso ? new Date(iso).toLocaleString(locale, { dateStyle: 'medium', timeStyle: 'short' }) : '—');
