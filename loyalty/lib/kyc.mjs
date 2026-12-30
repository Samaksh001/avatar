import { mkdirSync, writeFileSync, unlinkSync, existsSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import path from 'node:path';
import { DATA_DIR, audit, sqlNow, settings } from './db.mjs';

export const KYC_DIR = path.join(DATA_DIR, 'kyc');
mkdirSync(KYC_DIR, { recursive: true });

export const CONSENT_VER = 'kyc-consent-v1-2026-11-22';
export const CONSENT_TEXT = 'I agree that %FIRM% keeps my Aadhaar (last 4 digits and the photos), PAN, and bank or UPI details to check who I am (KYC), to deduct TDS under section 194R of the Income Tax Act, and to pay my rewards. Only %FIRM% admins can see them. I can ask for them to be deleted at any time (Profile > Delete my data).';
export const CONSENT_HI = 'मैं सहमत हूँ कि %FIRM% KYC, TDS (धारा 194R) और भुगतान के लिए मेरा आधार (आख़िरी 4 अंक और फोटो), PAN और बैंक/UPI जानकारी रखे। इसे केवल %FIRM% एडमिन देख सकते हैं। मैं कभी भी इसे मिटाने को कह सकता हूँ।';

export const PHOTO_KINDS = ['aadhaar_front', 'aadhaar_back', 'pan_photo', 'passbook_photo'];
export const STATUSES = ['none', 'submitted', 'approved', 'rejected'];
export const STATUS_LABEL = { none: 'Not started', submitted: 'Under review', approved: 'Approved', rejected: 'Rejected' };
export const PAN_RE = /^[A-Z]{5}\d{4}[A-Z]$/;
export const IFSC_RE = /^[A-Z]{4}0[A-Z0-9]{6}$/;
export const UPI_RE = /^[\w.-]{2,}@[a-zA-Z]{2,}$/;
export const MAX_FILE = 6 * 1024 * 1024;
const FILE_RE = /^kyc-[a-f0-9]{32}\.(jpg|png|webp|pdf)$/;

const err = (status, message) => Object.assign(new Error(message), { status });
const clip = (v, n = 80) => String(v ?? '').trim().slice(0, n);

// ---------- Verhoeff (Aadhaar's check digit) ----------
const VD = [[0, 1, 2, 3, 4, 5, 6, 7, 8, 9], [1, 2, 3, 4, 0, 6, 7, 8, 9, 5], [2, 3, 4, 0, 1, 7, 8, 9, 5, 6], [3, 4, 0, 1, 2, 8, 9, 5, 6, 7], [4, 0, 1, 2, 3, 9, 5, 6, 7, 8],
  [5, 9, 8, 7, 6, 0, 4, 3, 2, 1], [6, 5, 9, 8, 7, 1, 0, 4, 3, 2], [7, 6, 5, 9, 8, 2, 1, 0, 4, 3], [8, 7, 6, 5, 9, 3, 2, 1, 0, 4], [9, 8, 7, 6, 5, 4, 3, 2, 1, 0]];
const VP = [[0, 1, 2, 3, 4, 5, 6, 7, 8, 9], [1, 5, 7, 6, 2, 8, 3, 0, 9, 4], [5, 8, 0, 3, 7, 9, 6, 1, 4, 2], [8, 9, 1, 6, 0, 4, 3, 5, 2, 7],
  [9, 4, 5, 3, 1, 2, 6, 8, 7, 0], [4, 2, 8, 6, 5, 7, 3, 9, 0, 1], [2, 7, 9, 3, 8, 0, 6, 4, 1, 5], [7, 0, 4, 6, 9, 1, 3, 2, 5, 8]];
const VINV = [0, 4, 3, 2, 1, 5, 6, 7, 8, 9];
export function verhoeffOk(num) {
  const s = String(num); if (!/^\d+$/.test(s)) return false;
  let c = 0;
  [...s].reverse().forEach((ch, i) => { c = VD[c][VP[i % 8][+ch]]; });
  return c === 0;
}
// The check digit to append to `num` (used by tests to make valid numbers).
export function verhoeffDigit(num) {
  let c = 0;
  [...String(num)].reverse().forEach((ch, i) => { c = VD[c][VP[(i + 1) % 8][+ch]]; });
  return VINV[c];
}
export const cleanAadhaar = (v) => String(v ?? '').replace(/[\s-]/g, '');
export const aadhaarOk = (v) => { const s = cleanAadhaar(v); return /^[2-9]\d{11}$/.test(s) && verhoeffOk(s); };

// ---------- files ----------
export function checkFile(buf, { pdf = false } = {}) {
  if (!Buffer.isBuffer(buf) || buf.length < 200) throw err(400, 'Choose a photo.');
  if (buf.length > MAX_FILE) throw err(413, 'That file is too big (6 MB at most).');
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'jpg';
  if (buf[0] === 0x89 && buf.slice(1, 4).toString() === 'PNG') return 'png';
  if (buf.slice(0, 4).toString() === 'RIFF' && buf.slice(8, 12).toString() === 'WEBP') return 'webp';
  if (pdf && buf.slice(0, 5).toString() === '%PDF-') return 'pdf';
  throw err(400, pdf ? 'Send a JPG, PNG, WebP photo or a PDF.' : 'Send a JPG, PNG or WebP photo.');
}
export function saveFile(buf, opts) {
  const ext = checkFile(buf, opts);
  const name = `kyc-${randomBytes(16).toString('hex')}.${ext}`;
  writeFileSync(path.join(KYC_DIR, name), buf);
  return name;
}
export function filePath(name) {
  const n = path.basename(String(name || ''));
  if (!FILE_RE.test(n)) return null;
  const f = path.join(KYC_DIR, n);
  return existsSync(f) ? f : null;
}
export function removeFile(name) { const f = filePath(name); if (f) { try { unlinkSync(f); } catch { /* already gone */ } } }

// ---------- rows ----------
export const rowOf = (d, userId) => d.prepare('SELECT * FROM kyc WHERE user_id=?').get(userId) || null;
function ensureRow(d, userId) {
  d.prepare("INSERT OR IGNORE INTO kyc(user_id, status, updated_at) VALUES (?, 'none', ?)").run(userId, sqlNow());
  return rowOf(d, userId);
}
export const maskTail = (v, n = 4) => (v ? `••••${String(v).slice(-n)}` : '');
export const maskAadhaar = (last4) => (last4 ? `•••• •••• ${last4}` : '');

// What a screen may see. The account number is masked for admins too (Show is a separate, audited call).
export function view(r) {
  if (!r) return { status: 'none', label: STATUS_LABEL.none, files: {} };
  return {
    status: r.status, label: STATUS_LABEL[r.status] || r.status, reason: r.reason, pendingChange: !!r.pending_change,
    aadhaar: maskAadhaar(r.aadhaar_last4), aadhaarLast4: r.aadhaar_last4,
    pan: r.pan, panName: r.pan_name, pref: r.pref, upi: r.upi,
    bankHolder: r.bank_holder, bankName: r.bank_name, bankCheck: r.bank_check || '', nameAtBank: r.name_at_bank || '', account: maskTail(r.account_no), hasAccount: !!r.account_no, ifsc: r.ifsc,
    files: Object.fromEntries(PHOTO_KINDS.map((k) => [k, r[k] || ''])),
    consentAt: r.consent_at, consentVer: r.consent_ver, submittedAt: r.submitted_at, decidedBy: r.decided_by, decidedAt: r.decided_at, updatedAt: r.updated_at,
  };
}

// Users.upi / users.pan are read by older code (payouts, TDS): keep them in step.
function syncUser(d, userId) {
  const r = rowOf(d, userId); if (!r) return;
  d.prepare('UPDATE users SET upi=?, pan=? WHERE id=?').run(r.upi || '', r.pan || '', userId);
  samePanCheck(d, userId);
}

const SHOP_SIDE = ['retailer', 'partner', 'stockist'];
export function samePanCheck(d, userId) {
  const me = d.prepare("SELECT u.id, u.role, u.name, u.shop_name, UPPER(TRIM(COALESCE(NULLIF(u.pan,''), k.pan, ''))) pan FROM users u LEFT JOIN kyc k ON k.user_id=u.id WHERE u.id=?").get(userId);
  if (!me || !me.pan || !(me.role === 'electrician' || SHOP_SIDE.includes(me.role))) return 0;
  const otherSide = me.role === 'electrician' ? SHOP_SIDE : ['electrician'];
  const others = d.prepare(`SELECT u.id, u.role, u.name, u.shop_name FROM users u LEFT JOIN kyc k ON k.user_id=u.id
    WHERE u.id != ? AND u.deleted_at IS NULL AND u.role IN (${otherSide.map(() => '?').join(',')}) AND UPPER(TRIM(COALESCE(NULLIF(u.pan,''), k.pan, '')))=?`).all(me.id, ...otherSide, me.pan);
  let held = 0;
  for (const o of others) {
    const [el, shop] = me.role === 'electrician' ? [me, o] : [o, me];
    const reason = `Same PAN on ${shop.shop_name || shop.name || 'a shop'} (${shop.role}) and ${el.name || 'an electrician'} (electrician)`;
    d.prepare("INSERT OR IGNORE INTO flags(kind, user_id, code, reason, day) VALUES ('same_pan', ?, NULL, ?, '')").run(el.id, reason);
    const f = d.prepare("SELECT id, status FROM flags WHERE kind='same_pan' AND user_id=? AND code IS NULL AND day=''").get(el.id);
    if (!f || f.status !== 'open') continue;
    if (Number(settings(d).holdPoints) !== 1) {
      d.prepare(`UPDATE points SET flag_id=? WHERE user_id IN (?,?) AND reopened_at IS NULL AND status IN ('waiting','pending','held','available')
        AND code IN (SELECT w.code FROM warranties w JOIN points p ON p.code=w.code AND p.role='electrician' AND p.user_id=? WHERE w.retailer_id=?)`)
        .run(f.id, el.id, shop.id, el.id, shop.id);
      continue;
    }
    held += d.prepare(`UPDATE points SET status='held', release_at=NULL, flag_id=?, reason='held for a check: the shop and the electrician have the same PAN'
      WHERE user_id IN (?,?) AND reopened_at IS NULL AND status IN ('waiting','pending','held','available')
        AND code IN (SELECT w.code FROM warranties w JOIN points p ON p.code=w.code AND p.role='electrician' AND p.user_id=? WHERE w.retailer_id=?)`)
      .run(f.id, el.id, shop.id, el.id, shop.id).changes;
  }
  return held;
}

// Reads + checks the form. `have` = the row so far (a field left out keeps its value).
// Returns the columns to write.
function readForm(b, have, { needAll }) {
  const out = {};
  const aad = cleanAadhaar(b.aadhaar);
  if (aad) {
    if (!/^\d{12}$/.test(aad)) throw err(400, 'The Aadhaar number has 12 digits.');
    if (!aadhaarOk(aad)) throw err(400, 'This Aadhaar number is not right. Check the 12 digits again.');
    out.aadhaar_last4 = aad.slice(-4);
  }
  if (b.pan !== undefined) {
    const pan = clip(b.pan, 10).toUpperCase();
    if (pan && !PAN_RE.test(pan)) throw err(400, 'A PAN looks like ABCDE1234F.');
    out.pan = pan;
  }
  if (b.panName !== undefined) out.pan_name = clip(b.panName, 80);
  if (b.pref !== undefined) { if (!['upi', 'bank'].includes(b.pref)) throw err(400, 'Pick UPI or bank.'); out.pref = b.pref; }
  if (b.upi !== undefined) { const u = clip(b.upi, 60); if (u && !UPI_RE.test(u)) throw err(400, 'A UPI ID looks like name@bank.'); out.upi = u; }
  if (b.bankHolder !== undefined) out.bank_holder = clip(b.bankHolder, 80);
  if (b.bankName !== undefined) out.bank_name = clip(b.bankName, 60);
  if (b.accountNo !== undefined && String(b.accountNo).trim() !== '') {
    const a = String(b.accountNo).replace(/\s/g, '');
    if (!/^\d{9,18}$/.test(a)) throw err(400, 'The account number is 9 to 18 digits.');
    if (b.accountNo2 !== undefined && String(b.accountNo2).replace(/\s/g, '') !== a) throw err(400, 'The two account numbers do not match.');
    out.account_no = a;
  }
  if (b.ifsc !== undefined) { const i = clip(b.ifsc, 11).toUpperCase(); if (i && !IFSC_RE.test(i)) throw err(400, 'An IFSC looks like SBIN0001234 (11 letters and numbers).'); out.ifsc = i; }
  if (needAll) {
    const m = { ...have, ...out };
    if (!m.aadhaar_last4) throw err(400, 'Type your 12-digit Aadhaar number.');
    if (!m.aadhaar_front || !m.aadhaar_back) throw err(400, 'Add the front and back photo of your Aadhaar.');
    if (!m.pan) throw err(400, 'Type your PAN.');
    if (!m.pan_name || m.pan_name.length < 2) throw err(400, 'Type your name as it is on the PAN card.');
    if (!m.pan_photo) throw err(400, 'Add a photo of your PAN card.');
    if (m.pref === 'upi') { if (!m.upi) throw err(400, 'Type your UPI ID.'); }
    else if (m.pref === 'bank') {
      if (!m.bank_holder || !m.bank_name || !m.account_no || !m.ifsc) throw err(400, 'Fill in the bank details: name, bank, account number and IFSC.');
      if (!m.passbook_photo) throw err(400, 'Add a photo of the passbook or a cancelled cheque.');
    } else throw err(400, 'Pick how you want to be paid: UPI or bank.');
  }
  return out;
}
const PAYOUT_COLS = ['pref', 'upi', 'bank_holder', 'bank_name', 'account_no', 'ifsc', 'passbook_photo'];
const FIELD_COLS = ['aadhaar_last4', 'pan', 'pan_name', ...PAYOUT_COLS];

export function savePayTo(d, user, b = {}, now = Date.now()) {
  if (!['retailer', 'electrician', 'partner', 'stockist'].includes(user.role)) throw err(403, 'This is for retailers and electricians.');
  if (!['upi', 'bank'].includes(b.pref)) throw err(400, 'Pick UPI or bank.');
  const have = ensureRow(d, user.id);
  const pick = b.pref === 'upi' ? { pref: 'upi', upi: b.upi ?? '' }
    : { pref: 'bank', bankHolder: b.bankHolder ?? '', bankName: b.bankName ?? '', accountNo: b.accountNo, accountNo2: b.accountNo2 ?? '', ifsc: b.ifsc ?? '' };
  if (String(b.pan ?? '').trim()) pick.pan = b.pan;
  const out = readForm(pick, have, { needAll: false }); const m = { ...have, ...out };
  if (m.pref === 'upi' && !m.upi) throw err(400, 'Type your UPI ID.');
  if (m.pref === 'bank' && (!m.bank_holder || !m.account_no || !m.ifsc)) throw err(400, 'Fill in the account holder name, account number and IFSC.');
  const changed = Object.keys(out).filter((k) => String(out[k] ?? '') !== String(have[k] ?? ''));
  if (changed.length) d.transaction(() => {
    d.prepare(`UPDATE kyc SET ${changed.map((c) => `${c}=?`).join(', ')}, bank_check='', name_at_bank='', status=CASE WHEN status='approved' THEN 'submitted' ELSE status END,
      consent_at=COALESCE(consent_at, ?), updated_at=? WHERE user_id=?`).run(...changed.map((c) => out[c]), sqlNow(now), sqlNow(now), user.id);
    syncUser(d, user.id);
    audit(`user:${user.id}`, 'kyc.payto', { id: user.id, changed });
  })();
  return { ok: true, kyc: view(rowOf(d, user.id)) };
}
const forgetCheck = (d, userId, cols) => { if (cols.some((c) => PAYOUT_COLS.includes(c))) d.prepare("UPDATE kyc SET bank_check='', name_at_bank='' WHERE user_id=?").run(userId); };

// Member sends (or sends again) the form.
export function submit(d, user, b = {}, now = Date.now()) {
  if (!['retailer', 'electrician', 'partner', 'stockist'].includes(user.role)) throw err(403, 'KYC is for retailers and electricians.');
  if (b.consent !== true) throw err(400, 'Tick the box to agree, so we can keep these details.');
  const have = ensureRow(d, user.id);
  const out = readForm(b, have, { needAll: true });
  const changed = Object.keys(out).filter((k) => String(out[k] ?? '') !== String(have[k] ?? ''));
  // Approved and nothing changed: stays approved.
  let status = have.status;
  if (have.status !== 'approved' || changed.length || have.pending_change) status = 'submitted';
  const t = sqlNow(now);
  d.transaction(() => {
    const cols = Object.keys(out);
    if (cols.length) d.prepare(`UPDATE kyc SET ${cols.map((c) => `${c}=?`).join(', ')} WHERE user_id=?`).run(...cols.map((c) => out[c]), user.id);
    d.prepare('UPDATE kyc SET status=?, consent_at=?, consent_ver=?, submitted_at=CASE WHEN ?=status THEN submitted_at ELSE ? END, reason=CASE WHEN ?=\'submitted\' THEN \'\' ELSE reason END, pending_change=0, updated_at=? WHERE user_id=?')
      .run(status, t, CONSENT_VER, status, t, status, t, user.id);
    forgetCheck(d, user.id, changed);
    syncUser(d, user.id);
    audit(`user:${user.id}`, 'kyc.submit', { id: user.id, changed, status });
  })();
  return { ok: true, kyc: view(rowOf(d, user.id)) };
}

// A photo from the member or from an admin on the member's behalf.
export function savePhoto(d, userId, kind, buf, { by = '', admin = false } = {}) {
  if (!PHOTO_KINDS.includes(kind)) throw err(400, 'Which photo is this?');
  const have = ensureRow(d, userId);
  const name = saveFile(buf);
  d.transaction(() => {
    d.prepare(`UPDATE kyc SET ${kind}=?, updated_at=? WHERE user_id=?`).run(name, sqlNow(), userId);
    // A new photo after approval: the member must send the form again (or the admin re-checks).
    if (have.status === 'approved' && !admin) d.prepare('UPDATE kyc SET pending_change=1 WHERE user_id=?').run(userId);
    if (have.status === 'approved' && admin && PAYOUT_COLS.includes(kind)) d.prepare("UPDATE kyc SET status='submitted', submitted_at=? WHERE user_id=?").run(sqlNow(), userId);
    if (admin) audit(by, 'kyc.photo', { id: userId, field: kind, from: have[kind] ? 'a photo' : '', to: 'new photo' });
  })();
  if (have[kind]) removeFile(have[kind]);
  return { ok: true, name, kyc: view(rowOf(d, userId)) };
}

export function adminEdit(d, userId, b = {}, by) {
  const u = d.prepare('SELECT id, role FROM users WHERE id=?').get(userId);
  if (!u) throw err(404, 'No such member.');
  const have = ensureRow(d, userId);
  const out = readForm(b, have, { needAll: false });
  const changed = Object.keys(out).filter((k) => String(out[k] ?? '') !== String(have[k] ?? ''));
  d.transaction(() => {
    for (const c of changed) {
      d.prepare(`UPDATE kyc SET ${c}=?, updated_at=? WHERE user_id=?`).run(out[c], sqlNow(), userId);
      const hide = c === 'account_no' ? maskTail : (v) => v;
      audit(by, 'kyc.edit', { id: userId, field: c, from: hide(have[c] || ''), to: hide(out[c] || '') });
    }
    forgetCheck(d, userId, changed);
    if (changed.length && have.status === 'none') d.prepare("UPDATE kyc SET status='submitted', submitted_at=? WHERE user_id=?").run(sqlNow(), userId);
    const money = changed.filter((c) => PAYOUT_COLS.includes(c) || c === 'pan');
    if (money.length && have.status === 'approved') {
      d.prepare("UPDATE kyc SET status='submitted', submitted_at=? WHERE user_id=?").run(sqlNow(), userId);
      audit(by, 'kyc.back_to_review', { id: userId, changed: money });
    }
    syncUser(d, userId);
  })();
  return { ok: true, changed, kyc: view(rowOf(d, userId)) };
}

export const REJECT_REASONS = ['Photo not clear', 'Name does not match', 'PAN not valid', 'Bank details wrong', 'Other'];
export function decide(d, userId, { status, reason = '', by, now = Date.now() }) {
  const r = rowOf(d, userId);
  if (!r || r.status === 'none') throw err(400, 'This member has not sent KYC yet.');
  if (!['approved', 'rejected'].includes(status)) throw err(400, 'Approve or reject.');
  const why = clip(reason, 200);
  if (status === 'rejected' && why.length < 3) throw err(400, 'Say why it is rejected: the member sees this.');
  if (status === 'approved') {
    const missing = !r.aadhaar_last4 ? 'Aadhaar' : !r.pan ? 'PAN' : r.pref === 'bank' ? (!r.account_no || !r.ifsc ? 'bank details' : '') : r.pref === 'upi' ? (!r.upi ? 'UPI ID' : '') : 'payout choice';
    if (missing) throw err(400, `Can't approve: the ${missing} is missing.`);
  }
  d.prepare('UPDATE kyc SET status=?, reason=?, decided_by=?, decided_at=?, pending_change=0, updated_at=? WHERE user_id=?').run(status, status === 'approved' ? '' : why, by, sqlNow(now), sqlNow(now), userId);
  audit(by, `kyc.${status === 'approved' ? 'approve' : 'reject'}`, { id: userId, from: r.status, to: status, reason: why });
  return { ok: true, kyc: view(rowOf(d, userId)) };
}

export function reveal(d, userId, by, field = 'account_no') {
  const r = rowOf(d, userId);
  if (field === 'pan') {
    const pan = r?.pan || d.prepare('SELECT pan FROM users WHERE id=?').get(userId)?.pan || '';
    if (!pan) throw err(404, 'No PAN on file.');
    audit(by, 'kyc.reveal', { id: userId, field: 'pan' });
    return { ok: true, pan };
  }
  if (!r?.account_no) throw err(404, 'No account number on file.');
  audit(by, 'kyc.reveal', { id: userId, field: 'account_no' });
  return { ok: true, accountNo: r.account_no };
}

// Member changed UPI / PAN on the Profile screen: mirror it into KYC.
export function profileChanged(d, userId, { upi, pan }) {
  if (pan) samePanCheck(d, userId);
  const r = rowOf(d, userId); if (!r) return;
  const set = {}; if (upi !== undefined && upi !== r.upi) set.upi = upi; if (pan !== undefined && pan !== r.pan) set.pan = pan;
  const cols = Object.keys(set); if (!cols.length) return;
  d.prepare(`UPDATE kyc SET ${cols.map((c) => `${c}=?`).join(', ')}, status=CASE WHEN status='approved' THEN 'submitted' ELSE status END, updated_at=? WHERE user_id=?`).run(...cols.map((c) => set[c]), sqlNow(), userId);
  forgetCheck(d, userId, cols);
  audit(`user:${userId}`, 'kyc.profile', { id: userId, changed: cols });
}

// Cash-out gate. Null = fine, else the reason in plain words.
export function payoutBlock(d, user, s = settings(d)) {
  if (Number(s.kycForPayout) !== 1) return null;
  const r = rowOf(d, user.id);
  const st = r?.status || 'none';
  if (st === 'approved') return null;
  if (st === 'submitted') return 'Your KYC is under review. You can cash out once %FIRM% approves it.';
  if (st === 'rejected') return `Your KYC was not approved${r.reason ? ` (${r.reason})` : ''}. Fix it in KYC & payout details, then cash out.`;
  return 'Finish your KYC (Aadhaar, PAN and bank or UPI) to cash out. Open Wallet > KYC & payout details.';
}

export function ownsFile(d, userId, name) {
  const r = rowOf(d, userId); if (!r) return false;
  return PHOTO_KINDS.some((k) => r[k] && r[k] === path.basename(String(name)));
}

// Delete my data: the row and every photo go.
export function wipe(d, userId) {
  const r = rowOf(d, userId);
  if (r) for (const k of PHOTO_KINDS) if (r[k]) removeFile(r[k]);
  d.prepare('DELETE FROM kyc WHERE user_id=?').run(userId);
}

export const FIELDS = FIELD_COLS;
