import QRCode from 'qrcode';
import * as Pay from './razorpay.mjs';
import * as Iam from '../iamDirectory.mjs';
import * as Perm from '../permissions.mjs';
import { listAccounts, notifyShopByLedger } from '../retailerPortal.mjs';
import { shopFor } from '../shopFieldExtras.mjs';
import { publicAppUrl } from '../webAddress.mjs';

const err = (message, status = 400) => Object.assign(new Error(message), { status });
const send = (roles, fn) => async (req, res) => {
  try {
    if (!req.user) throw err('Please sign in again.', 401);
    if (roles && !roles.includes(req.user.role)) throw err('Not open for your login.', 403);
    res.setHeader('Cache-Control', 'no-store');
    res.json({ ok: true, ...(await fn(req)) });
  } catch (e) {
    if (!e?.status) console.error(e);
    res.status(e?.status || 500).json({ ok: false, ...(e?.needConfirm ? { needConfirm: e.needConfirm } : {}), error: e?.status ? e.message : 'Something went wrong. Please try again.' });
  }
};
const OFFICE = ['Admin', 'Accountant'];
const OWNER = ['Admin'];
const mine = (req, r) => Perm.canViewFirm(req.user, r.firm);
const officeRow = (req) => { const r = Pay.get(req.params.id); if (!r || !mine(req, r)) throw err('No such payment.', 404); return r.id; };
const publicUrl = () => publicAppUrl() || '';

export function tellPaid(r) {
  const test = r.mode === 'test';
  if (!test || r.source === 'shop') notifyShopByLedger(r.firm, r.ledger, test ? 'TEST payment received' : 'Payment received', test
    ? `Test payment of ${Pay.rs(r.amount)} worked. No real money moved. (${r.ref.slice(-8)})`
    : `We got your online payment of ${Pay.rs(r.amount)}. Your balance changes after the office enters it in the books. (${r.ref.slice(-8)})`, '/r/account?tab=promise');
  const people = test ? [] : Iam.listUsers().filter((u) => u.role === 'Accountant' && u.active !== false && Perm.canViewFirm(u, r.firm));
  for (const to of [{ roleTarget: 'Admin' }, ...people.map((u) => ({ userId: u.id }))]) {
    Iam.notify({
      ...to, firm: r.firm, title: `${test ? 'TEST: ' : ''}Online payment ${Pay.rs(r.amount)}`,
      message: test ? `${r.ledger}. Test only, do not enter in Tally.` : `${r.ledger}. Enter the Receipt in Tally.`,
      module: 'Payments', entityType: 'online_payment', entityId: r.id, party: r.ledger,
    });
  }
}

function staffShop(req) {
  const s = shopFor(req.user, req.params.id);
  if (s.error) throw err(s.error, s.notYourParty ? 403 : 404);
  return s;
}
async function staffPayment(r) {
  const v = Pay.view(r);
  if (v?.url) { try { v.qr = await QRCode.toDataURL(v.url, { errorCorrectionLevel: 'M', margin: 1, width: 300 }); } catch { v.qr = ''; } }
  return v;
}

export function registerOnlinePayRoutes(app) {
  Pay.onPaid(tellPaid);
  const shops = () => listAccounts().filter((a) => a.active).map((a) => ({ id: a.id, login: a.login, shop: a.ledger_name, firm: a.firm }));
  app.get('/api/online-payments/settings', send(OWNER, () => ({ config: Pay.publicConfig(publicUrl()), shops: shops() })));
  app.post('/api/online-payments/settings', send(OWNER, (req) => {
    const out = Pay.saveConfig(req.body || {});
    if (out.changed.length) console.log(`  Online payments: ${req.user.name} changed ${out.changed.join(', ')}; ${out.mode}, ${out.on ? 'on' : 'off'}`);
    return { config: Pay.publicConfig(publicUrl()), shops: shops() };
  }));
  app.post('/api/online-payments/settings/check', send(OWNER, () => Pay.checkConnection()));
  app.get('/api/online-payments', send(OFFICE, (req) => {
    const firm = String(req.query.firm || '');
    const all = Pay.office().filter((r) => mine(req, r) && (!firm || firm === '__combined__' || r.firm === firm)).map(Pay.officeView);
    const rows = all.slice(0, 500);
    const real = all.filter((r) => !r.test && r.status === 'paid');
    const toEnter = real.filter((r) => !r.entered);
    const sum = (l, f) => Math.round(l.reduce((a, r) => a + (f(r) || 0), 0) * 100) / 100;
    const c = Pay.publicConfig();
    return { rows, on: c.on, mode: c.mode, summary: { toEnter: toEnter.length, toEnterAmount: sum(toEnter, (r) => r.amount), paid: real.length, paidAmount: sum(real, (r) => r.amount), fees: sum(real, (r) => r.fee) } };
  }));
  app.post('/api/online-payments/:id/check', send(OFFICE, async (req) => ({ payment: Pay.officeView(await Pay.refresh(officeRow(req))) })));
  app.post('/api/online-payments/:id/entered', send(OFFICE, (req) => ({ payment: Pay.officeView(Pay.markEntered(officeRow(req), { entered: req.body?.entered !== false, receiptNo: req.body?.receiptNo, by: req.user.name })) })));
  app.get('/api/retailers/:id/online-pay', send(null, async (req) => {
    const offer = Pay.offeredTo({ role: req.user.role });
    if (!offer) return { on: false, rows: [] };
    const s = staffShop(req);
    const rows = Pay.forShop(s.firm, s.ledgerName, { mode: offer.mode, limit: 5 }).filter((r) => r.status !== 'failed');
    return { on: true, test: offer.mode === 'test', max: Pay.MAX_RUPEES, rows: await Promise.all(rows.map(staffPayment)) };
  }));
  app.post('/api/retailers/:id/online-pay', send(null, async (req) => {
    const s = staffShop(req);
    const out = await Pay.makeLink({ firm: s.firm, ledger: s.ledgerName, source: 'staff', byName: req.user.name, userId: req.user.id, role: req.user.role, seen: req.body?.seen }, req.body?.amount);
    return { ...out, payment: await staffPayment(Pay.get(out.payment.id)) };
  }));
  app.post('/api/retailers/:id/online-pay/:payId/check', send(null, async (req) => {
    const s = staffShop(req);
    const r = Pay.offeredTo({ role: req.user.role }) ? Pay.oneOfShop(req.params.payId, s.firm, s.ledgerName) : null;
    if (!r) throw err('No such payment.', 404);
    return { payment: await staffPayment(await Pay.refresh(r.id)) };
  }));
  Pay.startPolling();
}
