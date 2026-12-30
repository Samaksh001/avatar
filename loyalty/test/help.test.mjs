import { mkdtempSync, rmSync, existsSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import Database from 'better-sqlite3';

const dir = mkdtempSync(path.join(tmpdir(), 'loy-help-'));
Object.assign(process.env, { SCAN_DATA: dir, SCAN_DEV: '1', OTP_MODE: 'dev', SCAN_ADMIN_PHONES: '9811111111', SCAN_PUBLIC_URL: 'https://scan.example' });
const { open, close } = await import('../lib/db.mjs');
const H = await import('../lib/support.mjs');
const Cat = await import('../lib/catalogue.mjs');
const { PDFDocument } = await import('pdf-lib');

let pass = 0, fail = 0;
const check = (name, ok, info = '') => { if (ok) pass++; else { fail++; console.log(`  FAIL ${name}`, info); } };
const throws = (fn, re) => { try { fn(); return false; } catch (e) { return re ? re.test(e.message) : true; } };

const file = path.join(dir, 'scan.db');
let d = open(file); close();
{
  const raw = new Database(file);
  raw.exec(`DROP TABLE complaint_replies; DROP TABLE complaints;
    CREATE TABLE complaints (id INTEGER PRIMARY KEY, code TEXT NOT NULL REFERENCES codes(code), customer_id INTEGER NOT NULL REFERENCES users(id), problem TEXT NOT NULL, photo TEXT, status TEXT NOT NULL DEFAULT 'new', service_ref TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL DEFAULT (datetime('now')));`);
  const pid = raw.prepare("INSERT INTO products(name, category, rlp) VALUES ('Old fan', 'Fans', 2000)").run().lastInsertRowid;
  const bid = raw.prepare('INSERT INTO batches(product_id, qty) VALUES (?, 1)').run(pid).lastInsertRowid;
  raw.prepare("INSERT INTO codes(code, product_id, batch_id) VALUES ('ABCDE0000001', ?, ?)").run(pid, bid);
  const uid = raw.prepare("INSERT INTO users(role, phone, name) VALUES ('customer', '9700000001', 'Old customer')").run().lastInsertRowid;
  raw.prepare("INSERT INTO complaints(id, code, customer_id, problem, status, service_ref) VALUES (7, 'ABCDE0000001', ?, 'Hums loudly', 'sent_to_service', 'SVC-9')").run(uid);
  raw.close();
}
d = open(file);
const cols = d.prepare('PRAGMA table_info(complaints)').all();
check('upgrade: code may now be empty (help tickets)', cols.find((c) => c.name === 'code')?.notnull === 0);
check('upgrade: kind and topic columns added', cols.some((c) => c.name === 'kind') && cols.some((c) => c.name === 'topic'));
const old = d.prepare('SELECT * FROM complaints WHERE id=7').get();
check('upgrade: the old service request is kept as it was', old?.code === 'ABCDE0000001' && old.status === 'sent_to_service' && old.service_ref === 'SVC-9' && old.kind === 'service' && old.problem === 'Hums loudly', old);
check('default FAQ: 5 short questions', d.prepare('SELECT COUNT(*) n FROM faq').get().n === 5);
d.prepare('DELETE FROM faq WHERE id=1').run();
close(); d = open(file);
check('default FAQ is not added again after the owner edits it', d.prepare('SELECT COUNT(*) n FROM faq').get().n === 4);
check('the owner\'s deleted question stays deleted', !d.prepare('SELECT 1 FROM faq WHERE id=1').get());
close();

// ---------- the server ----------
const { app } = await import('../server.mjs');
d = open();
const oldRules = (db) => { for (const [k, v] of [['retailerPctOfRlp', 0.5], ['electricianPctOfRlp', 1.25], ['electricianNowPct', 70]]) db.prepare('INSERT INTO settings(key,value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value').run(k, String(v)); };
oldRules(d);
const server = app.listen(0); await new Promise((r) => server.once('listening', r));
const base = `http://127.0.0.1:${server.address().port}`;
function client() {
  let cookie = '';
  const call = async (p, body, { method, headers = {}, raw, type = 'image/jpeg' } = {}) => {
    const res = await fetch(base + p, { method: method || (body !== undefined || raw ? 'POST' : 'GET'), redirect: 'manual',
      headers: { ...(cookie ? { cookie } : {}), ...(raw ? { 'Content-Type': type } : body !== undefined ? { 'Content-Type': 'application/json' } : {}), ...headers },
      body: raw || (body !== undefined ? JSON.stringify(body) : undefined) });
    const set = res.headers.get('set-cookie'); if (set) cookie = set.split(';')[0];
    const t = res.headers.get('content-type') || '';
    return { status: res.status, headers: res.headers, json: t.includes('json') ? await res.json() : null, buf: t.includes('json') ? null : Buffer.from(await res.arrayBuffer()) };
  };
  const login = async (phone, role, join) => { const o = await call('/api/otp', { phone }); return call('/api/login', { phone, otp: o.json.devOtp, role, join }); };
  return { call, login };
}
const guest = client(), boss = client(), el = client(), el2 = client(), cu = client();
await boss.login('9811111111');
await el.login('9833333333', 'electrician', { consent: true, name: 'Ramesh', years: '8', jobs: ['Homes'], brands: ['Avatar'] });
await el2.login('9833333334', 'electrician', { consent: true, name: 'Suresh', years: '3', jobs: ['Homes'], brands: ['Avatar'] });
d.prepare("INSERT INTO users(role, phone, name, status) VALUES ('customer', '9822222222', 'Anita', 'approved')").run();
check('a customer cannot sign in any more', (await cu.login('9822222222', 'customer', { consent: true, name: 'Anita' })).status === 404);
for (const ph of ['9833333333', '9833333334']) { const id = d.prepare('SELECT id FROM users WHERE phone=?').get(ph).id; await boss.call(`/api/admin/people/${id}/approve`, {}); }
const elId = d.prepare("SELECT id FROM users WHERE phone='9833333333'").get().id;
const jpeg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(800, 7)]);

