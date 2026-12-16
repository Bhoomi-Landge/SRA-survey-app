import { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { useT } from '../i18n';
import { Screen } from '../components/Layout';
import { IcSiren, IcWarn, IcPhone, IcPin } from '../components/icons';
import { loadAlerts, addAlert, syncNow, loadContacts, saveContacts } from '../storage';
import { getPosition } from '../api';

const THUMB = 48;
const SECONDS = 3;

// Satellite view of where the alert was raised, with a pulsing marker on the surveyor.
function AlertMap({ pos, youLabel }) {
  const el = useRef();
  useEffect(() => {
    const at = pos ? [pos.lat, pos.lng] : [19.07, 72.87];
    const map = L.map(el.current, { zoomControl: false, attributionControl: false }).setView(at, pos ? 16 : 11);
    L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', { maxZoom: 19 }).addTo(map);
    if (pos) {
      L.marker(at, {
        icon: L.divIcon({
          className: 'you-pin', iconSize: [40, 40], iconAnchor: [20, 20],
          html: `<span class="pulse"></span><span class="pulse p2"></span><span class="me"></span><em>${youLabel}</em>`,
        }),
      }).addTo(map);
    }
    return () => map.remove();
  }, [pos, youLabel]);
  return <div className="alert-map" ref={el} />;
}

// Drag the thumb to the far end to confirm; releasing early snaps back.
function Slide({ label, confirmText, onDone, disabled }) {
  const track = useRef();
  const start = useRef(null);
  const [x, setX] = useState(0);
  const max = () => track.current.clientWidth - THUMB - 8;

  const down = (e) => {
    if (disabled) return;
    start.current = e.clientX - x;
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const move = (e) => {
    if (start.current == null) return;
    setX(Math.max(0, Math.min(max(), e.clientX - start.current)));
  };
  const up = () => {
    if (start.current == null) return;
    start.current = null;
    const done = x >= max() * 0.92;
    setX(0);
    if (done) onDone();
  };
  // Keyboard users cannot drag, so Enter asks for confirmation instead.
  const key = (e) => {
    if ((e.key === 'Enter' || e.key === ' ') && !disabled && window.confirm(confirmText)) onDone();
  };

  return (
    <div className="slide" ref={track}>
      <span className="slide-lbl" style={{ opacity: 1 - x / 160 }}>{label}</span>
      <button className="slide-thumb" style={{ transform: `translateX(${x}px)` }} aria-label={label}
        disabled={disabled} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}
        onKeyDown={key}>
        <IcSiren />
      </button>
    </div>
  );
}

// Numbers the surveyor saved; tapping one opens the phone's dialer with that person ready to call.
function Contacts({ nav, list, setList, manage }) {
  const { t } = useT();
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const add = () => {
    const p = phone.replace(/[^\d+]/g, '');
    if (!name.trim() || p.replace(/\D/g, '').length < 7) return nav.toast(t('contactBad'));
    if (list.length >= 5) return nav.toast(t('contactFull'));
    const next = [...list, { id: Date.now().toString(36), name: name.trim(), phone: p }];
    saveContacts(next); setList(next); setName(''); setPhone('');
  };
  const del = (id) => { const next = list.filter((c) => c.id !== id); saveContacts(next); setList(next); };
  return (
    <div className="contacts">
      <h3>{manage ? t('myContacts') : t('callWho')}</h3>
      {manage && <p className="hint">{t('contactsHint')}</p>}
      {list.map((c) => (
        <div className="c-row" key={c.id}>
          <a className="c-call" href={`tel:${c.phone}`}><IcPhone /><span>{c.name}<small>{c.phone}</small></span></a>
          {manage && <button type="button" className="c-del" onClick={() => del(c.id)}>{t('contactRemove')}</button>}
        </div>
      ))}
      {manage && list.length < 5 && (
        <div className="c-add">
          <input placeholder={t('contactName')} aria-label={t('contactName')} value={name} maxLength={30} onChange={(e) => setName(e.target.value)} />
          <input placeholder={t('contactPhone')} aria-label={t('contactPhone')} value={phone} inputMode="tel" maxLength={16} onChange={(e) => setPhone(e.target.value)} />
          <button type="button" className="btn ghost" onClick={add}>{t('contactAdd')}</button>
        </div>
      )}
    </div>
  );
}

export default function Alert({ nav, user }) {
  const { t, locale } = useT();
  const [contacts, setContacts] = useState(loadContacts);
  // Take the list saved on the server (it may have been added from another phone).
  useEffect(() => { syncNow().then(() => setContacts(loadContacts())).catch(() => {}); }, []);
  const [alerts, setAlerts] = useState(loadAlerts);
  const [phase, setPhase] = useState('idle'); // idle -> counting -> sending -> active
  const [left, setLeft] = useState(SECONDS);
  const [last, setLast] = useState(null); // { pos, sent } of the alert just raised

  // Three-second countdown that can be cancelled, so a slip of the thumb never raises a real alert.
  useEffect(() => {
    if (phase !== 'counting') return undefined;
    if (left <= 0) { trigger(); return undefined; }
    const id = setTimeout(() => setLeft((n) => n - 1), 1000);
    return () => clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase, left]);

  const begin = () => { setLeft(SECONDS); setPhase('counting'); };

  const trigger = async () => {
    setPhase('sending');
    const pos = await getPosition().catch(() => null);
    addAlert({ at: new Date().toISOString(), user: user.username, pos });
    await syncNow().catch(() => {}); // send to the admin now; if offline it goes with the next sync
    const all = loadAlerts();
    setAlerts(all);
    setLast({ pos, sent: !!all[0]?.sent });
    setPhase('active');
    nav.toast(t('alertRaised'));
  };

  if (phase === 'active' && last) {
    return (
      <Screen nav={nav} tab="alert" flush bare>
        <div className="alert-live">
          <AlertMap pos={last.pos} youLabel={t('you')} />
          <span className="alert-badge"><IcSiren />{t('alertActive')}</span>
          <div className="alert-steps">
            <div className="step"><IcWarn /><span>{last.sent ? t('alertStepSent') : t('alertStepQueued')}</span><i className={`dot ${last.sent ? 'ok' : 'wait'}`} /></div>
            <div className="step"><IcPin /><span>{last.pos ? t('alertStepLoc') : t('alertStepNoLoc')}</span><i className={`dot ${last.pos ? 'ok' : 'wait'}`} /></div>
            <a className="step" href="tel:112"><IcPhone /><span>{t('call112')}</span><i className="dot ok" /></a>
            {contacts.map((c) => (
              <a className="step" key={c.id} href={`tel:${c.phone}`}><IcPhone /><span>{c.name} · {c.phone}</span><i className="dot ok" /></a>
            ))}
            <button className="btn ghost" onClick={() => setPhase('idle')}>{t('alertDone')}</button>
          </div>
        </div>
      </Screen>
    );
  }

  return (
    <Screen nav={nav} tab="alert" plain bare>
      <section className="panel danger">
        <b className="big"><IcWarn />{t('alertTitle')}</b>
        <p>{t('alertText')}</p>
      </section>
      {phase === 'idle' && <Slide label={t('slide')} confirmText={t('alertConfirm')} onDone={begin} />}
      {phase === 'counting' && (
        <section className="panel countdown" aria-live="assertive">
          <b className="count" key={left}>{left}</b>
          <div>{t('alertFiring')}</div>
          <button className="btn ghost" onClick={() => setPhase('idle')}>✕ {t('alertCancel')}</button>
        </section>
      )}
      {phase === 'sending' && <section className="panel countdown"><span className="radar big" aria-hidden="true"><i /><i /><b /></span><div>{t('locating')}</div></section>}
      <a className="btn ghost call" href="tel:112"><IcPhone />{t('call112')}</a>
      {phase === 'idle' && <Contacts nav={nav} list={contacts} setList={setContacts} manage />}
    </Screen>
  );
}
