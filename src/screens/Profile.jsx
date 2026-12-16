import { useState } from 'react';
import { useT } from '../i18n';
import { Screen } from '../components/Layout';
import { Row } from '../components/fields';
import { IcChart, IcLogout } from '../components/icons';
import { api } from '../api';

// Used by both roles: own details, password change, sign out.
export default function Profile({ nav, user }) {
  const { t } = useT();
  const [name, setName] = useState(user.name);
  const [phone, setPhone] = useState(user.phone || '');
  const [pw, setPw] = useState({ current: '', next: '' });
  const [err, setErr] = useState({});

  const saveDetails = async () => {
    if (!name.trim()) return setErr({ name: t('errReq') });
    if (phone && phone.length !== 10) return setErr({ phone: t('errMobile') });
    try {
      nav.setUser(await api.patch('/api/me', { name, phone }));
      setErr({});
      nav.toast(t('saved'));
    } catch {
      nav.toast(t('serverDown'));
    }
  };

  const changePassword = async () => {
    if (pw.next.length < 8) return setErr({ next: t('pwShort') });
    try {
      await api.post('/api/me/password', pw);
      setPw({ current: '', next: '' });
      setErr({});
      nav.toast(t('pwChanged'));
    } catch (e) {
      if (e.status === 400) setErr({ current: t('pwWrong') });
      else nav.toast(t('serverDown'));
    }
  };

  return (
    <Screen nav={nav} plain wide={user.role !== 'surveyor'} title={t('profile')} subtitle={`${user.username} · ${t(`role_${user.role}`)}`}
      actions={<div className="actions"><button className="btn ghost" onClick={nav.back}>{t('back')}</button></div>}>
      <section className="panel">
        <Row label={t('fullName')} req error={err.name}>
          <input value={name} maxLength={80} onChange={(e) => setName(e.target.value)} />
        </Row>
        <Row label={t('phone')} error={err.phone}>
          <input inputMode="numeric" value={phone} onChange={(e) => setPhone(e.target.value.replace(/\D/g, '').slice(0, 10))} />
        </Row>
        <button className="btn sm" onClick={saveDetails}>{t('save')}</button>
      </section>

      <section className="panel">
        <h3 className="cap">{t('changePassword')}</h3>
        <Row label={t('currentPassword')} error={err.current}>
          <input type="password" autoComplete="current-password" value={pw.current}
            onChange={(e) => setPw({ ...pw, current: e.target.value })} />
        </Row>
        <Row label={t('newPassword')} error={err.next}>
          <input type="password" autoComplete="new-password" value={pw.next}
            onChange={(e) => setPw({ ...pw, next: e.target.value })} />
        </Row>
        <button className="btn sm" onClick={changePassword} disabled={!pw.current || !pw.next}>{t('changePassword')}</button>
      </section>

      {user.role === 'surveyor' && (
        <button className="panel packet row-between" onClick={() => nav.go('myReport')}>
          <b>{t('myReport')}</b><span className="icon-btn as-span"><IcChart /></span>
        </button>
      )}
      <button className="btn ghost" onClick={nav.logout}><IcLogout />{t('logout')}</button>
    </Screen>
  );
}