// ---------- help: tickets ----------
check('help needs sign-in', (await guest.call('/api/my/help')).status === 401);
const hp = await el.call('/api/my/help');
check('member sees the common questions', hp.json?.faq?.length === 4 && hp.json.faq.every((f) => f.q && f.a), hp.json);
check('member topics: points, cash-out, gift (not warranty)', ['points', 'cashout', 'gift'].every((t) => hp.json.topics.some((x) => x.id === t)) && !hp.json.topics.some((x) => x.id === 'warranty'));
check('staff do not open tickets', (await boss.call('/api/my/help')).status === 403 && (await boss.call('/api/my/help', { topic: 'app', text: 'Testing the help desk' })).status === 403);
check('a topic is needed', (await el.call('/api/my/help', { topic: 'nope', text: 'My points did not come for a scan' })).status === 400);
check('a customer topic is refused for a member', (await el.call('/api/my/help', { topic: 'warranty', text: 'My points did not come for a scan' })).status === 400);
check('too short is refused', (await el.call('/api/my/help', { topic: 'points', text: 'help' })).status === 400);
check('too long is refused', (await el.call('/api/my/help', { topic: 'points', text: 'x'.repeat(1001) })).status === 400);
const t1 = await el.call('/api/my/help', { topic: 'points', text: '  I scanned  a fan yesterday\r\nbut no points came.  ' });
check('member opens a ticket', t1.json?.ok && /^HD-\d{5}$/.test(t1.json.reference), t1.json);
const id1 = t1.json.id;
check('ticket text is tidied, not changed', d.prepare('SELECT problem FROM complaints WHERE id=?').get(id1).problem === 'I scanned a fan yesterday\nbut no points came.');
check('a non-photo is refused', (await el.call(`/api/my/help/${id1}/photo`, undefined, { raw: Buffer.alloc(900, 65), type: 'application/octet-stream' })).status === 400);
check('someone else cannot add a photo', (await el2.call(`/api/my/help/${id1}/photo`, undefined, { raw: jpeg })).status === 404);
check('a photo is added', (await el.call(`/api/my/help/${id1}/photo`, undefined, { raw: jpeg })).json?.ok);
check('only one photo per ticket', (await el.call(`/api/my/help/${id1}/photo`, undefined, { raw: jpeg })).status === 409);
const ph = await el.call(`/api/my/help/${id1}/photo`);
check('the member sees his own photo', ph.status === 200 && ph.buf[0] === 0xff && ph.buf[1] === 0xd8);
check('nobody else sees the photo', (await el2.call(`/api/my/help/${id1}/photo`)).status === 404 && (await guest.call(`/api/my/help/${id1}/photo`)).status === 401);
check('nobody else reads the ticket', (await el2.call(`/api/my/help/${id1}`)).status === 404);
const mine = (await el.call('/api/my/help')).json.tickets;
check('my questions list it as waiting', mine.length === 1 && mine[0].status === 'new' && mine[0].statusName === 'Waiting for Avatar' && mine[0].topicName === 'Points or scans' && mine[0].hasPhoto, mine);

