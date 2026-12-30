import * as Scheme from './engine.mjs';
import * as SchemeExcel from './excel.mjs';
import * as Perm from '../permissions.mjs';
import * as Assignment from '../retailerAssignment.mjs';
import { getWarehouse } from '../warehouseRuntime.mjs';
import { normName } from '../util.mjs';

function phoneOf(book, party) {
  if (!book) return '';
  try { const l = getWarehouse(book)?.ledgers?.get(normName(party)); return String(l?.mobile || l?.phone || ''); } catch { return ''; }
}

const SALES_ROLES = ['Admin', 'Salesman', 'Senior Salesman'];
function requireSalesRole(req, res, next) {
  if (!req.user) return res.status(401).json({ error: 'Not authenticated' });
  if (!SALES_ROLES.includes(req.user.role)) return res.status(403).json({ error: 'Not permitted' });
  next();
}
export function salesmanSchemeView(report, user) {
  const visibleIds = user ? Perm.visibleSalesmanUserIds(user) : [];
  const top = Assignment.filterRowsBySalesmanScope(report.top || [], visibleIds)
    .filter((r) => !user || Perm.canViewFirm(user, r.firm) || (r.book && Perm.canViewFirm(user, r.book)));
  const s = report.settings || {};
  return {
    ok: true, month: report.month, firm: report.firm, elapsedPct: report.elapsedPct,
    lastYearMonth: report.lastYearMonth, baseMonths: report.baseMonths,
    settings: { topN: s.topN, growthPct: s.growthPct, baseMode: s.baseMode, baseMonths: s.baseMonths },
    loading: report.loading || [],
    shops: top.map((r) => ({
      rank: r.rank, firm: r.firm, party: r.party, salesman: r.salesman, book: r.book || '', phone: phoneOf(r.book, r.party),
      usual: r.usual, basis: r.basis, target: r.target, sales: r.sales, growthPct: r.growthPct,
      growthTarget: r.growthTarget, toGo: r.toGo, qualified: r.qualified, onPace: r.onPace, newShop: r.newShop,
      bonus: r.bonus, bonusIfMet: r.bonusIfMet, months: r.months, lastYear: r.lastYear,
    })),
    totals: {
      shops: top.length, qualified: top.filter((r) => r.qualified).length,
      onPace: top.filter((r) => r.onPace).length, toGo: top.reduce((n, r) => n + (r.qualified ? 0 : r.toGo || 0), 0),
    },
  };
}

const by = (req) => req.user?.name || 'admin';
const send = (fn) => async (req, res) => {
  try { res.json(await fn(req)); }
  catch (e) { if (!e?.status) console.error(e); res.status(e?.status || 500).json({ ok: false, error: String(e?.message || e) }); }
};

export function registerDistributionSchemeRoutes(app, { requirePerm }) {
  const perm = requirePerm('managePricing');
  app.get('/api/distribution-scheme/mine', requireSalesRole, send((req) => salesmanSchemeView(
    Scheme.schemeReport({ month: req.query.month, firm: req.query.which || 'all' }), req.user,
  )));
  app.get('/api/distribution-scheme', perm, send((req) => Scheme.schemeReport({
    month: req.query.month, firm: req.query.firm || 'all', refresh: req.query.refresh === '1',
  })));
  app.put('/api/distribution-scheme/settings', perm, send((req) => {
    const settings = Scheme.saveSettings(req.body || {});
    Scheme.clearCache();
    return { ok: true, settings };
  }));
  app.put('/api/distribution-scheme/override', perm, send((req) => {
    const b = req.body || {};
    const custom = Scheme.setOverride(String(b.month || ''), b.firm, b.party, b);
    Scheme.clearCache();
    return { ok: true, custom };
  }));
  app.get('/api/distribution-scheme/export.xlsx', perm, async (req, res) => {
    try {
      const { buffer, name } = await SchemeExcel.exportWorkbook({ month: req.query.month, firm: req.query.firm || 'all' });
      res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      res.setHeader('Content-Disposition', `attachment; filename="${name.replace(/[^\w .-]/g, '')}"`);
      res.send(buffer);
    } catch (e) { console.error(e); res.status(e?.status || 500).json({ ok: false, error: String(e?.message || e) }); }
  });
  app.post('/api/distribution-scheme/import', perm, send(async (req) => {
    const b64 = req.body?.base64;
    if (!b64) throw Object.assign(new Error('Choose the Excel file (.xlsx) first.'), { status: 400 });
    const buf = Buffer.from(String(b64).replace(/^data:[^,]*,/, ''), 'base64');
    if (buf.length < 4 || buf.readUInt32LE(0) !== 0x04034b50) throw Object.assign(new Error('That is not an .xlsx file. Save it from Excel as "Excel Workbook (.xlsx)".'), { status: 400 });
    return SchemeExcel.importWorkbook(buf, { by: by(req) });
  }));
  app.post('/api/distribution-scheme/fill-from-sheet', perm, send((req) => {
    const b64 = req.body?.base64;
    if (!b64) throw Object.assign(new Error('Choose the price sheet (.xlsx) first.'), { status: 400 });
    const buf = Buffer.from(String(b64).replace(/^data:[^,]*,/, ''), 'base64');
    if (buf.length < 4 || buf.readUInt32LE(0) !== 0x04034b50) throw Object.assign(new Error('That is not an .xlsx file. Save it from Excel as "Excel Workbook (.xlsx)".'), { status: 400 });
    return Scheme.fillFromWorkbook(buf, { by: by(req) });
  }));
}
