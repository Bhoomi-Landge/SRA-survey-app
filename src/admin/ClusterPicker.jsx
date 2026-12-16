import { useState } from 'react';
import { useT } from '../i18n';

// A searchable checklist for choosing clusters (there are hundreds, so a plain list would be too long).
// all: [{ id, slum, ward }]   value: ids ticked   onChange(ids)
export default function ClusterPicker({ all, value, onChange, taken = {} }) {
  const { t } = useT();
  const [q, setQ] = useState('');
  const needle = q.trim().toLowerCase();
  const shown = all.filter((c) => !taken[c.id] || value.includes(c.id)).filter((c) => !needle || `${c.id} ${c.slum} ${c.ward} ${c.village || ''}`.toLowerCase().includes(needle));
  const shownIds = new Set(shown.map((c) => c.id));
  const toggle = (id, on) => onChange(on ? [...value, id] : value.filter((x) => x !== id));
  return (
    <>
      <div className="list-tools wrap">
        <input className="search" placeholder={t('searchCluster')} aria-label={t('searchCluster')} value={q} onChange={(e) => setQ(e.target.value)} />
        <button type="button" className="btn ghost sm" onClick={() => onChange([...new Set([...value, ...shownIds])])}>{t('selectShown')}</button>
        <button type="button" className="btn ghost sm" onClick={() => onChange(value.filter((id) => !shownIds.has(id)))}>{t('clearShown')}</button>
      </div>
      <div className="checks pick-list">
        {shown.slice(0, 300).map((c) => (
          <label key={c.id}>
            <input type="checkbox" checked={value.includes(c.id)} onChange={(e) => toggle(c.id, e.target.checked)} />
            {c.id} · {c.slum}
          </label>
        ))}
        {!shown.length && <span className="muted">{t('noResults')}</span>}
      </div>
    </>
  );
}