const ov = await boss.call('/api/admin/overview');
check('admin count includes the new ticket', ov.json?.waiting?.complaints === 1, ov.json?.waiting);
const list = await boss.call('/api/admin/complaints?open=1');
check('help desk lists tickets and the open service request', list.json?.rows?.some((r) => r.id === id1 && r.kind === 'ticket' && r.name === 'Ramesh') && list.json.rows.some((r) => r.id === 7 && r.kind === 'service' && r.product === 'Old fan'), list.json);
const th = await boss.call(`/api/admin/complaints/${id1}`);
check('admin opens the thread with the photo', th.json?.ticket?.photo && th.json.ticket.thread.length === 0);
check('admin sees the photo file', (await boss.call(`/api/admin/file/${th.json.ticket.photo}`)).status === 200);
check('a service status is wrong for a ticket', (await boss.call(`/api/admin/complaints/${id1}`, { status: 'sent_to_service' })).status === 400);
check('an empty update is refused', (await boss.call(`/api/admin/complaints/${id1}`, {})).status === 400);
const rep1 = await boss.call(`/api/admin/complaints/${id1}`, { reply: 'Your scan was inside a shop; the points are released after the check.' });
check('admin reply marks it answered', rep1.json?.status === 'answered');
const see = (await el.call(`/api/my/help/${id1}`)).json.ticket;
check('member sees the reply from Avatar', see.thread.length === 1 && see.thread[0].fromOffice && /inside a shop/.test(see.thread[0].body) && see.status === 'answered', see);
check('staff names are not shown to the member', !JSON.stringify(see).includes('Owner'));
check('list says Avatar replied', (await el.call('/api/my/help')).json.tickets[0].lastFromOffice === true);
check('member writes back', (await el.call(`/api/my/help/${id1}`, { reply: 'Thanks, I was at the shop.' })).json?.ok);
check('writing back puts it back to waiting', d.prepare('SELECT status FROM complaints WHERE id=?').get(id1).status === 'new');
check('an empty reply is refused', (await el.call(`/api/my/help/${id1}`, { reply: ' ' })).status === 400);
check('admin replies and closes', (await boss.call(`/api/admin/complaints/${id1}`, { reply: 'Released today.', status: 'closed' })).json?.status === 'closed');
check('closed: closed_at is set', !!d.prepare('SELECT closed_at FROM complaints WHERE id=?').get(id1).closed_at);
check('no reply on a closed ticket', (await el.call(`/api/my/help/${id1}`, { reply: 'One more thing' })).status === 409);
check('no photo on a closed ticket', (await el.call(`/api/my/help/${id1}/photo`, undefined, { raw: jpeg })).status === 409);
check('admin can reopen', (await boss.call(`/api/admin/complaints/${id1}`, { status: 'new' })).json?.status === 'new' && !d.prepare('SELECT closed_at FROM complaints WHERE id=?').get(id1).closed_at);
await boss.call(`/api/admin/complaints/${id1}`, { status: 'closed' });
for (let i = 0; i < 3; i++) await el.call('/api/my/help', { topic: 'app', text: `Question number ${i + 1} about the app` });
const fourth = await el.call('/api/my/help', { topic: 'app', text: 'Question number 4 about the app' });
check('at most 3 open questions', fourth.status === 409 && /3 open/.test(fourth.json.error), fourth.json);
check('closed questions do not count to the limit', d.prepare("SELECT COUNT(*) n FROM complaints WHERE customer_id=? AND kind='ticket'").get(elId).n === 4);
const u0 = d.prepare('SELECT * FROM users WHERE id=?').get(elId);
d.prepare("UPDATE complaints SET status='closed' WHERE customer_id=? AND kind='ticket'").run(elId);
H.openTicket(d, u0, { topic: 'gift', text: 'Fifth question in a day' });
check('at most 5 new questions a day', throws(() => H.openTicket(d, u0, { topic: 'gift', text: 'Sixth question in a day' }), /tomorrow/));
check('the next day is fine', H.openTicket(d, u0, { topic: 'gift', text: 'A question the next day', now: Date.now() + 2 * 86400000 }).ok);

