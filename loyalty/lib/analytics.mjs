import { open, sqlNow, addDays } from './db.mjs';

const DAY = 86400000;
const n = (d, sql, ...a) => d.prepare(sql).get(...a)?.n || 0;
const pct = (a, b) => (b ? Math.round((a / b) * 1000) / 10 : 0);
const IST = 5.5 * 3600e3;
const dayIST = (ms) => new Date(ms + IST).toISOString().slice(0, 10);
// A code counts as scanned once a shop or an electrician has claimed it, or it was sold.
const SCANNED = `(EXISTS (SELECT 1 FROM points p WHERE p.code=c.code) OR EXISTS (SELECT 1 FROM warranties w WHERE w.code=c.code))`;
const COUNTED = `result IN ('earned','held','sale')`;

export function analytics(d = open(), now = Date.now()) {
  const since = (days) => sqlNow(addDays(now, -days));

  // ----- codes -----
  const printed = n(d, 'SELECT COUNT(*) n FROM codes');
  const scanned = n(d, `SELECT COUNT(*) n FROM codes c WHERE ${SCANNED}`);
  const dispatched = n(d, 'SELECT COUNT(*) n FROM codes WHERE dispatched_at IS NOT NULL');
  const fake = n(d, "SELECT COUNT(*) n FROM scans WHERE result='unknown'");

  // ----- scans per day, last 30 days (India days) -----
  const perDay = new Map();
  for (let i = 29; i >= 0; i--) perDay.set(dayIST(now - i * DAY), { day: dayIST(now - i * DAY), retailer: 0, electrician: 0, customer: 0 });
  for (const r of d.prepare(`SELECT at, role FROM scans WHERE ${COUNTED} AND at >= ?`).all(since(31))) {
    const k = dayIST(Date.parse(r.at.replace(' ', 'T') + 'Z')); const row = perDay.get(k);
    if (row && row[r.role] !== undefined) row[r.role]++;
  }
  const days = [...perDay.values()].map((r) => ({ ...r, total: r.retailer + r.electrician + r.customer }));
  // Per week for 26 weeks: the longer view, used when the last 30 days are thin.
  const weeks = [];
  for (let i = 25; i >= 0; i--) weeks.push({ from: dayIST(now - (i * 7 + 6) * DAY), to: dayIST(now - i * 7 * DAY), total: 0 });
  for (const r of d.prepare(`SELECT at FROM scans WHERE ${COUNTED} AND at >= ?`).all(since(183))) {
    const k = dayIST(Date.parse(r.at.replace(' ', 'T') + 'Z')); const w = weeks.find((x) => k >= x.from && k <= x.to); if (w) w.total++;
  }
  const scans30 = days.reduce((a, r) => a + r.total, 0);
  const scansPrev30 = n(d, `SELECT COUNT(*) n FROM scans WHERE ${COUNTED} AND at >= ? AND at < ?`, since(60), since(30));
  const lastScan = d.prepare(`SELECT MAX(at) at FROM scans WHERE ${COUNTED}`).get()?.at || null;

  // ----- printed vs scanned by month, last 6 months -----
  const months = [];
  const base = new Date(now + IST);
  for (let i = 5; i >= 0; i--) { const m = new Date(Date.UTC(base.getUTCFullYear(), base.getUTCMonth() - i, 1)); months.push({ key: m.toISOString().slice(0, 7), label: m.toLocaleString('en-IN', { month: 'short', timeZone: 'UTC' }), printed: 0, scanned: 0 }); }
  const mIdx = new Map(months.map((m) => [m.key, m]));
  for (const r of d.prepare(`SELECT substr(b.created_at,1,7) m, COUNT(*) n FROM codes c JOIN batches b ON b.id=c.batch_id GROUP BY m`).all()) if (mIdx.has(r.m)) mIdx.get(r.m).printed = r.n;
  for (const r of d.prepare(`SELECT substr(at,1,7) m, COUNT(DISTINCT code) n FROM scans WHERE ${COUNTED} GROUP BY m`).all()) if (mIdx.has(r.m)) mIdx.get(r.m).scanned = r.n;

  // ----- how long unscanned codes have been sitting -----
  const AGE = [['0–30 days', 0, 30], ['1–3 months', 30, 90], ['3–6 months', 90, 180], ['Over 6 months', 180, 99999]];
  const ageing = AGE.map(([label, a, b]) => ({ label, n: n(d, `SELECT COUNT(*) n FROM codes c JOIN batches b ON b.id=c.batch_id WHERE NOT ${SCANNED} AND b.created_at <= ? AND b.created_at > ?`, since(a), since(b)) }));

  // ----- by product -----
  const products = d.prepare(`SELECT pr.id, pr.name, pr.item_code code, pr.category, COUNT(*) printed,
      SUM(CASE WHEN ${SCANNED} THEN 1 ELSE 0 END) scanned
    FROM codes c JOIN products pr ON pr.id=c.product_id GROUP BY pr.id ORDER BY printed DESC LIMIT 12`).all()
    .map((r) => ({ ...r, rate: pct(r.scanned, r.printed) }));

  // ----- members -----
  const mem = d.prepare("SELECT id, role, name, shop_name, phone, town, status, profile, upi, created_at FROM users WHERE role IN ('retailer','electrician') AND deleted_at IS NULL").all()
    .map((u) => { let p = {}; try { p = JSON.parse(u.profile || '{}'); } catch { /* keep empty */ } return { ...u, p }; });
  const scanCount = new Map(d.prepare(`SELECT user_id, COUNT(*) n, MAX(at) last, SUM(CASE WHEN at >= ? THEN 1 ELSE 0 END) n30 FROM scans WHERE ${COUNTED} AND user_id IS NOT NULL GROUP BY user_id`).all(since(30)).map((r) => [r.user_id, r]));
  const wallet = new Map(d.prepare("SELECT user_id, SUM(CASE WHEN status IN ('available','pending','waiting','held','requested') THEN amount ELSE 0 END) owed, SUM(CASE WHEN status='paid' THEN amount ELSE 0 END) paid FROM points GROUP BY user_id").all().map((r) => [r.user_id, r]));
  const approved = mem.filter((u) => u.status === 'approved');
  const kycDone = (u) => u.p.kyc === 'Verified' || !!u.upi;
  const ever = approved.filter((u) => scanCount.get(u.id)?.n > 0);
  const active30 = approved.filter((u) => scanCount.get(u.id)?.n30 > 0);
  const funnel = [
    { label: 'Signed up', n: mem.length },
    { label: 'Approved by you', n: approved.length },
    { label: 'KYC / payout details done', n: approved.filter(kycDone).length },
    { label: 'Scanned at least once', n: ever.length },
    { label: 'Scanned in the last 30 days', n: active30.length },
  ];
  const byRole = ['retailer', 'electrician'].map((role) => ({ role, total: mem.filter((u) => u.role === role).length, approved: approved.filter((u) => u.role === role).length, pending: mem.filter((u) => u.role === role && u.status === 'pending').length, scanned: ever.filter((u) => u.role === role).length }));

  const top = mem.map((u) => ({ id: u.id, name: u.role === 'retailer' ? (u.shop_name || u.name) : u.name, role: u.role, town: u.town || u.p.district || '', scans: scanCount.get(u.id)?.n || 0, last: scanCount.get(u.id)?.last || null, owed: wallet.get(u.id)?.owed || 0, paid: wallet.get(u.id)?.paid || 0 }))
    .filter((u) => u.scans > 0 || u.owed > 0).sort((a, b) => b.scans - a.scans || b.owed - a.owed).slice(0, 10);
  const sleeping = approved.filter((u) => !scanCount.get(u.id)?.n).length;

  // ----- where -----
  const place = new Map();
  for (const u of mem) {
    const k = u.p.district || u.town || 'Not given';
    const row = place.get(k) || { place: k, members: 0, scans: 0 }; row.members++; row.scans += scanCount.get(u.id)?.n || 0; place.set(k, row);
  }
  const places = [...place.values()].sort((a, b) => b.members - a.members).slice(0, 8);

  // ----- money -----
  const owed = Object.fromEntries(d.prepare("SELECT status, COALESCE(SUM(amount),0) n FROM points GROUP BY status").all().map((r) => [r.status, r.n]));
  const money = { ready: (owed.available || 0) + (owed.requested || 0), onTheWay: (owed.pending || 0) + (owed.waiting || 0) + (owed.held || 0), paid: owed.paid || 0 };

  const waiting = { approvals: n(d, "SELECT COUNT(*) n FROM users WHERE status='pending' AND deleted_at IS NULL"), payouts: n(d, "SELECT COUNT(*) n FROM payouts WHERE status IN ('requested','approved','on_hold')"), flags: n(d, "SELECT COUNT(*) n FROM flags WHERE status='open'"), complaints: n(d, "SELECT COUNT(*) n FROM complaints WHERE status='new'"),
    claims: n(d, "SELECT COUNT(*) n FROM claims WHERE status='pending'"), gifts: n(d, "SELECT COUNT(*) n FROM gift_orders WHERE status IN ('requested','approved')"),
    kyc: n(d, "SELECT COUNT(*) n FROM kyc k JOIN users u ON u.id=k.user_id WHERE k.status='submitted' AND u.deleted_at IS NULL") };
  const warranties = n(d, 'SELECT COUNT(*) n FROM warranties');

  // ----- the findings, in words: worst problem first -----
  const findings = [];
  const daysQuiet = lastScan ? Math.floor((now - Date.parse(lastScan.replace(' ', 'T') + 'Z')) / DAY) : null;
  if (printed && scans30 === 0) findings.push({ tone: 'bad', title: daysQuiet != null ? `No scan in the last ${daysQuiet} days` : 'Nobody has scanned yet', text: daysQuiet != null ? 'The programme has gone quiet. Nothing printed is being scanned right now.' : 'Codes are printed but no scan has been recorded.', go: 'people' });
  if (printed) findings.push({ tone: pct(scanned, printed) < 20 ? 'bad' : pct(scanned, printed) < 50 ? 'warn' : 'ok', title: `${pct(scanned, printed)}% of printed codes get scanned`, text: `${scanned.toLocaleString('en-IN')} of ${printed.toLocaleString('en-IN')} codes. The other ${(printed - scanned).toLocaleString('en-IN')} are on products nobody has claimed.`, go: 'codes' });
  if (approved.length) findings.push({ tone: pct(ever.length, approved.length) < 30 ? 'bad' : 'warn', title: `${ever.length} of ${approved.length} approved members have ever scanned`, text: sleeping ? `${sleeping} members joined and never scanned once. Call them: they already said yes.` : 'Every approved member has scanned.', go: 'people' });
  const kycPending = approved.length - approved.filter(kycDone).length;
  if (kycPending) findings.push({ tone: 'warn', title: `${kycPending} members can't be paid yet`, text: 'Their KYC or UPI details are missing, so even if they scan, the money can\'t reach them.', go: 'people' });
  const old = ageing[3].n + ageing[2].n;
  if (old) findings.push({ tone: 'warn', title: `${old.toLocaleString('en-IN')} codes are over 3 months old and unscanned`, text: 'Either that stock is still in the godown or shops, or it was sold and nobody scanned it.', go: 'codes' });
  if (waiting.approvals) findings.push({ tone: 'warn', title: `${waiting.approvals} people are waiting for your approval`, text: 'They can\'t earn until you approve them.', go: 'approvals' });
  if (fake) findings.push({ tone: 'bad', title: `${fake} scans of codes we never made`, text: 'Possible fakes in the market. See which pin codes they came from.', go: 'flags' });

  return {
    asOf: sqlNow(now),
    kpi: { printed, scanned, scanRate: pct(scanned, printed), dispatched, members: mem.length, approved: approved.length, active30: active30.length, scans30, scansPrev30, warranties, fake, lastScan, ...money },
    findings, days, weeks, months, ageing, products, funnel, byRole, top, sleeping, places, waiting,
  };
}

// The approved members who never scanned, as a call list.
export function sleepingMembers(d = open()) {
  return d.prepare(`SELECT u.role, u.name, u.shop_name shop, u.phone, u.town, u.created_at joined FROM users u
    WHERE u.role IN ('retailer','electrician') AND u.status='approved' AND u.deleted_at IS NULL
      AND NOT EXISTS (SELECT 1 FROM scans s WHERE s.user_id=u.id AND s.${COUNTED}) ORDER BY u.role, u.town, u.name`).all();
}
