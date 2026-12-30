const pad2 = (n) => String(n).padStart(2, '0');
const toYmd = (d) => `${d.getFullYear()}${pad2(d.getMonth() + 1)}${pad2(d.getDate())}`;
const startOfMonth = (d) => new Date(d.getFullYear(), d.getMonth(), 1);
const endOfMonth = (d) => new Date(d.getFullYear(), d.getMonth() + 1, 0);
const startOfQuarter = (d) => new Date(d.getFullYear(), Math.floor(d.getMonth() / 3) * 3, 1);
const endOfQuarter = (d) => new Date(d.getFullYear(), Math.floor(d.getMonth() / 3) * 3 + 3, 0);
const addDays = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
const addMonths = (d, n) => new Date(d.getFullYear(), d.getMonth() + n, d.getDate());
const fyStart = (d) => new Date(d.getMonth() >= 3 ? d.getFullYear() : d.getFullYear() - 1, 3, 1);

export const TIME_MODES = [
  'thisMonth', 'lastMonth', 'thisQuarter', 'lastQuarter', 'thisFY', 'lastFY', 'custom',
  'mtd', 'qtd', 'ytd', 'rolling30', 'rolling90', 'rolling180', 'rolling365',
];

export function resolveTimeMode(mode, custom, today = new Date()) {
  const r = (a, b) => ({ from: toYmd(a), to: toYmd(b) });
  switch (mode) {
    case 'thisMonth': return r(startOfMonth(today), endOfMonth(today));
    case 'lastMonth': { const m = addMonths(today, -1); return r(startOfMonth(m), endOfMonth(m)); }
    case 'thisQuarter': return r(startOfQuarter(today), endOfQuarter(today));
    case 'lastQuarter': { const q = addMonths(today, -3); return r(startOfQuarter(q), endOfQuarter(q)); }
    case 'thisFY': { const s = fyStart(today); return r(s, new Date(s.getFullYear() + 1, 2, 31)); }
    case 'lastFY': { const s = fyStart(addMonths(today, -12)); return r(s, new Date(s.getFullYear() + 1, 2, 31)); }
    case 'mtd': return r(startOfMonth(today), today);
    case 'qtd': return r(startOfQuarter(today), today);
    case 'ytd': return r(fyStart(today), today);
    case 'rolling30': return r(addDays(today, -30), today);
    case 'rolling90': return r(addDays(today, -90), today);
    case 'rolling180': return r(addDays(today, -180), today);
    case 'rolling365': return r(addDays(today, -365), today);
    case 'custom': return custom && custom.from && custom.to ? { from: custom.from.replace(/-/g, ''), to: custom.to.replace(/-/g, '') } : null;
    default: return null;
  }
}
export const TIME_MODE_LABELS = {
  thisMonth: 'This Month', lastMonth: 'Last Month', thisQuarter: 'This Quarter', lastQuarter: 'Last Quarter',
  thisFY: 'This Financial Year', lastFY: 'Last Financial Year', custom: 'Custom Range',
  mtd: 'MTD', qtd: 'QTD', ytd: 'YTD', rolling30: 'Rolling 30 Days', rolling90: 'Rolling 90 Days',
  rolling180: 'Rolling 180 Days', rolling365: 'Rolling 365 Days',
};