// customer: service request on a product + a general question, one list
const cuId = d.prepare("SELECT id FROM users WHERE phone='9822222222'").get().id;
d.prepare("INSERT INTO warranties(code, customer_id, started_on, base_months) VALUES ('ABCDE0000001', ?, '2026-10-01', 12)").run(cuId);
d.prepare("UPDATE complaints SET status='closed' WHERE id=7").run();
const scNew = d.prepare("INSERT INTO complaints(code, customer_id, problem) VALUES ('ABCDE0000001', ?, 'The fan stopped')").run(cuId).lastInsertRowid;
const sc = { json: { reference: `SC-${String(scNew).padStart(5, '0')}` } };
check('the customer service-request route is gone', (await cu.call('/api/complaint', { code: 'ABCDE0000001', problem: 'The fan stopped' })).status === 404);
const scId = +sc.json.reference.slice(3);
check('admin replies to a service request: status kept', (await boss.call(`/api/admin/complaints/${scId}`, { reply: 'A technician will call you today.' })).json?.status === 'new');
check('admin sends it to the service centre', (await boss.call(`/api/admin/complaints/${scId}`, { status: 'sent_to_service', ref: 'SVC-12' })).json?.status === 'sent_to_service'
  && d.prepare('SELECT service_ref FROM complaints WHERE id=?').get(scId).service_ref === 'SVC-12');
check('a ticket status is wrong for a service request', (await boss.call(`/api/admin/complaints/${scId}`, { status: 'answered' })).status === 400);
const fails = await boss.call('/api/admin/report/failures');
check('failure report still counts service requests only', fails.json?.data?.find((r) => r.product === 'Old fan')?.complaints === 2, fails.json?.data);
check('the customer home is gone', (await cu.call('/api/my/home')).status === 404);

// ---------- help: FAQ ----------
check('FAQ is admin only', (await el.call('/api/admin/faq', { q: 'Is it safe?', a: 'Yes it is.' })).status === 403);
check('a too-short question is refused', (await boss.call('/api/admin/faq', { q: 'Hi', a: 'Some answer' })).status === 400);
check('an answer is needed', (await boss.call('/api/admin/faq', { q: 'Is there a helpline?', a: '' })).status === 400);
const nf = await boss.call('/api/admin/faq', { q: 'Is there a helpline?', qHi: 'हेल्पलाइन?', a: 'Ask here under Help. Avatar answers in the app.', sort: 1 });
check('admin adds a question', nf.json?.ok);
const ff = (await el.call('/api/my/help')).json.faq;
check('it shows first (order) with its Hindi line', ff[0].q === 'Is there a helpline?' && ff[0].qHi === 'हेल्पलाइन?' && ff.length === 5, ff);
check('admin edits one field, keeps the rest', (await boss.call('/api/admin/faq', { id: nf.json.id, a: 'Ask under Help in the app.' })).json?.ok
  && (await boss.call('/api/admin/faq')).json.faq.find((f) => f.id === nf.json.id).q === 'Is there a helpline?');
await boss.call('/api/admin/faq', { id: nf.json.id, active: false });
check('a hidden question is not shown to members', !(await el.call('/api/my/help')).json.faq.some((f) => f.id === nf.json.id) && (await boss.call('/api/admin/faq')).json.faq.some((f) => f.id === nf.json.id && !f.active));
check('admin removes a question', (await boss.call(`/api/admin/faq/${nf.json.id}/delete`, {})).json?.ok && (await boss.call(`/api/admin/faq/${nf.json.id}/delete`, {})).status === 404);

