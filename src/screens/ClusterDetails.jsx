import { useEffect, useState } from 'react';
import { api } from '../api';
import { useT } from '../i18n';
import { Screen, Actions } from '../components/Layout';
import { Row, Radio, Sel } from '../components/fields';
import { RoadLinks } from '../components/HutMap';
import { OWNERSHIP, HUT_USE, FLOORS } from '../data/options';
import { getSurvey, loadSurveys, saveSurvey, newOwner, newDocs, newMedia } from '../storage';

export default function ClusterDetails({ nav, params, user }) {
  const { t, L } = useT();
  const c = params.cluster;
  const existing = params.surveyId ? getSurvey(params.surveyId) : null;
  // A hut stands on one plot, so the surveyor picks a single landowner from the full list.
  const owners = OWNERSHIP; // every option is shown
  const one = (list) => (list?.length === 1 && owners.some((o) => o.v === list[0]) ? list : []);
  const [f, setF] = useState(() => {
    const h = existing?.hut || { scheme: c.scheme || 'no', society: c.society || 'no', hutNo: '', hutUse: 'res', hutFloor: 'G' };
    return { ...h, ownership: one(h.ownership || c.ownership) };
  });
  const [err, setErr] = useState({});
  const set = (k, v) => setF((p) => ({ ...p, [k]: v }));
  // The survey shapefile already has this cluster's huts: show what it knows about the hut number being entered.
  const [plots, setPlots] = useState(null);
  useEffect(() => { api.get(`/api/plots/${encodeURIComponent(c.id)}`).then(setPlots).catch(() => {}); }, [c.id]);
  const no = f.hutNo.trim();
  const match = plots && no ? (plots.huts.find((h) => String(h[0]) === no && h[1] === f.hutFloor) || plots.huts.find((h) => String(h[0]) === no)) : null;
  const matchKey = match ? `${match[0]}|${match[1]}|${match[2]}` : '';
  useEffect(() => {
    if (!match) return;
    const use = /^res/i.test(match[2]) ? 'res' : /^soc/i.test(match[2]) ? 'social' : /^ind/i.test(match[2]) ? 'ind' : 'other';
    setF((p) => ({ ...p, hutUse: use, hutFloor: FLOORS.some((x) => x.v === match[1]) ? match[1] : p.hutFloor }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [matchKey]);
  const yn = [['yes', t('yes')], ['no', t('no')]];

  // The surveyor picks the hut from the cluster's own list (from the map data) instead of typing its number.
  const [manual, setManual] = useState(false); // "hut not on the map": type the number instead
  const [hq, setHq] = useState('');
  const picking = !existing && !manual && !!plots?.huts?.length;
  const doneKeys = new Set(loadSurveys().filter((s) => s.clusterId === c.id).map((s) => `${s.hut.hutNo}|${s.hut.hutFloor}`));
  const left = plots?.huts ? plots.huts.filter((h) => !doneKeys.has(`${h[0]}|${h[1]}`)) : [];
  const needle = hq.trim().toLowerCase();
  const shownHuts = left.filter((h) => !needle || `${h[0]} ${h[1]} ${h[2]}`.toLowerCase().includes(needle));
  const pick = (h) => set('hutNo', String(h[0])) || set('hutFloor', FLOORS.some((x) => x.v === h[1]) ? h[1] : f.hutFloor);

  const next = () => {
    const e = {};
    const hutNo = f.hutNo.trim();
    if (!hutNo) e.hutNo = t('errReq');
    else if (loadSurveys().some((s) => s.clusterId === c.id && s.hut.hutNo === hutNo
      && s.hut.hutFloor === f.hutFloor && s.id !== existing?.id)) e.hutNo = t('hutExists');
    if (!f.ownership.length) e.ownership = t('errReq');
    if (!f.hutUse) e.hutUse = t('errReq');
    if (!f.hutFloor) e.hutFloor = t('errReq');
    setErr(e);
    if (Object.keys(e).length) return nav.toast(t('errFix'));

    const base = existing || {
      id: Date.now().toString(36), clusterId: c.id, cluster: c, surveyor: user.username,
      status: 'draft', owner: newOwner(), docs: newDocs(), media: newMedia(),
    };
    try {
      const rec = saveSurvey({ ...base, hut: { ...f, hutNo } });
      nav.replaceAndGo(
        { name: 'cluster', params: { cluster: c, surveyId: rec.id } },
        { name: 'survey', params: { id: rec.id, tab: 0 } }
      );
    } catch {
      nav.toast(t('storageFull'));
    }
  };

  const ro = (label, value) => (
    <Row label={label}><input value={value} readOnly /></Row>
  );

  return (
    <Screen nav={nav} title={`${c.slum} · ${c.id}`} subtitle={t('doSurvey')} actions={<Actions onNext={next} onBack={nav.back} />}>
      <RoadLinks lat={c.lat} lng={c.lng} />
      {ro(t('slumName'), c.slum)}
      {ro(t('corpName'), c.corp)}
      {ro(t('wardName'), c.ward)}
      {ro(t('district'), c.district)}
      {ro(t('taluka'), c.taluka)}
      {ro(t('village'), c.village)}
      <Row label={t('schemeSubmitted')}>
        <Radio name="scheme" value={f.scheme} onChange={(v) => set('scheme', v)} options={yn} />
      </Row>
      <Row label={t('societyPlanned')}>
        <Radio name="society" value={f.society} onChange={(v) => set('society', v)} options={yn} />
      </Row>
      <hr />
      <h3 className="sub">{t('landOwnership')}<span className="req">*</span></h3>
      <div className="checks" role="radiogroup" aria-label={t('landOwnership')} data-err={err.ownership ? 1 : undefined}>
        {owners.map((o) => (
          <label key={o.v}>
            <input type="radio" name="ownership" checked={f.ownership[0] === o.v}
              onChange={() => set('ownership', [o.v])} />
            {L(o)}
          </label>
        ))}
      </div>
      {err.ownership && <div className="err">{err.ownership}</div>}
      <hr />
      <Row label={t('clusterNo')}><b className="static">{c.id}</b></Row>
      {picking ? (
        <>
          <Row label={t('hutNoSurvey')} req error={err.hutNo}>
            <b className="static">{f.hutNo ? `${f.hutNo} · ${f.hutFloor}` : t('hutPick')}</b>
          </Row>
          <p className="hint">{t('hutsLeft', { n: left.length, t: plots.huts.length })}</p>
          <input className="search" placeholder={t('hutSearch')} aria-label={t('hutSearch')} value={hq} onChange={(e) => setHq(e.target.value)} />
          <div className="hut-pick" role="listbox" aria-label={t('hutNoSurvey')}>
            {shownHuts.slice(0, 100).map((h) => {
              const on = String(h[0]) === f.hutNo && h[1] === f.hutFloor;
              return (
                <button type="button" key={`${h[0]}|${h[1]}`} role="option" aria-selected={on} className={on ? 'on' : ''} onClick={() => pick(h)}>
                  <b>{h[0]}</b><span>{h[1]} · {h[2]}{h[3] != null ? ` · ${h[3]} ${t('sqm')}` : ''}</span>
                </button>
              );
            })}
            {!shownHuts.length && <span className="muted">{t(left.length ? 'hutNone' : 'allDone')}</span>}
            {shownHuts.length > 100 && <span className="muted">{t('hutMore')}</span>}
          </div>
          <button type="button" className="link" onClick={() => { setManual(true); set('hutNo', ''); }}>{t('hutNotOnMap')}</button>
        </>
      ) : (
        <Row label={t('hutNoSurvey')} req error={err.hutNo}>
          <input value={f.hutNo} inputMode="numeric" maxLength={8} readOnly={!!existing && !!match}
            onChange={(e) => set('hutNo', e.target.value.replace(/[^0-9A-Za-z/-]/g, ''))} />
        </Row>
      )}
      {match && <p className="hint">{t('onMap')}: {[match[2], match[3] != null ? `${match[3]} ${t('sqm')}` : '', match[4]].filter(Boolean).join(' · ')}</p>}
      <Row label={t('hutUse')} req error={err.hutUse}>
        {picking || match ? <input readOnly value={L(HUT_USE.find((o) => o.v === f.hutUse) || { v: f.hutUse, en: f.hutUse })} /> : <Sel value={f.hutUse} onChange={(v) => set('hutUse', v)} options={HUT_USE} />}
      </Row>
      <Row label={t('hutFloor')} req error={err.hutFloor}>
        {picking || match ? <input readOnly value={f.hutFloor} /> : <Sel value={f.hutFloor} onChange={(v) => set('hutFloor', v)} options={FLOORS} />}
      </Row>
    </Screen>
  );
}
