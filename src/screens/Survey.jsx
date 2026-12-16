import { useRef, useState } from 'react';
import { useT } from '../i18n';
import { Screen, Actions } from '../components/Layout';
import { Row, Radio, Sel, FileSlot, Mic } from '../components/fields';
import { checkSurvey, scanAadhaar } from '../assist';
import { OWNED_FLOORS, INFORMANT, PRE2000_DOCS, CURRENT_DOCS } from '../data/options';
import { getSurvey, loadSurveys, saveSurvey, syncNow } from '../storage';
import { api, getPosition } from '../api';
import { IcPin, IcCamera } from '../components/icons';
import ScanQr from '../components/ScanQr';
import { parseHutPayload, hutPayload, lookupHut, localHut, HutSheet } from '../components/HutQr';

const digits = (v, n) => v.replace(/\D/g, '').slice(0, n);
const decimal = (v) => v.replace(/[^0-9.]/g, '').replace(/(\..*)\./g, '$1').slice(0, 7);
const VOTER14 = [2, 3, 3, 6]; // box lengths of the 14-character voter card number
// While "same as Aadhaar" is ticked, the current address follows the Aadhaar one as it is typed.
// The mobile number is not copied: the current number is often different from the Aadhaar-linked one.
const mirror = (o) => (o.same ? { ...o, addr: o.aAddr, pin: o.aPin } : o);