// ---------- catalogue: products ----------
check('safe link: https YouTube', Cat.safeVideoUrl(' https://youtu.be/abc123 ') === 'https://youtu.be/abc123' && Cat.isYouTube('https://www.youtube.com/watch?v=x'));
check('safe link: no javascript:, data:, http:, user@ or bare words', ['javascript:alert(1)', 'data:text/html,hi', 'http://youtu.be/x', 'https://user:pw@evil.example/x', 'youtube', 'https://localhost/x', '//youtu.be/x'].every((u) => Cat.safeVideoUrl(u) === ''));
const P = (name, category, rlp, extra = {}) => d.prepare('INSERT INTO products(name, category, rlp, how_to, video_url, active) VALUES (?,?,?,?,?,?)').run(name, category, rlp, extra.howTo || '', extra.video || '', extra.active ?? 1).lastInsertRowid;
const led = P('Avatar 9W LED Bulb', 'LED', 400, { howTo: 'Switch off the mains.' });
P('Avatar 12W LED Panel', 'LED', 800);
P('Avatar Ceiling Fan 1200', 'Fans', 3000, { video: 'javascript:alert(1)' });
P('Hidden switch', 'Switches', 100, { active: 0 });
check('admin: a bad video link on a product is refused', (await boss.call(`/api/admin/products/${led}`, { video: 'javascript:alert(1)' })).status === 400);
check('admin: an https video link is saved', (await boss.call(`/api/admin/products/${led}`, { video: 'https://youtu.be/fitting9w' })).json?.ok);
check('a guest does not see the member catalogue', (await guest.call('/api/my/catalogue')).status === 401);
const cat = (await el.call('/api/my/catalogue')).json;
const bulb = cat.products.find((p) => p.id === led);
check('catalogue: points at the server rate for my role', bulb?.points === 5 && bulb.howTo === 'Switch off the mains.' && bulb.video === 'https://youtu.be/fitting9w', bulb);
check('catalogue: families with counts (active products only)', cat.families.find((f) => f.name === 'LED')?.n === 2 && !cat.families.some((f) => f.name === 'Switches'), cat.families);
check('catalogue: hidden products are not shown', !cat.products.some((p) => p.name === 'Hidden switch'));
check('catalogue: an unsafe stored video link is not passed on', cat.products.find((p) => p.name === 'Avatar Ceiling Fan 1200').video === '');
check('catalogue: search by words', (await el.call('/api/my/catalogue?q=led%20panel')).json.products.map((p) => p.name).join() === 'Avatar 12W LED Panel');
check('catalogue: family filter', (await el.call('/api/my/catalogue?family=Fans')).json.products.every((p) => p.family === 'Fans'));
check('catalogue: browse is for members only (rule)', throws(() => Cat.browse(d, 'customer'), /retailers and electricians/));
check('catalogue: retailer gets the retailer rate', Cat.browse(d, 'retailer', { q: '9W' }).products[0].points === 2);

