import path from 'node:path';
import { existsSync } from 'node:fs';
import { openMetaDb, ensureSchemaOnce, createTableUnlessSynced } from './metaDbRuntime.mjs';
import { scanConfig } from './scanBridge.mjs';
import { safeFetch, underTest } from './testRun.mjs';
import { DATA_ROOT } from '../appPaths.mjs';
import { profile } from './companyProfile.mjs';

let cached = null;
function ensureSchema(d) {
  createTableUnlessSynced(d, 'complaint_sms', 'CREATE TABLE IF NOT EXISTS complaint_sms (complaint_id INTEGER PRIMARY KEY, phone TEXT NOT NULL, status TEXT NOT NULL, error TEXT, created_at TEXT NOT NULL)');
  const have = new Set(d.prepare('PRAGMA table_info(complaint_sms)').all().map((c) => c.name));
  if (!have.has('scan_id')) d.exec('ALTER TABLE complaint_sms ADD COLUMN scan_id INTEGER');
  if (!have.has('sent_at')) d.exec('ALTER TABLE complaint_sms ADD COLUMN sent_at TEXT');
}
function db() { if (!cached) cached = openMetaDb(); ensureSchemaOnce(cached, ensureSchema); return cached; }

export function mobileOf(phone) {
  const d = String(phone || '').replace(/\D/g, '').replace(/^(91|0)(?=[6-9]\d{9}$)/, '');
  return /^[6-9]\d{9}$/.test(d) ? d : '';
}

export function complaintSmsText({ reference, happyCode }) {
  const code = /^\d{4,8}$/.test(String(happyCode || '')) ? ` Happy Code ${happyCode}: give it to the technician only after your product is repaired.` : '';
  const p = profile();
  const who = String(p.company.legalName || p.app.name || '').trim().slice(0, 30);
  return `${who}: your complaint ${String(reference || '').slice(0, 24)} is registered.${code}`.slice(0, 160);
}

export function complaintSmsOff() { return existsSync(path.join(DATA_ROOT, 'complaint-sms-off')); }

async function scanSms({ to, body }) {
  const cfg = scanConfig();
  if (!cfg.secret || !cfg.url) return { status: 'not_set_up', error: 'Loyalty is not running on this server.' };
  try {
    const res = await safeFetch()(`${cfg.call || cfg.url}/api/bridge/sms-notice`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-scan-secret': cfg.secret },
      body: JSON.stringify({ to, body, kind: 'complaint' }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) return { status: 'failed', error: data?.error || `HTTP ${res.status}` };
    return data?.status === 'dev' ? { status: 'failed', error: 'Loyalty has no phone linked to send SMS' } : { status: 'queued', error: null, scanId: Number(data?.id) || null };
  } catch (e) {
    return { status: 'failed', error: String(e?.message || e) };
  }
}

export async function smsComplaintCustomer({ complaintId, phone, reference, happyCode, again = false }, deps = {}) {
  try {
    const id = Number(complaintId);
    const to = mobileOf(phone);
    if (!(id > 0)) return { status: 'skipped', why: 'no complaint' };
    if (!to) return { status: 'skipped', why: 'no mobile number' };
    if (!deps.sendSms && underTest()) return { status: 'skipped', why: 'test run' };
    if ((deps.off ?? complaintSmsOff)()) return { status: 'skipped', why: 'switched off' };
    const d = deps.db || db();
    if (deps.db) ensureSchema(d);
    if (again) d.prepare('DELETE FROM complaint_sms WHERE complaint_id = ?').run(id); // the office asked for it once more
    const ins = d.prepare('INSERT OR IGNORE INTO complaint_sms (complaint_id, phone, status, created_at) VALUES (?, ?, ?, ?)').run(id, to, 'pending', new Date().toISOString());
    if (!ins.changes) return { status: 'already' };
    const save = d.prepare('UPDATE complaint_sms SET status = ?, error = ?, scan_id = ? WHERE complaint_id = ?');
    const later = deps.sendSms ? null : smsChecker(d);
    let sms;
    try { sms = await (deps.sendSms || scanSms)({ to, body: complaintSmsText({ reference, happyCode }) }); } catch (e) { sms = { status: 'failed', error: String(e?.message || e) }; }
    save.run(sms.status, sms.error || null, sms.scanId || null, id);
    if (later && sms.status === 'queued') for (const s of [4, 20, 90]) setTimeout(() => { later().catch(() => undefined); }, s * 1000).unref?.();
    return { status: sms.status, error: sms.error || null };
  } catch (e) {
    return { status: 'failed', error: String(e?.message || e) };
  }
}

async function scanStatus(ids) {
  const cfg = scanConfig();
  if (!cfg.secret || !cfg.url) return [];
  const res = await safeFetch()(`${cfg.call || cfg.url}/api/bridge/sms-notice/status?ids=${ids.join(',')}`, { headers: { 'x-scan-secret': cfg.secret }, signal: AbortSignal.timeout(8000) });
  if (!res.ok) return [];
  return (await res.json().catch(() => ({})))?.rows || [];
}

export function smsChecker(d, ask = scanStatus) {
  const open = d.prepare("SELECT complaint_id, scan_id FROM complaint_sms WHERE status = 'queued' AND scan_id IS NOT NULL ORDER BY complaint_id DESC LIMIT 50");
  const save = d.prepare("UPDATE complaint_sms SET status = ?, error = ?, sent_at = ? WHERE scan_id = ? AND status = 'queued'");
  return async () => {
    const rows = open.all();
    if (!rows.length) return 0;
    const wanted = new Set(rows.map((r) => Number(r.scan_id)));
    let n = 0;
    for (const a of await ask([...wanted])) {
      if (!wanted.has(Number(a.id))) continue;
      if (a.status === 'sent') n += save.run('sent', null, a.doneAt || new Date().toISOString(), a.id).changes;
      else if (a.status === 'failed' || a.status === 'expired') n += save.run('failed', a.status === 'expired' ? 'The SMS phone was off for a day' : String(a.error || 'The SMS phone could not send it'), null, a.id).changes;
    }
    return n;
  };
}

let checkedAt = 0;
export function complaintSmsRows() {
  const d = db();
  const out = new Map(d.prepare('SELECT * FROM complaint_sms').all().map((r) => [Number(r.complaint_id), r]));
  if (!underTest() && Date.now() - checkedAt > 20_000 && [...out.values()].some((r) => r.status === 'queued' && r.scan_id)) {
    checkedAt = Date.now();
    smsChecker(d)().catch(() => undefined);
  }
  return out;
}

export function smsForOffice(row, { phone, codeChangedAt } = {}) {
  const now = mobileOf(phone);
  if (!row) return { state: 'none', at: 0, why: now ? '' : 'No proper 10-digit mobile number' };
  const at = Date.parse(row.sent_at || row.created_at) || 0;
  const state = row.status === 'sent' ? 'sent' : row.status === 'queued' ? 'waiting' : row.status === 'pending' ? 'unknown' : 'failed';
  return {
    state, at, why: state === 'failed' ? String(row.error || '').slice(0, 160) : '',
    oldCode: !!codeChangedAt && Date.parse(codeChangedAt) > Date.parse(row.created_at),
    otherNumber: !!now && now !== row.phone,
  };
}