export default function Survey({ nav, params }) {
  const { t } = useT();
  const [s, setS] = useState(() => getSurvey(params.id));
  const [tab, setTab] = useState(params.tab || 0);
  const [err, setErr] = useState({});
  const [locating, setLocating] = useState(false);
  const [review, setReview] = useState(null); // things to double-check before submitting
  const [scanning, setScanning] = useState(false);
  const scanRef = useRef();
  const [qrOpen, setQrOpen] = useState(false); // QR scanner open
  const [scanned, setScanned] = useState(null); // text read from a QR code that is not one of ours
  const [hutInfo, setHutInfo] = useState(null); // { wait } | { hut } | { error }: a scanned hut QR, looked up in the database
  // A hut QR carries only the survey id; the details come from the database.
  const onQr = async (txt) => {
    setQrOpen(false);
    const id = parseHutPayload(txt);
    if (!id) return setScanned(txt);
    setHutInfo({ wait: true });
    setHutInfo(await lookupHut(id, api, id === s.id ? localHut(s) : null));
  };
  const [dl, setDl] = useState(''); // '', 'wait' while DigiLocker is being asked
  const dlRun = useRef(0);
  const [checking, setChecking] = useState(false); // looking for duplicates before submitting
  const savedRef = useRef(s); // the copy already on the device, so opening a survey does not count as an edit
  const [confirm, setConfirm] = useState(false); // last chance to edit before the survey is sent

  // Puts the details from the resident's e-Aadhaar into the form.
  const fillFromAadhaar = (r) => setS((p) => {
    const words = r.data.name.split(/\s+/).filter(Boolean);
    const careOf = r.data.careOf.replace(/^[SDWC]\/O:?\s*/i, '').split(/\s+/)[0] || '';
    const own = { ...p.owner,
      name: words[0] || p.owner.name,
      surname: words.length > 1 ? words[words.length - 1] : p.owner.surname,
      father: words.length > 2 ? words.slice(1, -1).join(' ') : careOf || p.owner.father,
      gender: r.data.gender === 'F' ? 'f' : r.data.gender === 'M' ? 'm' : p.owner.gender,
      aAddr: r.data.address || p.owner.aAddr,
      aPin: r.data.pin || p.owner.aPin,
      dl: { mode: r.mode, at: new Date().toISOString() },
    };
    return { ...p, owner: mirror(own) };
  });

  const fetchDigiLocker = async () => {
    if (s.owner.aadhaar.length !== 12) return nav.toast(t('dlNeedNumber'));
    const run = ++dlRun.current;
    // Open the window during the tap so the phone does not block it; it is pointed at DigiLocker below.
    const win = window.open('', '_blank');
    setDl('wait');
    try {
      const start = await api.post('/api/digilocker/start', { last4: s.owner.aadhaar.slice(-4) });
      if (start.mode === 'live' && win) win.location = start.url;
      else win?.close();
      if (start.mode === 'live' && !win) throw new Error('popup');
      for (let i = 0; i < 150 && run === dlRun.current; i += 1) {
        const r = await api.get(`/api/digilocker/result/${start.state}`);
        if (r.status === 'done') {
          if (!r.match) nav.toast(t('dlMismatch'));
          else { fillFromAadhaar(r); nav.toast(t('dlDone')); }
          break;
        }
        if (r.status === 'error') { nav.toast(t('dlFail')); break; }
        await new Promise((ok) => setTimeout(ok, 2000));
      }
    } catch (e) {
      win?.close();
      nav.toast(t(e.status === 503 ? 'dlNotSet' : 'dlFail'));
    }
    if (run === dlRun.current) setDl('');
  };

  const scan = async (e) => {
    const file = e.target.files[0];
    e.target.value = '';
    if (!file) return;
    setScanning(true);
    try {
      const found = await scanAadhaar(file);
      if (found.aadhaar) {
        setS((p) => ({ ...p, owner: mirror({ ...p.owner, aadhaar: found.aadhaar, aPin: p.owner.aPin || found.pin }) }));
        nav.toast(t('scanFound'));
      } else if (found.pin) {
        setS((p) => ({ ...p, owner: mirror({ ...p.owner, aPin: p.owner.aPin || found.pin }) }));
        nav.toast(t('scanPinOnly'));
      } else {
        nav.toast(t('scanNone'));
      }
    } catch {
      nav.toast(t('scanFail'));
    }
    setScanning(false);
  };

  const captureGps = async () => {
    setLocating(true);
    const minimum = new Promise((ok) => setTimeout(ok, 2000)); // so the "searching" animation is always seen
    try {
      const [gps] = await Promise.all([getPosition(), minimum]);
      setS((p) => ({ ...p, gps: { ...gps, at: new Date().toISOString() } }));
    } catch {
      nav.toast(t('gpsFail'));
    }
    setLocating(false);
  };

  if (!s) {
    return <Screen nav={nav}><p className="empty">{t('noSurveys')}</p></Screen>;
  }
  const o = s.owner, d = s.docs, m = s.media;
  const setO = (k, v) => setS((p) => ({ ...p, owner: mirror({ ...p.owner, [k]: v }) }));
  const setD = (k, v) => setS((p) => ({ ...p, docs: { ...p.docs, [k]: v } }));
  const setDF = (k, v) => setS((p) => ({ ...p, docs: { ...p.docs, files: { ...p.docs.files, [k]: v } } }));
  const setM = (k, v) => setS((p) => ({ ...p, media: { ...p.media, [k]: v } }));

  const area = o.len && o.wid ? (parseFloat(o.len) * parseFloat(o.wid) || 0).toFixed(2) : '';

  // Fields marked * are only a reminder: nothing blocks saving. What is typed must still be well formed.
  const validate = (tab) => {
    const e = {};
    const req = (cond, k, msg) => { if (!cond) e[k] = t(msg); };
    if (tab === 0) {
      req(!o.aadhaar || o.aadhaar.length === 12, 'aadhaar', 'errAadhaar');
      req(!o.aPin || o.aPin.length === 6, 'aPin', 'errPin');
      req(!o.aMobile || o.aMobile.length === 10, 'aMobile', 'errMobile');
      req(!o.pin || o.pin.length === 6, 'pin', 'errPin');
      req(!o.mobile || o.mobile.length === 10, 'mobile', 'errMobile');
    }
    return e;
  };

  const locked = s.status !== 'draft'; // submitted surveys are view-only
  const persist = (rec) => {
    if (locked || rec === savedRef.current) return true; // submitted, or just looked at: nothing is written
    try {
      saveSurvey(rec);
      savedRef.current = rec;
      return true;
    } catch {
      nav.toast(t('storageFull'));
      return false;
    }
  };

  // Same Aadhaar or mobile number in another survey: on this phone, and (when online) on the server.
  const findDuplicates = async () => {
    const found = loadSurveys().filter((x) => x.id !== s.id).flatMap((x) => {
      const fields = [];
      if (o.aadhaar && x.owner?.aadhaar === o.aadhaar) fields.push('aadhaar');
      if (o.mobile && x.owner?.mobile === o.mobile) fields.push('mobile');
      return fields.length ? [{ fields, clusterId: x.clusterId, hutNo: x.hut?.hutNo }] : [];
    });
    try {
      const remote = await Promise.race([
        api.post('/api/duplicates', { id: s.id, aadhaar: o.aadhaar, mobile: o.mobile }),
        new Promise((_, no) => setTimeout(no, 4000)),
      ]);
      found.push(...remote);
    } catch { /* offline: the admin still sees duplicates after sync */ }
    return ['aadhaar', 'mobile'].flatMap((f) => {
      const where = [...new Set(found.filter((d) => d.fields.includes(f)).map((d) => `${d.clusterId} · ${t('hutNo')} ${d.hutNo}`))];
      return where.length ? [{ k: f === 'aadhaar' ? 'w_dupAadhaar' : 'w_dupMobile', p: { where: where.join(', ') } }] : [];
    });
  };

  const next = async () => {
    if (locked) {
      if (tab < 2) setTab(tab + 1);
      else nav.back();
      return;
    }
    // On Finish every tab is checked, so nothing required is missed on an earlier tab.
    const bad = (tab < 2 ? [tab] : [2, 0, 1]).find((i) => Object.keys(validate(i)).length);
    if (bad !== undefined) {
      setTab(bad);
      setErr(validate(bad));
      nav.toast(t('errFix'));
      setTimeout(() => document.querySelector('[data-err]')?.scrollIntoView({ block: 'center', behavior: 'smooth' }), 0);
      return;
    }
    setErr({});
    if (tab < 2) {
      if (persist(s)) { setTab(tab + 1); nav.toast(t('saved')); }
      return;
    }
    if (checking) return;
    setChecking(true);
    const warnings = [...await findDuplicates(), ...checkSurvey(s)];
    setChecking(false);
    if (warnings.length) setReview(warnings);
    else submit();
  };

  const submit = () => { setReview(null); setConfirm(true); };

  const finish = () => {
    setConfirm(false);
    if (persist({ ...s, status: 'submitted' })) {
      nav.toast(t('surveyDone'));
      syncNow().catch(() => {}); // upload now if online; otherwise it waits in the Sync queue
      nav.home();
    }
  };

  const switchTab = (i) => { persist(s); setErr({}); setTab(i); };
  const back = () => { persist(s); if (tab > 0) switchTab(tab - 1); else nav.back(); };

  const toggleSame = (on) => setS((p) => ({
    ...p,
    owner: mirror({ ...p.owner, same: on, mobile: p.owner.mobile || (on ? p.owner.aMobile : '') }),
  }));

  const hutHeader = (
    <div className="hut-head">
      <span>{t('hutNo')} - {s.hut.hutNo}</span>
      <input value={s.hut.hutFloor} readOnly aria-label={t('hutFloor')} />
    </div>
  );

  const tabs = (
    <div className="tabs" role="tablist">
      {['tabOwner', 'tabDoc', 'tabMedia'].map((k, i) => (
        <button key={k} role="tab" aria-selected={tab === i} className={tab === i ? 'on' : ''}
          onClick={() => switchTab(i)}>{t(k)}</button>
      ))}
    </div>
  );

  return (
    <Screen nav={nav} tabs={tabs} scrollKey={tab}
      title={`${t('hutNo')} ${s.hut.hutNo}`} subtitle={`${s.clusterId} · ${s.cluster.slum}`}
      actions={<Actions onNext={next} onBack={back} nextLabel={locked ? t(tab === 2 ? 'qrClose' : 'viewNext') : tab === 2 ? t('finish') : undefined} />}>
      {hutHeader}
      {locked && <p className="notice">{t('submittedLocked')}</p>}
      {qrOpen && <ScanQr auto={hutPayload(s.id)} onClose={() => setQrOpen(false)} onResult={onQr} />}
      {hutInfo && <HutSheet info={hutInfo} onClose={() => setHutInfo(null)} />}
      {scanned !== null && (
        <div className="sheet-back" role="dialog" aria-modal="true" aria-label={t('qrResult')}>
          <div className="sheet">
            <h3>{t('qrResult')}</h3>
            <p className="note" style={{ whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>{scanned}</p>
            <div className="actions">
              <button className="btn ghost" onClick={() => setScanned(null)}>{t('cancel')}</button>
              <button className="btn" onClick={() => { setO('remarks', `${o.remarks} ${scanned}`.trim()); setScanned(null); }}>{t('qrAdd')}</button>
            </div>
          </div>
        </div>
      )}
      {confirm && (
        <div className="sheet-back" role="dialog" aria-modal="true" aria-label={t('finalTitle')}>
          <div className="sheet">
            <h3>{t('finalTitle')}</h3>
            <p className="note">{t('finalText')}</p>
            <div className="actions">
              <button className="btn ghost" onClick={() => setConfirm(false)}>{t('editMore')}</button>
              <button className="btn" onClick={finish}>{t('submit')}</button>
            </div>
          </div>
        </div>
      )}
      {review && (
        <div className="sheet-back" role="dialog" aria-modal="true" aria-label={t('reviewTitle')}>
          <div className="sheet">
            <h3>{t('reviewTitle')}</h3>
            <p className="note">{t('reviewIntro')}</p>
            <ul className="warn-list">{review.map((w) => (typeof w === 'string' ? <li key={w}>{t(w)}</li> : <li key={w.k}><b>{t(w.k, w.p)}</b></li>))}</ul>
            <div className="actions">
              <button className="btn ghost" onClick={() => setReview(null)}>{t('fixNow')}</button>
              <button className="btn" onClick={submit}>{t('submitAnyway')}</button>
            </div>
          </div>
        </div>
      )}

      <fieldset className="plain-set" disabled={locked}>
      {tab === 0 && (
        <>
          <Row label={t('ownedFloors')} req error={err.ownedFloors}>
            <Sel value={o.ownedFloors} onChange={(v) => setO('ownedFloors', v)} options={OWNED_FLOORS} />
          </Row>
          <Row label={t('surveyStatus')}>
            <input readOnly value={s.status === 'draft' ? t('readyForSurvey') : t(`status_${s.status}`)} />
          </Row>
          <Row label={t('informant')}>
            <Sel value={o.informant} onChange={(v) => setO('informant', v)} options={INFORMANT} placeholder={false} />
          </Row>
          <Row label={t('gender')} req>
            <Radio name="gender" value={o.gender} onChange={(v) => setO('gender', v)}
              options={[['m', t('male')], ['f', t('female')]]} />
          </Row>
          <Row label={t('dwellerName')} req error={err.name} stack>
            <div className="split">
              <input placeholder={t('surname')} aria-label={t('surname')} value={o.surname}
                onChange={(e) => setO('surname', e.target.value)} />
              <input placeholder={t('firstName')} aria-label={t('firstName')} value={o.name}
                onChange={(e) => setO('name', e.target.value)} />
              <input placeholder={t('fatherName')} aria-label={t('fatherName')} value={o.father}
                onChange={(e) => setO('father', e.target.value)} />
            </div>
            {!locked && (
              <div className="mic-row">
                <Mic onText={(v) => {
                  const w = v.split(/\s+/);
                  setS((p) => ({ ...p, owner: { ...p.owner, surname: w[0] || '', name: w[1] || '', father: w.slice(2).join(' ') } }));
                }} />
                <span>{t('speakName')}</span>
              </div>
            )}
          </Row>
          <Row label={t('aadhaar')} req error={err.aadhaar}>
            <div className="with-icon">
              <input inputMode="numeric" value={o.aadhaar}
                onChange={(e) => setS((p) => ({ ...p, owner: { ...p.owner, aadhaar: digits(e.target.value, 12), dl: undefined } }))} />
              {!locked && (
                <button type="button" className="icon-btn" disabled={scanning} aria-label={t('scanAadhaar')} title={t('scanAadhaar')}
                  onClick={() => scanRef.current.click()}><IcCamera /></button>
              )}
              <input ref={scanRef} type="file" hidden accept="image/*" capture="environment" onChange={scan} />
            </div>
            {scanning && <div className="hint">{t('scanning')}</div>}
            {!locked && (
              <div className="dl">
                <button type="button" className="btn ghost sm" disabled={dl === 'wait'} onClick={fetchDigiLocker}>
                  {dl === 'wait' ? t('dlWaiting') : t('dlFetch')}
                </button>
                {dl === 'wait' && <button type="button" className="link" onClick={() => { dlRun.current += 1; setDl(''); }}>{t('cancel')}</button>}
              </div>
            )}
            {o.dl
              ? (o.dl.mode === 'live' && <span className="pill approved">{t('dlVerified')}</span>)
              : !locked && <div className="hint">{t('dlNote')}</div>}
          </Row>
          <Row label={t('aadhaarAddr')}>
            <div className="with-icon">
              <textarea rows={3} value={o.aAddr} onChange={(e) => setO('aAddr', e.target.value)} />
              {!locked && <Mic onText={(v) => setO('aAddr', `${o.aAddr} ${v}`.trim())} />}
            </div>
          </Row>
          <Row label={t('aadhaarPin')} error={err.aPin}>
            <input inputMode="numeric" value={o.aPin} onChange={(e) => setO('aPin', digits(e.target.value, 6))} />
          </Row>
          <Row label={t('aadhaarMobile')} error={err.aMobile}>
            <input inputMode="numeric" value={o.aMobile} onChange={(e) => setO('aMobile', digits(e.target.value, 10))} />
          </Row>

          <label className="check center">
            <input type="checkbox" checked={o.same} onChange={(e) => toggleSame(e.target.checked)} />
            {t('sameAsAadhaar')}
          </label>
          <Row label={t('curAddr')} req error={err.addr}>
            <div className="with-icon">
              <textarea rows={3} value={o.addr} readOnly={o.same} onChange={(e) => setO('addr', e.target.value)} />
              {!locked && !o.same && <Mic onText={(v) => setO('addr', `${o.addr} ${v}`.trim())} />}
            </div>
          </Row>
          <Row label={t('curPin')} req error={err.pin}>
            <input inputMode="numeric" value={o.pin} readOnly={o.same}
              onChange={(e) => setO('pin', digits(e.target.value, 6))} />
          </Row>
          <Row label={t('curMobile')} req error={err.mobile}>
            <input inputMode="numeric" value={o.mobile}
              onChange={(e) => setO('mobile', digits(e.target.value, 10))} />
          </Row>
          <Row label={t('email')} error={err.email}>
            <input type="text" inputMode="email" autoCapitalize="none" maxLength={120} value={o.email || ''}
              onChange={(e) => setO('email', e.target.value)} />
          </Row>
          <p className="hint">{t('notifyHint')}</p>
          <hr />

          <Row label={t('voterType')}>
            <Radio name="voterType" value={o.voterType} onChange={(v) => setO('voterType', v)}
              options={[['14', t('dig14')], ['10', t('dig10')]]} />
          </Row>
          <Row label={t('voterNo')}>
            {o.voterType === '14' ? (
              <div className="voter">
                {VOTER14.map((n, i) => (
                  <input key={i} maxLength={n} value={o.voter[i]} aria-label={`${t('voterNo')} ${i + 1}`}
                    style={{ flex: n + 2 }}
                    onChange={(e) => setO('voter', o.voter.map((x, j) =>
                      (j === i ? e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '') : x)))} />
                )).reduce((a, el, i) => (i ? [...a, <i key={`s${i}`}>/</i>, el] : [el]), [])}
              </div>
            ) : (
              <input maxLength={10} value={o.voter10}
                onChange={(e) => setO('voter10', e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))} />
            )}
          </Row>
          <div className="pair">
            <Row label={t('constName')}>
              <input value={o.constName} onChange={(e) => setO('constName', e.target.value)} />
            </Row>
            <Row label={t('constNo')}>
              <input inputMode="numeric" value={o.constNo} onChange={(e) => setO('constNo', digits(e.target.value, 4))} />
            </Row>
          </div>
          <div className="split gap">
            <input placeholder={t('vYear')} aria-label={t('vYear')} inputMode="numeric" value={o.vYear}
              onChange={(e) => setO('vYear', digits(e.target.value, 4))} />
            <input placeholder={t('vPart')} aria-label={t('vPart')} inputMode="numeric" value={o.vPart}
              onChange={(e) => setO('vPart', digits(e.target.value, 5))} />
            <input placeholder={t('vSerial')} aria-label={t('vSerial')} inputMode="numeric" value={o.vSerial}
              onChange={(e) => setO('vSerial', digits(e.target.value, 6))} />
          </div>
          <hr />

          <Row label={t('familyCount')} req error={err.family}>
            <input inputMode="numeric" value={o.family} onChange={(e) => setO('family', digits(e.target.value, 2))} />
          </Row>
          <hr />


          <Row label={t('hutArea')} req error={err.area}>
            <div className="area">
              <input placeholder={t('length')} aria-label={t('length')} inputMode="decimal" value={o.len}
                onChange={(e) => setO('len', decimal(e.target.value))} />
              <b>X</b>
              <input placeholder={t('width')} aria-label={t('width')} inputMode="decimal" value={o.wid}
                onChange={(e) => setO('wid', decimal(e.target.value))} />
              <b>=</b>
              <input placeholder={t('area')} aria-label={t('area')} readOnly value={area} />
              <b>{t('sqm')}</b>
            </div>
          </Row>
          <label className="check center">
            <input type="checkbox" checked={o.special} onChange={(e) => setO('special', e.target.checked)} />
            {t('special')}
          </label>
          <Row label={t('remarks')}>
            <div className="with-icon">
              <textarea rows={3} value={o.remarks} onChange={(e) => setO('remarks', e.target.value)} />
              {!locked && <Mic onText={(v) => setO('remarks', `${o.remarks} ${v}`.trim())} />}
            </div>
          </Row>
          <Row label={t('since')} req error={err.since}>
            <input type="date" value={o.since} max={new Date().toISOString().slice(0, 10)}
              onChange={(e) => setO('since', e.target.value)} />
          </Row>
          <Row label={t('gps')} req error={err.gps} stack>
            <div className="gps">
              <button type="button" className="btn ghost sm" disabled={locating} onClick={captureGps}>
                {locating ? <span className="radar" aria-hidden="true"><i /><i /><b /></span> : <IcPin />}
                {locating ? t('locating') : t('captureGps')}
              </button>
              {s.gps && (
                <span className="mono">
                  {s.gps.lat.toFixed(5)}, {s.gps.lng.toFixed(5)} (±{Math.round(s.gps.acc)} m)
                </span>
              )}
            </div>
            {!locked && (
              <button type="button" className="btn ghost sm scan-btn" onClick={() => setQrOpen(true)}>
                <IcCamera />{t('scanQr')}
              </button>
            )}
          </Row>
        </>
      )}

      {tab === 1 && (
        <>
          <p className="note">{t('docIntro')}</p>
          <p className="note strong">{t('pre2000Heading')}</p>
          <Row label={t('statement')} req={!d.after2000} error={err.pre2000}>
            <Sel value={d.pre2000} onChange={(v) => setD('pre2000', v)} options={PRE2000_DOCS} />
          </Row>
          <div className="slots">
            <FileSlot label={t('docPre')} req={!d.after2000} error={err.filePre} value={d.files.pre} onChange={(v) => setDF('pre', v)} />
            <FileSlot label={t('docCur')} req error={err.fileCur} value={d.files.cur} onChange={(v) => setDF('cur', v)} />
          </div>
          <hr />
          <p className="note strong">{t('currentHeading')}</p>
          <Row label={t('statement')} req error={err.current}>
            <Sel value={d.current} onChange={(v) => setD('current', v)} options={CURRENT_DOCS} />
          </Row>
          <hr />
          <label className="check">
            <input type="checkbox" checked={d.after2000} onChange={(e) => setD('after2000', e.target.checked)} />
            {t('after2000')}
          </label>
          <Row label={t('selfDeclQ')}>
            <Radio name="selfDecl" value={d.selfDecl} onChange={(v) => setD('selfDecl', v)}
              options={[['yes', t('declYes')], ['no', t('declNo')]]} />
          </Row>
          {d.selfDecl === 'yes' && (
            <div className="slots one">
              <FileSlot label={t('annexB')} req value={d.files.annexB} error={err.annexB}
                onChange={(v) => setDF('annexB', v)} />
            </div>
          )}
          <hr />
          <div className="slots one">
            <FileSlot label={t('docOther')} value={d.files.other} onChange={(v) => setDF('other', v)} />
          </div>
        </>
      )}

      {tab === 2 && (
        <div className="slots two">
          <FileSlot big kind="photo" label={t('photoFamily')} value={m.family} onChange={(v) => setM('family', v)} />
          <FileSlot big kind="photo" label={t('photoOwner')} req value={m.owner} error={err.owner}
            onChange={(v) => setM('owner', v)} />
          <FileSlot big kind="photo" label={t('photoHut')} req value={m.hut} error={err.hut}
            onChange={(v) => setM('hut', v)} />
          <FileSlot big kind="photo" label={t('photoSide')} value={m.side} onChange={(v) => setM('side', v)} />
          <FileSlot big kind="video" label={t('videoStatement')} value={m.statement} onChange={(v) => setM('statement', v)} />
          <FileSlot big kind="video" label={t('video')} value={m.video} onChange={(v) => setM('video', v)} />
        </div>
      )}
      </fieldset>
    </Screen>
  );
}
