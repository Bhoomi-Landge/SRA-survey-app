import { useEffect, useMemo, useRef, useState } from 'react';
import { LangCtx, makeT } from './i18n';
import { api } from './api';
import { setStorageUser, syncNow } from './storage';
import Login from './screens/Login';
import Home from './screens/Home';
import ClusterList from './screens/ClusterList';
import ClusterDetails from './screens/ClusterDetails';
import Survey from './screens/Survey';
import MapScreen from './screens/MapScreen';
import Sync from './screens/Sync';
import Alert from './screens/Alert';
import Assistant from './screens/Assistant';
import Profile from './screens/Profile';
import MyReport from './screens/MyReport';
import { AdminHome, AdminReports, AdminMap } from './admin/AdminOverview';
import { AdminSurveys, AdminSurveyDetail } from './admin/AdminSurveys';
import { AdminUsers, AdminClusters } from './admin/AdminManage';
import { AdminVendors, AdminVendor, AdminInvoice, VendorSelf } from './admin/AdminVendors';
import { UserCtx } from './session';

// Which screens each role may open. The server enforces the same split on the data.
const SCREENS = {
  surveyor: {
    home: Home, clusters: ClusterList, map: MapScreen, sync: Sync, alert: Alert, assistant: Assistant,
    cluster: ClusterDetails, survey: Survey, profile: Profile, myReport: MyReport,
  },
  admin: {
    adminHome: AdminHome, adminSurveys: AdminSurveys, adminSurvey: AdminSurveyDetail, adminReports: AdminReports,
    adminUsers: AdminUsers, adminClusters: AdminClusters, adminMap: AdminMap,
    adminVendors: AdminVendors, adminVendor: AdminVendor, adminInvoice: AdminInvoice,
    profile: Profile,
  },
  // A vendor admin: read-only views of their own vendor's work only. The server holds the same line.
  vendor: {
    adminHome: AdminHome, adminSurveys: AdminSurveys, adminSurvey: AdminSurveyDetail, adminReports: AdminReports,
    adminMap: AdminMap, adminUsers: AdminUsers, adminVendors: VendorSelf, adminInvoice: AdminInvoice, profile: Profile,
  },
};
const rootOf = (u) => [{ name: u && u.role !== 'surveyor' ? 'adminHome' : 'home' }];

export default function App() {
  const [lang, setLang] = useState(() => localStorage.getItem('sra_lang2') || 'en');
  const [user, setUserState] = useState(() => JSON.parse(localStorage.getItem('sra_user') || 'null'));
  const [stack, setStack] = useState(() => rootOf(user));
  const [toast, setToast] = useState('');
  const [version, setVersion] = useState(0); // bumped when fresh data arrives, to redraw the open tab
  const stackRef = useRef(stack);
  stackRef.current = stack;

  if (user) setStorageUser(`${user.username}#${user.id}`);

  const setUser = (u) => {
    if (u) localStorage.setItem('sra_user', JSON.stringify(u));
    else localStorage.removeItem('sra_user');
    setUserState(u);
  };

  // Pull clusters in the background; redraw only if no form is open.
  const backgroundSync = (u) => {
    if (u.role !== 'surveyor') return;
    setStorageUser(`${u.username}#${u.id}`);
    syncNow().then(() => { if (stackRef.current.length === 1) setVersion((v) => v + 1); }).catch(() => {});
  };

  useEffect(() => {
    localStorage.setItem('sra_lang2', lang);
    document.documentElement.lang = lang;
  }, [lang]);

  useEffect(() => {
    // The saved login lets the app open offline; when online, confirm it is still valid.
    if (user) api.get('/api/me').then((u) => { setUser(u); backgroundSync(u); }).catch(() => {});
    const expired = () => { setUser(null); setStack(rootOf(null)); };
    window.addEventListener('sra-unauth', expired);
    return () => window.removeEventListener('sra-unauth', expired);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!toast) return;
    const id = setTimeout(() => setToast(''), 2800);
    return () => clearTimeout(id);
  }, [toast]);

  const i18n = useMemo(() => makeT(lang, setLang), [lang]);

  const nav = useMemo(() => ({
    go: (name, params) => setStack((s) => [...s, { name, params }]),
    back: () => setStack((s) => (s.length > 1 ? s.slice(0, -1) : s)),
    tab: (name, params) => setStack([{ name, params }]),
    home: () => setStack((s) => [s[0]]),
    // Replace the current screen's params, then open another screen on top of it.
    replaceAndGo: (current, next) => setStack((s) => [...s.slice(0, -1), current, next]),
    toast: setToast,
    setUser,
    logout: () => {
      api.post('/api/logout').catch(() => {});
      setUser(null);
      setStack(rootOf(null));
    },
  }), []);

  const login = (u) => {
    setUser(u);
    setStack(rootOf(u));
    backgroundSync(u);
  };

  const top = stack[stack.length - 1];
  const Current = user && (SCREENS[user.role][top.name] || SCREENS[user.role][rootOf(user)[0].name]);

  return (
    <LangCtx.Provider value={i18n}>
      <UserCtx.Provider value={user}>
      {user ? (
        <Current key={`${stack.length}${top.name}${version}`} nav={nav} params={top.params || {}} user={user} />
      ) : (
        <Login onLogin={login} />
      )}
      {toast && <div className="toast" role="status">{toast}</div>}
      </UserCtx.Provider>
    </LangCtx.Provider>
  );
}
