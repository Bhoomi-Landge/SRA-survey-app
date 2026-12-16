const S = (p) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7"
    strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" {...p} />
);

export const IcSurvey = () => (
  <S><rect x="4" y="3" width="16" height="18" rx="2" /><path d="M7 8l1 1 2-2M7 12.5l1 1 2-2M7 17l1 1 2-2M13 8h4M13 12.5h4M13 17h4" /></S>
);
export const IcDoc = () => (
  <S><rect x="5" y="3" width="14" height="18" rx="1.5" /><path d="M8 8h1M8 12h1M8 16h1M12 8h4M12 12h4M12 16h4" /></S>
);
export const IcResurvey = () => (
  <S><path d="M18 11V6l-3-3H6v17h4" /><path d="M9 8h5M9 12h2" /><circle cx="15.5" cy="15.5" r="4" /><path d="M18.5 18.5L21 21M14 14l3 3M17 14l-3 3" /></S>
);
export const IcUpload = () => (
  <S><path d="M6 3h8l4 4v14H6z" /><path d="M14 3v4h4M12 18v-7M9 13.5l3-3 3 3" /></S>
);
export const IcCamera = () => (
  <S><path d="M4 8h3l1.5-2h7L17 8h3v11H4z" /><circle cx="12" cy="13" r="3.2" /></S>
);
export const IcFile = () => (
  <S><path d="M6 3h8l4 4v14H6z" /><path d="M14 3v4h4M9 12h6M9 15h6M9 18h4" /></S>
);
export const IcVideo = () => (
  <S><rect x="3" y="6" width="13" height="12" rx="2" /><path d="M16 10l5-3v10l-5-3" /></S>
);
export const IcHome = () => (
  <S><path d="M4 11l8-7 8 7v9h-5v-6H9v6H4z" /></S>
);
export const IcMap = () => (
  <S><path d="M3 6l6-2 6 2 6-2v14l-6 2-6-2-6 2zM9 4v14M15 6v14" /></S>
);
export const IcSync = () => (
  <S><path d="M12 15V4M8 8l4-4 4 4M5 14v5h14v-5" /></S>
);
export const IcSiren = () => (
  <S><path d="M7 18v-5a5 5 0 0110 0v5M5 21h14M5 18h14M12 3v2M4.5 6.5L6 8M19.5 6.5L18 8" /></S>
);
export const IcBot = () => (
  <S><rect x="4" y="8" width="16" height="11" rx="3" /><path d="M12 8V5M9 13v1.5M15 13v1.5M2 13v2M22 13v2" /><circle cx="12" cy="4" r="1" /></S>
);
export const IcLogout = () => (
  <S><path d="M10 4H5v16h5M15 8l4 4-4 4M19 12H9" /></S>
);
export const IcDownload = () => (
  <S><path d="M12 4v11M8 11l4 4 4-4M5 19h14" /></S>
);
export const IcSend = () => (
  <S><path d="M21 3L10 14M21 3l-7 18-4-7-7-4z" /></S>
);
export const IcPin = () => (
  <S><path d="M12 21s7-6.2 7-11a7 7 0 10-14 0c0 4.800 7 11 7 11z" /><circle cx="12" cy="10" r="2.5" /></S>
);
export const IcChevL = () => <S><path d="M15 5l-7 7 7 7" /></S>;
export const IcChevR = () => <S><path d="M9 5l7 7-7 7" /></S>;
export const IcWarn = () => (
  <S><path d="M12 3l10 18H2zM12 10v5M12 18v.5" /></S>
);
export const IcPhone = () => (
  <S><path d="M5 3h4l2 5-2.500 1.500a11 11 0 006 6L16 13l5 2v4a2 2 0 01-2 2A16 16 0 013 5a2 2 0 012-2z" /></S>
);
export const IcUser = () => (
  <S><circle cx="12" cy="8" r="4" /><path d="M4 21a8 8 0 0116 0" /></S>
);
export const IcUsers = () => (
  <S><circle cx="9" cy="8" r="3.5" /><path d="M2 20a7 7 0 0114 0M16 4.500a3.500 3.500 0 010 7M18 14a6 6 0 014 6" /></S>
);
export const IcVendor = () => (
  <S><rect x="3" y="8" width="18" height="12" rx="2" /><path d="M9 8V6a2 2 0 012-2h2a2 2 0 012 2v2M3 13h18" /></S>
);
export const IcChart = () => (
  <S><path d="M4 20V10M10 20V4M16 20v-8M22 20H2" /></S>
);
export const IcPlus =() => <S><path d="M12 5v14M5 12h14" /></S>;

const tri = (cx, y, fill) => (
  <polygon key={`${cx}-${y}`} points={`${cx},${y} ${cx - 9},${y + 16} ${cx + 9},${y + 16}`} fill={fill} />
);
export const Logo = ({ size = 34 }) => (
  <svg viewBox="0 0 60 52" width={size} height={(size * 52) / 60} aria-hidden="true">
    {tri(30, 0, '#e53935')}
    {tri(21, 17, '#e53935')}
    {tri(39, 17, '#e53935')}
    {tri(12, 34, '#27358f')}
    {tri(30, 34, '#27358f')}
    {tri(48, 34, '#27358f')}
  </svg>
);
