import http from 'node:http';
import { createHmac } from 'node:crypto';

export function makeFake({ base = 'https://rzp.io', key = 'rzp_test_FakeKey12345', secret = 'fake-secret-123' } = {}) {
  const links = new Map(); const payments = new Map();
  const f = { links, payments, posts: [], broke: [], mode: 'ok', onPaid: null };
  let n = 0; const id = (p) => `${p}_FAKE${String(++n).padStart(10, '0')}`;
  const now = () => Math.floor(Date.now() / 1000);
  const ok = (j) => ({ status: 200, body: j });
  const bad = (d, status = 400) => ({ status, body: { error: { code: 'BAD_REQUEST_ERROR', description: d } } });
  const settle = (l) => { if (l.status === 'created' && l.expire_by <= now()) l.status = 'expired'; return l; };
  f.pay = (linkId, { method = 'upi' } = {}) => {
    const l = settle(links.get(linkId)); if (!l || l.status !== 'created') return false;
    const p = { id: id('pay'), entity: 'payment', amount: l.amount, currency: 'INR', status: 'captured', method, fee: Math.round(l.amount * 0.0236), tax: Math.round(l.amount * 0.0036), created_at: now() };
    payments.set(p.id, p);
    Object.assign(l, { status: 'paid', amount_paid: l.amount, updated_at: now(), payments: [{ amount: String(l.amount), created_at: p.created_at, method, payment_id: p.id, plink_id: l.id, status: 'captured', updated_at: now() }] });
    f.onPaid?.(l, p); return true;
  };
  f.handle = (method, url, auth, raw) => {
    const u = new URL(url, 'https://api.razorpay.com'); const p = u.pathname.replace(/\/$/, '');
    if (auth !== `Basic ${Buffer.from(`${key}:${secret}`).toString('base64')}`) return bad('Authentication failed', 401);
    if (f.mode === 'down') throw new Error('socket');
    if (f.mode === '500') return bad('Server error', 500);
    if (method === 'POST' && p === '/v1/payment_links') {
      const b = JSON.parse(raw); f.posts.push(b); const w = [];
      if (!Number.isInteger(b.amount) || b.amount < 100) w.push('amount should be minimum 100 for INR');
      if (b.currency !== 'INR') w.push('currency');
      if (!b.reference_id || b.reference_id.length > 40) w.push('reference_id');
      if ([...links.values()].some((l) => l.reference_id === b.reference_id)) w.push('payment link creation with reference ID already attempted');
      if (!Number.isInteger(b.expire_by) || b.expire_by < now() + 900) w.push('timestamp must be atleast 15 minutes in future');
      if (String(b.description || '').length > 2048) w.push('description');
      if (b.notify?.sms !== false || b.notify?.email !== false || b.reminder_enable !== false || b.customer) f.broke.push(['would contact the customer', b]);
      if (Object.values(b.notes || {}).some((v) => String(v).length > 256)) w.push('notes');
      if (w.length) { f.broke.push([w, b]); return bad(w[0]); }
      const l = { id: id('plink'), accept_partial: false, amount: b.amount, amount_paid: 0, currency: 'INR', created_at: now(), updated_at: now(), description: b.description, expire_by: b.expire_by, reference_id: b.reference_id, notes: b.notes, payments: null, status: 'created' };
      l.short_url = `${base}/i/${l.id}`; links.set(l.id, l);
      if (f.mode === 'lost') throw Object.assign(new Error('x'), { name: 'AbortError' }); 
      return ok(l);
    }
    if (method === 'GET' && p === '/v1/payment_links') { const ref = u.searchParams.get('reference_id'); return ok({ payment_links: [...links.values()].filter((l) => !ref || l.reference_id === ref).map(settle) }); }
    if (method === 'GET' && p === '/v1/payments') return ok({ entity: 'collection', count: payments.size, items: [...payments.values()].slice(-1) });
    let m = /^\/v1\/payment_links\/([^/]+)(\/cancel)?$/.exec(p);
    if (m) {
      const l = links.get(m[1]); if (!l) return bad('The id provided does not exist'); settle(l);
      if (!m[2]) return ok(l);
      if (l.status === 'paid') return bad('cannot cancel or expire an already paid/partially paid link');
      if (l.status !== 'created') return bad(`link is already ${l.status}`);
      l.status = 'cancelled'; l.cancelled_at = now(); return ok(l);
    }
    m = /^\/v1\/payments\/([^/]+)$/.exec(p);
    if (m) return payments.has(m[1]) ? ok(payments.get(m[1])) : bad('The id provided does not exist');
    return bad('not found', 404);
  };
  f.fetch = async (url, o) => { const r = f.handle(o.method, url, o.headers.Authorization, o.body); return { status: r.status, text: async () => JSON.stringify(r.body) }; };
  return f;
}

if (process.argv[1] && /fakeRazorpay\.testutil\.mjs$/.test(process.argv[1])) {
  const port = Number(process.argv[2] || 5276); const [, , , hookUrl, hookSecret] = process.argv;
  const f = makeFake({ base: `http://localhost:${port}` });
  f.onPaid = (l, p) => {
    if (!hookUrl || !hookSecret) return;
    const raw = JSON.stringify({ event: 'payment_link.paid', contains: ['payment_link', 'payment'], payload: { payment_link: { entity: l }, payment: { entity: p } }, created_at: p.created_at });
    fetch(hookUrl, { method: 'POST', body: raw, headers: { 'Content-Type': 'application/json', 'X-Razorpay-Signature': createHmac('sha256', hookSecret).update(raw).digest('hex') } }).catch(() => {});
  };
  const page = (l, note = '') => `<!doctype html><meta name=viewport content="width=device-width"><title>Pretend Razorpay</title><body style="font:16px system-ui;max-width:360px;margin:40px auto;padding:0 16px"><h2>Pretend Razorpay (test copy)</h2><p>${String(l.description).replace(/[<&]/g, '')}</p><h1>Rs ${(l.amount / 100).toLocaleString('en-IN')}</h1><p><b>${note || `Status: ${l.status}`}</b></p>${l.status === 'created' ? '<form method=post><button name=do value=pay style="padding:14px;width:100%">Pay (success)</button><br><br><button name=do value=fail style="padding:14px;width:100%">Pay (bank says no)</button></form>' : ''}`;
  http.createServer((req, res) => {
    let raw = ''; req.on('data', (c) => { raw += c; }); req.on('end', () => {
      const m = /^\/i\/(plink_\w+)$/.exec(req.url);
      if (m) {
        const l = f.links.get(m[1]); if (!l) { res.writeHead(404); return res.end('no such link'); }
        let note = ''; if (req.method === 'POST') note = /do=pay/.test(raw) ? (f.pay(l.id) ? 'Payment successful' : `This link is ${l.status}`) : 'Payment failed. Try again.';
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }); return res.end(page(l, note));
      }
      const r = f.handle(req.method, req.url, req.headers.authorization, raw);
      res.writeHead(r.status, { 'Content-Type': 'application/json' }); return res.end(JSON.stringify(r.body));
    });
  }).listen(port, '127.0.0.1', () => console.log(`pretend Razorpay on ${port}`));
}
