import * as Books from './accountsBooks.mjs';
import { hsnIsReading, hsnKnown, readHsnFromBills, readHsnInBackground } from './hsnFromBills.mjs';
import { interCompanyTest } from './priceBook/firms.mjs';
import { readRange } from './requestInput.mjs';

/** GST of every company, side by side. Each company files its own return, so they are never added up. */
const gstAll = (whs, o) => ({ companies: whs.map((wh) => { const g = Books.gstSummary(wh, o); return { key: wh.key, firm: wh.name, outTaxable: g.output.taxable, output: g.output.tax, input: g.input.tax, net: g.net.tax }; }) });
function ownFirmTest() {
  try { return interCompanyTest(); } catch { return () => false; }
}

export function mountAccountsRoutes(app, { requireRole, resolveWarehouses }) {
  const gate = requireRole('Accountant');
  // One company's figures in full; with more than one company, `all` holds every company side by side.
  const perBook = (fn, allOf = null) => (req, res) => {
    try {
      const range = readRange(req.query);
      const whs = [...resolveWarehouses(req.query.firm || '__combined__')]
        .sort((a, b) => String(b.voucherMaxDate || '').localeCompare(String(a.voucherMaxDate || '')) || String(a.name).localeCompare(String(b.name)));
      if (!whs.length) return res.status(404).json({ error: 'No company books are loaded yet.' });
      const wh = whs.find((w) => w.key === req.query.book) || whs[0];
      const opts = { range, isOwn: ownFirmTest(), req };
      const result = fn(wh, opts);
      if (allOf && whs.length > 1) result.all = allOf(whs, opts);
      res.json({ ok: true, books: whs.map((w) => ({ key: w.key, firm: w.name, from: w.voucherMinDate || '', to: w.voucherMaxDate || '' })), key: wh.key, firm: wh.name, ...result });
    } catch (e) {
      if (e?.status >= 400 && e.status < 500) return res.status(e.status).json({ error: String(e.message || e) });
      if (e?.code !== 'BOOKS_LOADING') console.error(e);
      res.status(e?.status === 503 ? 503 : 500).json({ error: e?.status === 503 ? 'The books are still loading. Try again in a minute.' : String(e?.message || e) });
    }
  };
  const sideOf = (req) => (req.query.side === 'in' ? 'in' : 'out');

  app.get('/api/accounts/trial-balance', gate, perBook((wh, o) => Books.trialBalance(wh, o), Books.trialBalanceAll));
  app.get('/api/accounts/profit-loss', gate, perBook((wh, o) => Books.profitAndLoss(wh, o), Books.profitAndLossAll));
  app.get('/api/accounts/gst', gate, perBook((wh, o) => Books.gstSummary(wh, o), gstAll));
  app.get('/api/accounts/gst/parties', gate, perBook((wh, o) => Books.gstParties(wh, o)));
  app.get('/api/accounts/gst/bills', gate, perBook((wh, o) => Books.gstBills(wh, { range: o.range, side: sideOf(o.req), party: String(o.req.query.party || '') })));
  app.get('/api/accounts/gst/hsn', gate, perBook((wh, o) => {
    const side = sideOf(o.req);
    const known = hsnKnown(wh);
    const need = Books.hsnLookups(wh, { range: o.range, side, known });
    const left = hsnIsReading(wh) ? need.size : readHsnFromBills(wh, need).left;
    if (left > 0) readHsnInBackground(wh, need);
    return { ...Books.hsnSummary(wh, { range: o.range, side, fromBills: known }), hsnStillToRead: left, hsnReading: hsnIsReading(wh) };
  }));
}
