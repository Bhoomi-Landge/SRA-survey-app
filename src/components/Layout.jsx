import { useContext } from 'react';
import { useT, LANGS } from '../i18n';
import { UserCtx } from '../session';
import {
  Logo, IcHome, IcSurvey, IcMap, IcSync, IcSiren, IcBot, IcChevL, IcUser, IcUsers, IcChart, IcPin, IcDoc, IcVendor,
} from './icons';

export const APP_NAME = 'Slum Rehabilitation Authority';

const TABS = [
  ['home', 'nav_home', IcHome],
  ['clusters', 'nav_survey', IcSurvey],
  ['map', 'nav_map', IcMap],
  ['sync', 'nav_sync', IcSync],
  ['alert', 'nav_alert', IcSiren],
  ['assistant', 'nav_assistant', IcBot],
];

const ADMIN_TABS = [
  ['adminHome', 'a_dashboard', IcHome],
  ['adminSurveys', 'a_review', IcSurvey],
  ['adminReports', 'a_reports', IcChart],
  ['adminUsers', 'a_users', IcUsers],
  ['adminVendors', 'a_vendors', IcVendor],
  ['adminClusters', 'clusters', IcPin],
  ['adminMap', 'nav_map', IcMap],
];

const VENDOR_TABS = [
  ['adminHome', 'a_dashboard', IcHome],
  ['adminSurveys', 'a_review', IcSurvey],
  ['adminReports', 'a_reports', IcChart],
  ['adminUsers', 'a_mySurveyors', IcUsers],
  ['adminVendors', 'a_myVendor', IcVendor],
  ['adminMap', 'nav_map', IcMap],
];

// Page frame: header (title + language), scrolling body, optional action bar and navigation.
// tab   - active surveyor bottom tab; admin - active admin section (wide layout with a side menu)
// flush - body has no padding/card (used by the map)
// plain - body is not wrapped in a white card (dashboards build their own cards)
// bare  - no header at all (the screen is clear from the bottom tab)
// onAvatar - makes the avatar and name a button (opens the side menu); onBack shows a back arrow instead of the logo
// overlay  - drawn above the whole screen (side menu)
export function Screen({
  nav, title, subtitle, avatar, right, tabs, actions, children, scrollKey, plain, flush, tab, admin, wide,
  bare, onAvatar, overlay, onBack,
}) {
  const { t, lang, setLang } = useT();
  const me = useContext(UserCtx);
  const items = admin ? (me?.role === 'vendor' ? VENDOR_TABS : ADMIN_TABS) : tab ? TABS : null;
  const active = admin || tab;
  return (
    <div className={`app${admin || wide ? ' wide' : ''}`}>
      {!bare && <header className="hdr">
        {onBack ? <button className="icon-btn" aria-label={t('back')} onClick={onBack}><IcChevL /></button>
          : onAvatar ? <button className="avatar" aria-label={t('menu')} onClick={onAvatar}>{avatar}</button>
          : avatar ? <span className="avatar">{avatar}</span> : <Logo size={30} />}
        <div className="hdr-text" onClick={onAvatar}>
          <span className="hdr-title">{title || APP_NAME}</span>
          {subtitle && <span className="hdr-sub">{subtitle}</span>}
        </div>
        {right}
        {admin && nav && (
          <button className="icon-btn" aria-label={t('profile')} title={t('profile')} onClick={() => nav.go('profile')}>
            <IcUser />
          </button>
        )}
      </header>}
      {tabs}
      <main className={`main${flush ? ' flush' : ''}`} key={scrollKey}>
        {flush ? children : <div className={plain ? 'card plain' : 'card'}>{children}</div>}
      </main>
      {actions}
      {items && nav && (
        <nav className={admin ? 'bnav anav' : 'bnav'}>
          {items.map(([name, label, Icon]) => (
            <button key={name} className={active === name ? 'on' : ''} aria-current={active === name ? 'page' : undefined}
              onClick={() => nav.tab(name)}>
              <Icon />
              <span>{t(label)}</span>
            </button>
          ))}
          {admin && (
            <select className="nav-lang" aria-label={t('language')} value={lang} onChange={(e) => setLang(e.target.value)}>
              {LANGS.map((l) => <option key={l.code} value={l.code}>{l.label}</option>)}
            </select>
          )}
        </nav>
      )}
      {overlay}
    </div>
  );
}

export function Actions({ onNext, onBack, nextLabel }) {
  const { t } = useT();
  return (
    <div className="actions">
      <button className="btn ghost" onClick={onBack}>{t('back')}</button>
      <button className="btn" onClick={onNext}>{nextLabel || t('saveNext')}</button>
    </div>
  );
}
