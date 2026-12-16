import { useRef, useState } from 'react';
import { useT } from '../i18n';
import { readFile } from '../storage';
import { IcFile, IcCamera, IcVideo } from './icons';
import { canListen, listen } from '../assist';

export function Row({ label, req, error, children, stack }) {
  return (
    <div className={`row${stack ? ' stack' : ''}${error ? ' has-err' : ''}`} data-err={error ? 1 : undefined}>
      <div className="lbl">
        <span>{label}</span>
        {req && <span className="req">*</span>}
      </div>
      <div className="ctl">
        {children}
        {error && <div className="err">{error}</div>}
      </div>
    </div>
  );
}

export function Radio({ name, value, onChange, options }) {
  return (
    <div className="radios">
      {options.map(([v, label]) => (
        <label key={v}>
          <input type="radio" name={name} checked={value === v} onChange={() => onChange(v)} />
          {label}
        </label>
      ))}
    </div>
  );
}

export function Sel({ value, onChange, options, placeholder = true }) {
  const { t, L } = useT();
  return (
    <select value={value} onChange={(e) => onChange(e.target.value)}>
      {placeholder && <option value="">{t('select')}</option>}
      {/* A value saved before the list changed is still shown, instead of silently looking empty. */}
      {value && !options.some((o) => o.v === value) && <option value={value}>{value}</option>}
      {options.map((o) => (
        <option key={o.v} value={o.v}>{L(o)}</option>
      ))}
    </select>
  );
}

// A tappable icon that picks a file / opens the camera.
// kind: 'doc' (image or PDF) | 'photo' (camera) | 'video'
export function FileSlot({ label, req, value, onChange, kind = 'doc', error, big }) {
  const { t } = useT();
  const ref = useRef();
  const accept = kind === 'photo' ? 'image/*' : kind === 'video' ? 'video/*' : 'image/*,application/pdf';
  const Icon = kind === 'photo' ? IcCamera : kind === 'video' ? IcVideo : IcFile;

  const pick = async (e) => {
    const f = e.target.files[0];
    e.target.value = '';
    if (!f) return;
    try {
      onChange(await readFile(f));
    } catch {
      window.alert(t('uploadFail')); // PDFs and videos upload immediately and need a connection
    }
  };
  const preview = value?.data || (value?.type?.startsWith('image/') && value.url);

  return (
    <div className={`slot${big ? ' big' : ''}${error ? ' has-err' : ''}`} data-err={error ? 1 : undefined}>
      <button type="button" className={`slot-btn${value ? ' done' : ''}`} onClick={() => ref.current.click()}
        aria-label={label}>
        {preview ? <img src={preview} alt="" /> : <Icon />}
      </button>
      <input ref={ref} type="file" hidden accept={accept}
        capture={kind === 'doc' ? undefined : 'environment'} onChange={pick} />
      {label && (
        <div className="slot-lbl">{label}{req && <span className="req">*</span>}</div>
      )}
      {value ? (
        <div className="slot-meta">
          <span className="ok">✓ {preview ? t('attached') : value.name}</span>
          <button type="button" className="link" onClick={() => onChange(null)}>{t('remove')}</button>
        </div>
      ) : (
        error && <div className="err">{error}</div>
      )}
    </div>
  );
}

// Voice typing button: speaks in the selected language and hands back the words.
export function Mic({ onText }) {
  const { t, locale } = useT();
  const [on, setOn] = useState(false);
  const rec = useRef(null);
  if (!canListen) return null;
  const start = () => {
    if (on) return;
    setOn(true);
    try {
      rec.current = listen(locale, onText, () => setOn(false));
    } catch {
      setOn(false);
    }
  };
  return (
    <>
    {on && (
      <div className="listen-back" role="status" onClick={() => rec.current?.stop()}>
        <div className="listen-card">
          <div className="gdots" aria-hidden="true"><i /><i /><i /><i /></div>
          <b>{t('listening')}</b>
          <span>{t('tapToStop')}</span>
        </div>
      </div>
    )}
    <button type="button" className={`icon-btn mic${on ? ' on' : ''}`} aria-label={on ? t('listening') : t('speak')}
      title={on ? t('listening') : t('speak')} onClick={start}>
      {on && <><i className="ring" /><i className="ring r2" /></>}
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
        <rect x="9" y="3" width="6" height="11" rx="3" /><path d="M5 11a7 7 0 0 0 14 0M12 18v3" />
      </svg>
      {on && <span className="bars" aria-hidden="true"><i /><i /><i /><i /></span>}
    </button>
    </>
  );
}