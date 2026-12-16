// Dropdown / checkbox option lists. { v: stored value, en, mr }

export const OWNERSHIP = [
  { v: 'state', en: 'State Government', mr: 'राज्य शासन' },
  { v: 'central', en: 'Central Govt. / Central Govt. undertaking', mr: 'केंद्र शासन/केंद्र शासन उपक्रम' },
  { v: 'municipal', en: 'Municipal Council / Corporation', mr: 'नगरपालिका/महानगरपालिका' },
  { v: 'mhada', en: 'MHADA', mr: 'म्हाडा' },
  { v: 'private', en: 'Private', mr: 'खाजगी' },
  { v: 'board', en: 'State Govt. board / corporation / authority etc.', mr: 'राज्य शासकिय मंडळ/महामंडळ प्राधिकरण इत्यादी' },
];

export const HUT_USE = [
  { v: 'res', en: 'Residential', mr: 'निवासी' },
  { v: 'ind', en: 'Industrial', mr: 'औद्योगिक' },
  { v: 'social', en: 'Religious / Social', mr: 'धार्मिक / सामाजिक' },
  { v: 'other', en: 'Other', mr: 'इतर' },
];

// Ground floor, then ground plus upper floors, up to G+5.
const FLOOR_LIST = ['G', 'G+1', 'G+2', 'G+3', 'G+4', 'G+5'].map((v) => ({ v, en: v, mr: v }));
export const FLOORS = FLOOR_LIST;
export const OWNED_FLOORS = FLOOR_LIST;
export const INFORMANT = [
  { v: 'self', en: 'Self', mr: 'स्वतः' },
  { v: 'family', en: 'Family member', mr: 'कुटुंबातील सदस्य' },
  { v: 'neighbour', en: 'Neighbour', mr: 'शेजारी' },
  { v: 'other', en: 'Other', mr: 'इतर' },
];

// The six accepted proof documents.
const COMMON_DOCS = [
  { v: 'aadhaar', en: 'Aadhar Card', mr: 'आधार कार्ड' },
  { v: 'voterid', en: 'Election Card (Voter ID)', mr: 'निवडणूक ओळखपत्र' },
  { v: 'tax', en: 'Tax Pavti (Tax Receipt)', mr: 'कर पावती' },
  { v: 'ghumasta', en: 'Ghumasta (Shop & Establishment Licence)', mr: 'गुमास्ता परवाना' },
  { v: 'death', en: 'Death Certificate', mr: 'मृत्यू प्रमाणपत्र' },
  { v: 'electricity', en: 'Light Bill (Electricity Bill)', mr: 'वीज बिल' },
];

// Both statement lists offer exactly these seven documents.
export const PRE2000_DOCS = COMMON_DOCS;
export const CURRENT_DOCS = COMMON_DOCS;
