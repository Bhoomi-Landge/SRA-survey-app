import { useState } from 'react';
import { useT } from '../i18n';
import { Screen } from '../components/Layout';
import { Logo } from '../components/icons';
import { api } from '../api';

// A random ID kept on this phone. It stands in for the IMEI, which browsers are not allowed to read.
function deviceId() {
  let id = localStorage.getItem('sra_device');
  if (!/^[a-f0-9]{32}$/.test(id || '')) {
    id = [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, '0')).join('');
    localStorage.setItem('sra_device', id);
  }
  return id;
}

export default function Login({ onLogin }) {
  const { t } = useT();
  const [show, setShow] = useState(false); // password visible
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(null); // { text, kind }
  const [needImei, setNeedImei] = useState(false); // first sign-in on a locked account
  const [imei, setImei] = useState('');

  const submit = async (e) => {
    e.preventDefault();
    if (!username.trim() || !password) return setMsg({ text: t('loginReq'), kind: 'bad' });
    if (needImei && imei.length !== 15) return setMsg({ text: t('errImei'), kind: 'bad' });
    setBusy(true);
    try {
      // One login for both roles: the account decides whether the surveyor or admin app opens.
      onLogin(await api.post('/api/login', { username, password, device: deviceId(), imei: needImei ? imei : undefined }));
    } catch (err) {
      if (err.message === 'imei') { // the account is waiting for its phone to be registered
        setNeedImei(true);
        setMsg({ text: t('loginImeiAsk'), kind: 'info' });
        return setBusy(false);
      }
      if (err.status === 401) setNeedImei(false);
      const key = err.message === 'imei_wrong' ? 'loginImeiWrong' : err.status === 401 ? 'loginErr' : err.status === 429 ? 'loginLocked' : err.status === 403 ? 'loginDevice' : 'serverDown';
      setMsg({ text: t(key), kind: 'bad' });
      setBusy(false);
    }
  };

  return (
    <Screen bare plain>
      <form className="login" onSubmit={submit} noValidate>
        <div className="login-brand">
          <span className="login-logo"><Logo size={92} /></span>
          <h1>Slum Rehabilitation Authority</h1>
        </div>

        <input placeholder={t('username')} aria-label={t('username')} value={username}
          autoCapitalize="none" autoComplete="username" onChange={(e) => setUsername(e.target.value)} />
        <div className="pw-field">
          <input type={show ? 'text' : 'password'} placeholder={t('password')} aria-label={t('password')} value={password}
            autoComplete="current-password" onChange={(e) => setPassword(e.target.value)} />
          <button type="button" aria-label={t(show ? 'hidePw' : 'showPw')} aria-pressed={show} onClick={() => setShow((v) => !v)}>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
              <path d="M2 12s3.6-7 10-7 10 7 10 7-3.600 7-10 7-10-7-10-7z" /><circle cx="12" cy="12" r="3" />
              {show && <path d="M4 4l16 16" />}
            </svg>
          </button>
        </div>

        {needImei && (
          <input inputMode="numeric" placeholder={t('imeiThisPhone')} aria-label={t('imeiThisPhone')} value={imei}
            autoComplete="off" onChange={(e) => setImei(e.target.value.replace(/\D/g, '').slice(0, 15))} />
        )}

        <button type="button" className="link forgot" onClick={() => setMsg({ text: t('forgotMsg'), kind: 'info' })}>
          {t('forgot')}
        </button>
        {msg && <div className={`login-msg ${msg.kind}`} role="alert">{msg.text}</div>}

        <button className="btn full" type="submit" disabled={busy}>{t('signIn')}</button>
        {import.meta.env.DEV && (
          <p className="hint">
            {t('demoHint')}: surveyor / survey@123 · admin / admin@123
          </p>
        )}
      </form>
    </Screen>
  );
}
