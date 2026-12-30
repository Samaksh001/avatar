import { firmKeys, ownBrandName } from '../companyProfileCore.mjs';
import { placeShop } from './engine.mjs';
import { isAvatarItem } from '../util.mjs';

const fresh = () => ({ men: new Map(), byFirm: {}, byMonth: {}, byFirmMonth: {}, total: 0 });
const bump = (map, k, extra, l) => { let o = map.get(k); if (!o) map.set(k, o = { key: k, ...extra, sales: 0, coveredSales: 0, profit: 0 }); o.sales += l.value; if (l.cost != null) { o.coveredSales += l.value; o.profit += l.value - l.cost; } return o; };
const fin = (o) => ({ ...o, sales: Math.round(o.sales), coveredSales: Math.round(o.coveredSales), profit: Math.round(o.profit), marginPct: o.coveredSales > 0 ? Math.round((o.profit / o.coveredSales) * 1000) / 10 : null });

export function factsCollector({ from, to, teams = [], townOf = () => null, firmOf = (b) => b, firms = firmKeys() } = {}) {
  const acc = { '': fresh() };
  for (const f of firms) if (f) acc[f] = fresh();
  const add = (A, l, firm, month, avatar, town, at) => {
    A.total += l.value; A.byFirm[firm] = (A.byFirm[firm] || 0) + l.value;
    if (month) { A.byMonth[month] = (A.byMonth[month] || 0) + l.value; const fm = (A.byFirmMonth[firm] ||= {}); fm[month] = (fm[month] || 0) + l.value; }
    let m = A.men.get(at.name);
    if (!m) A.men.set(at.name, m = { name: at.name, team: at.team, sales: 0, avatarSales: 0, coveredSales: 0, profit: 0, firms: new Map(), towns: new Map(), brands: new Map(), months: new Map(), parties: new Set() });
    m.parties.add(`${firm}|${l.party}`);
    { const mo = m.months.get(month) || { sales: 0, avatarSales: 0 }; mo.sales += l.value; m.months.set(month, mo); }
    m.sales += l.value; if (avatar) { m.avatarSales += l.value; m.months.get(month).avatarSales += l.value; }
    if (l.cost != null) { m.coveredSales += l.value; m.profit += l.value - l.cost; }
    bump(m.firms, firm, {}, l);
    bump(m.towns, town, { parties: new Set() }, l).parties.add(l.party);
    bump(m.brands, avatar ? ownBrandName() : l.brand || '(no brand)', { avatar }, l);
  };
  const onLine = (l) => {
    const firm = firmOf(l.book);
    const month = String(l.date || '').slice(0, 6);
    const avatar = l.avatar ?? isAvatarItem({ rootStockGroup: l.brand, name: l.item }); 
    const town = townOf(l.book, l.party) || '(town not known)';
    const at = placeShop(l.path, l.salesman, teams);
    add(acc[''], l, firm, month, avatar, town, at);
    if (acc[firm]) add(acc[firm], l, firm, month, avatar, town, at);
  };
  const build = (firm, { books = [], loading = [] } = {}) => {
    const A = acc[firm || ''] || fresh();
    return {
      from, to, total: Math.round(A.total), byFirm: Object.fromEntries(Object.entries(A.byFirm).map(([k, v]) => [k, Math.round(v)])),
      byMonth: Object.fromEntries(Object.entries(A.byMonth).sort().map(([k, v]) => [k, Math.round(v)])),
      byFirmMonth: Object.fromEntries(Object.entries(A.byFirmMonth).map(([f, mo]) => [f, Object.fromEntries(Object.entries(mo).sort().map(([k, v]) => [k, Math.round(v)]))])),
      books, loading,
      salesmen: [...A.men.values()].map((m) => ({
        name: m.name, team: m.team, shops: m.parties.size, sales: Math.round(m.sales),
        byMonth: Object.fromEntries([...m.months].sort().map(([k, v]) => [k, { sales: Math.round(v.sales), avatarSales: Math.round(v.avatarSales) }])), avatarSales: Math.round(m.avatarSales), coveredSales: Math.round(m.coveredSales), profit: Math.round(m.profit),
        byFirm: Object.fromEntries([...m.firms.values()].map((f) => [f.key, Math.round(f.sales)])),
        byTown: [...m.towns.values()].map(({ parties, ...t }) => ({ ...fin(t), shops: parties.size })).sort((a, b) => b.sales - a.sales).slice(0, 40),
        byBrand: [...m.brands.values()].map(fin).sort((a, b) => (b.avatar - a.avatar) || b.sales - a.sales),
      })).sort((a, b) => b.sales - a.sales),
    };
  };
  return { onLine, build, firms: Object.keys(acc) };
}
