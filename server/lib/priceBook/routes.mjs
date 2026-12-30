import * as Store from './store.mjs';
import * as Engine from './engine.mjs';
import { clearOrderPriceCache } from './orderPrice.mjs';
import * as TallyPL from './tallyPL.mjs';
import * as Catalogue from './catalogue.mjs';
import { registerProductMedia } from '../productMedia.mjs';
import { can as can_ } from '../permissions.mjs';
import { firmKeys } from '../companyProfileCore.mjs';

const fileOf = (body) => {
  if (!body?.base64) throw new Error('Choose an Excel file first.');
  const buf = Buffer.from(String(body.base64).replace(/^data:[^,]*,/, ''), 'base64');
  if (!buf.length) throw new Error('That file is empty.');
  if (buf.length < 4 || buf.readUInt32LE(0) !== 0x04034b50) throw new Error('That is not an .xlsx file. Save it from Excel as "Excel Workbook (.xlsx)".');
  return buf;
};
const by = (req) => req.user?.name || 'admin';

// The price book refuses a wrong input with a plain Error, so that is the caller's mistake (400), not a server fault.
const refuse = (e) => { if (e && e.constructor === Error && !e.status) e.status = 400; throw e; };

export function registerPriceBookRoutes(app, { wrap: outer, requirePerm }) {
  const wrap = (fn) => outer((req) => { try { return fn(req); } catch (e) { return refuse(e); } });
  const can = requirePerm('managePricing');
  const changed = (fn) => wrap((req) => { const out = fn(req); clearOrderPriceCache(); return out; });

  app.get('/api/price-book', can, wrap(() => Engine.getBook()));
  app.get('/api/price-book/catalogue', wrap((req) => Catalogue.catalogue({ orderRates: req.user?.role === 'Admin' || can_(req.user, 'createOrders') || can_(req.user, 'managePricing') })));
  registerProductMedia(app, { wrap }); 
  app.post('/api/price-book/photo/:id', can, wrap((req) => Catalogue.savePhoto(Number(req.params.id), req.body?.dataUrl, { by: by(req) })));
  app.post('/api/price-book/photo/:id/remove', can, wrap((req) => Catalogue.removePhoto(Number(req.params.id))));
  app.post('/api/price-book/edits', can, changed((req) => Store.applyEdits(req.body.edits || [], { by: by(req), label: req.body.label || 'Edited prices' })));
  app.post('/api/price-book/products', can, changed((req) => Store.addProducts(req.body.rows || [{ name: 'New product' }], { by: by(req), afterId: req.body.afterId })));
  app.post('/api/price-book/products/from-tally', can, changed((req) => Engine.addFromTally({ by: by(req) })));
  app.post('/api/price-book/products/remove', can, changed((req) => Store.removeProducts(req.body.ids || [], { by: by(req) })));

  app.post('/api/price-book/lists', can, changed((req) => ({ ok: true, list: Store.saveList(req.body, { by: by(req) }) })));
  app.post('/api/price-book/lists/:id/remove', can, changed((req) => Store.archiveList(Number(req.params.id), { by: by(req) })));
  app.post('/api/price-book/lists/:id/move', can, changed((req) => { Store.moveList(Number(req.params.id), req.body.sortNo); return { ok: true }; }));
  app.post('/api/price-book/orders-list', can, changed((req) => { Store.setSetting('ordersUseList', req.body.listId ? Number(req.body.listId) : null); return { ok: true }; }));

  app.post('/api/price-book/columns', can, changed((req) => ({ ok: true, id: Store.addColumn(req.body, { by: by(req) }) })));
  app.post('/api/price-book/columns/:id/rename', can, changed((req) => { Store.renameColumn(Number(req.params.id), req.body.label); return { ok: true }; }));
  app.post('/api/price-book/columns/:id/remove', can, changed((req) => { Store.archiveColumn(Number(req.params.id), { by: by(req) }); return { ok: true }; }));

  app.get('/api/price-book/history', can, wrap((req) => ({ rows: Store.listHistory({ productId: req.query.productId ? Number(req.query.productId) : undefined }) })));
  app.get('/api/price-book/history/:batch', can, wrap((req) => ({ rows: Store.batchDetail(req.params.batch) })));
  app.post('/api/price-book/undo', can, changed((req) => Store.undoBatch(String(req.body.batch || ''), { by: by(req), newer: String(req.body.newer || '') })));

  app.post('/api/price-book/import/preview', can, wrap((req) => Engine.previewImport(fileOf(req.body), { mode: req.body.mode, sheets: req.body.sheets, skipBlocks: req.body.skipBlocks, overrides: req.body.overrides })));
  app.post('/api/price-book/import', can, changed((req) => {
    const out = Engine.applyImport(fileOf(req.body), { mode: req.body.mode, sheets: req.body.sheets, skipBlocks: req.body.skipBlocks, overrides: req.body.overrides, filename: req.body.filename, by: by(req) });
    try { out.links = Engine.autoLink(); } catch (e) { out.links = { ok: false, error: String(e.message || e) }; }
    return out;
  }));
  app.get('/api/price-book/imports', can, wrap(() => ({ rows: Store.listImports() })));

  app.get('/api/price-book/links', can, wrap(() => Engine.linkReport()));
  app.post('/api/price-book/links/auto', can, changed(() => Engine.autoLink()));
  app.post('/api/price-book/links', can, changed((req) => Store.setLink(req.body, { by: by(req) })));
  app.get('/api/price-book/tally-items', can, wrap((req) => ({ rows: Engine.searchTallyItems(String(req.query.q || '')) })));
  app.post('/api/price-book/books', can, wrap((req) => { Store.setSetting('companies', Array.isArray(req.body.companies) ? req.body.companies : null); return { ok: true }; }));
  app.post('/api/price-book/inter-company', can, wrap((req) => { Store.setSetting('interCompanyParties', Array.isArray(req.body.parties) ? req.body.parties : []); return { ok: true }; }));

  app.get('/api/price-book/levers', can, wrap((req) => Engine.marginLevers({ from: req.query.from, to: req.query.to, firm: req.query.firm || 'all', targetMargin: req.query.target ? Number(req.query.target) : undefined })));
  app.post('/api/price-book/target-margin', can, wrap((req) => { const n = Number(req.body.target); if (!(n > 0 && n < 90)) throw new Error('A target margin between 1 and 90%.'); Store.setSetting('targetMargin', n); return { ok: true }; }));
  app.get('/api/price-book/purchase-check', can, wrap((req) => Engine.purchaseCheck({ from: req.query.from, to: req.query.to, firm: req.query.firm || 'all' })));
  app.get('/api/price-book/tally-margins', can, wrap((req) => { const { used, loading } = Engine.booksInUse(); return { ...TallyPL.tallyMargins({ used, until: Engine.bookUntil(used), firm: req.query.firm || 'all' }), loading }; }));
  app.get('/api/price-book/margins', can, wrap((req) => Engine.margins({ from: req.query.from, to: req.query.to, firm: req.query.firm || 'all', listId: req.query.listId, traded: req.query.traded === '1', brand: req.query.brand ? String(req.query.brand) : null, drill: req.query.drillBy ? { by: String(req.query.drillBy), key: String(req.query.drillKey ?? '') } : null })));
  app.get('/api/price-book/running-costs', can, async (req, res) => {
   try {
    const { tallyAnalysis } = await import('../expenses/routes.mjs');
    const d = (x) => String(x || '').replace(/-/g, '');
    const out = {};
    for (const f of [null, ...firmKeys()]) {
      const t = await tallyAnalysis({ from: d(req.query.from), to: d(req.query.to), firm: f });
      out[f || 'all'] = { pct: t.company?.pct ?? null, expense: t.company?.expense ?? null, sales: t.company?.sales ?? null };
    }
    res.json({ ok: true, firms: out });
   } catch (e) { if (!e?.status) console.error(e); res.status(e?.status || 500).json({ ok: false, error: String(e?.message || e) }); }
  });
}