// ---------- catalogue: PDFs ----------
const doc = await PDFDocument.create(); doc.addPage([200, 200]);
const pdf = Buffer.from(await doc.save());
check('a real PDF passes the check', Cat.checkPdf(pdf).bytes === pdf.length);
check('a photo renamed .pdf is refused', throws(() => Cat.checkPdf(jpeg), /not a PDF/));
check('a cut-off PDF is refused', throws(() => Cat.checkPdf(pdf.subarray(0, pdf.length - 10)), /cut off/));
check('an over-size PDF is refused (rule)', throws(() => Cat.checkPdf(Buffer.concat([pdf, Buffer.alloc(Cat.MAX_PDF)])), /too big/));
const up = (buf, q = 'title=LED%20catalogue%202026&family=LED', who = boss) => who.call(`/api/admin/catalogue/pdf?${q}`, undefined, { raw: buf, type: 'application/pdf' });
check('PDF upload is admin only', (await up(pdf, undefined, el)).status === 403);
check('server refuses a non-PDF', (await up(Buffer.from('<html><script>alert(1)</script></html>'.padEnd(400, ' ')))).status === 400);
check('server refuses a PDF without a title', (await up(pdf, 'title=x')).status === 400);
const big = await up(Buffer.concat([Buffer.from('%PDF-1.7\n'), Buffer.alloc(Cat.MAX_PDF + 4096, 32)]));
check('server refuses a PDF over 15 MB, in JSON', big.status === 413 && big.json?.ok === false, big.status);
check('nothing was stored for refused files', !existsSync(path.join(dir, 'catalogues')) || readdirSync(path.join(dir, 'catalogues')).length === 0);
const ok1 = await up(pdf);
check('admin uploads a PDF catalogue', ok1.json?.ok, ok1.json);
check('it is stored on the server', readdirSync(path.join(dir, 'catalogues')).length === 1);
const docs = (await el.call('/api/my/catalogue')).json.docs;
const pd = docs.find((x) => x.kind === 'pdf');
check('member sees the PDF in the catalogue', pd?.title === 'LED catalogue 2026' && pd.family === 'LED' && pd.url === `/api/my/catalogue/${ok1.json.id}/file`, docs);
const got = await el.call(pd.url);
check('member opens the PDF', got.status === 200 && got.headers.get('content-type') === 'application/pdf' && got.buf.subarray(0, 5).toString() === '%PDF-' && /inline; filename="LED catalogue 2026.pdf"/.test(got.headers.get('content-disposition')));
check('the PDF keeps the strict CSP (no frames allowed)', /default-src 'self'/.test(got.headers.get('content-security-policy')) && !/frame-src/.test(got.headers.get('content-security-policy')));
check('signed-out people cannot fetch it', (await guest.call(pd.url)).status === 401);
await boss.call(`/api/admin/catalogue/${ok1.json.id}`, { active: false });
check('a hidden PDF: member 404, admin still opens it', (await el.call(pd.url)).status === 404 && (await boss.call(pd.url)).status === 200 && !(await el.call('/api/my/catalogue')).json.docs.length);
await boss.call(`/api/admin/catalogue/${ok1.json.id}`, { active: true, title: 'LED catalogue (Nov)' });
check('admin renames it', (await boss.call('/api/admin/catalogue')).json.docs[0].title === 'LED catalogue (Nov)');

check('video link: javascript: refused', (await boss.call('/api/admin/catalogue/video', { title: 'Bad', url: 'javascript:alert(1)' })).status === 400);
check('video link: plain http refused', (await boss.call('/api/admin/catalogue/video', { title: 'Fitting a fan', url: 'http://youtu.be/x' })).status === 400);
check('video link: members cannot add', (await el.call('/api/admin/catalogue/video', { title: 'Fitting a fan', url: 'https://youtu.be/x' })).status === 403);
const v1 = await boss.call('/api/admin/catalogue/video', { title: 'Fitting a ceiling fan', family: 'Fans', url: 'https://www.youtube.com/watch?v=abc' });
check('admin adds a YouTube video', v1.json?.ok);
const vd = (await el.call('/api/my/catalogue')).json.docs.find((x) => x.kind === 'video');
check('member sees the video link (opens in a new tab)', vd?.url === 'https://www.youtube.com/watch?v=abc' && vd.youtube === true && vd.family === 'Fans', vd);

// remove: row and file go
await boss.call(`/api/admin/catalogue/${ok1.json.id}`, { remove: true });
check('removing a PDF deletes the file', readdirSync(path.join(dir, 'catalogues')).length === 0 && (await boss.call(pd.url)).status === 404);
check('removing twice is a 404', (await boss.call(`/api/admin/catalogue/${ok1.json.id}`, { remove: true })).status === 404);

// delete my data: help question text and photos go
await el.call('/api/my/delete', {});
check('delete my data wipes help questions and their thread', d.prepare("SELECT COUNT(*) n FROM complaints WHERE customer_id=? AND kind='ticket' AND (problem<>'(deleted)' OR photo IS NOT NULL)").get(elId).n === 0
  && d.prepare('SELECT COUNT(*) n FROM complaint_replies r JOIN complaints k ON k.id=r.complaint_id WHERE k.customer_id=?').get(elId).n === 0);

server.close(); close();
rmSync(dir, { recursive: true, force: true });
console.log(`help: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
