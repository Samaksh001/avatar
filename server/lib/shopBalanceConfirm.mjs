import path from 'node:path';
import { readFileSync } from 'node:fs';
import * as Store from './account-confirmation/accountConfirmationStore.mjs';
import { recordAnswer } from './account-confirmation/confirmationService.mjs';
import { ownerPhone, scanSms } from './ownerLeadAlert.mjs';
import { mobileOf } from './complaintSms.mjs';
import { underTest } from './testRun.mjs';
import { todayIndiaYmd, indiaYmdOf, round2 } from './util.mjs';
import { DATA_ROOT } from '../appPaths.mjs';

export const CHANNEL = 'shop_app';
export const CAPACITIES = ['Owner', 'Partner', 'Manager', 'Accountant'];
const MAX_A_DAY = 5;
const rupees = (n) => `Rs ${Math.abs(round2(n)).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
const owedOf = (snapshot) => round2(-Store.paiseToRupees(snapshot?.closing_balance_paise));
export const sideWords = (owed) => (owed > 0.5 ? 'to pay' : owed < -0.5 ? 'advance' : 'nil');

function answersOf(acc) {
  return Store.listRequests({ firm: acc.firm, retailerLedgerName: acc.ledger })
    .filter((r) => r.channel === CHANNEL && ['Confirmed', 'Disputed', 'Reconciled'].includes(r.status));
}
function answerOut(r) {
  const s = Store.getSnapshot(r.snapshot_id);
  const a = Store.listAcceptancesForRequest(r.id)[0];
  return { id: r.id, status: r.status, balance: owedOf(s), asOf: s?.cutoff_date || '', at: a?.accepted_at || r.updated_at, by: a?.authorized_name || '', number: s?.statement_number || '',
    said: a?.response_type === 'partial' && Number(a.disputed_amount_paise) ? round2(-Store.paiseToRupees(a.confirmed_amount_paise)) : null };
}

export function confirmState(acc, owed) {
  const rows = answersOf(acc).sort((a, b) => b.id - a.id).slice(0, 10).map(answerOut);
  const last = rows[0] || null;
  const today = todayIndiaYmd();
  const same = !!last && Math.abs(last.balance - owed) <= 0.5;
  const done = same && indiaYmdOf(last.at) === today;
  const terms = Store.getActiveTerms('en');
  return { ok: true, balance: owed, today, last, rows, done, capacities: CAPACITIES, terms: terms ? { id: terms.id, title: terms.title, text: terms.content, reviewed: terms.legal_review_status === 'approved' } : null };
}

export function balanceSmsText({ shop, ok, owed, said, by, date }) {
  const d = `${date.slice(6, 8)}/${date.slice(4, 6)}/${date.slice(2, 4)}`;
  const tail = `${ok ? '' : said != null ? ` Shop says ${rupees(said)} ${sideWords(said)}.` : ' Shop says it is different.'} By ${String(by).replace(/[^\x20-\x7e]/g, '').trim().slice(0, 20) || 'the shop'}. -Avatar`;
  const mid = ok ? ` CONFIRMED balance ${rupees(owed)} ${sideWords(owed)}, ${d}.` : ` DISAGREES with balance ${rupees(owed)} ${sideWords(owed)}, ${d}.`;
  const name = String(shop).replace(/^\d+\s+/, '').replace(/[^\x20-\x7e]/g, '').trim();
  return `${name.slice(0, Math.max(8, 160 - mid.length - tail.length))}${mid}${tail}`.slice(0, 160);
}

export function smsPlan(users = null) {
  let cfg = null;
  try { cfg = JSON.parse(readFileSync(path.join(DATA_ROOT, 'balance-sms.json'), 'utf8')); } catch { cfg = null; }
  if (cfg?.on !== true) return { on: false, to: [] };
  const listed = (Array.isArray(cfg.to) ? cfg.to : []).map(mobileOf).filter(Boolean);
  const own = listed.length ? '' : mobileOf(ownerPhone({}, users) || '');
  return { on: true, to: [...new Set(listed.length ? listed : own ? [own] : [])].slice(0, 5) };
}
async function smsOffice(text, deps) {
  const plan = (deps.smsPlan || smsPlan)();
  if (!plan.on) return 'off';
  if (!deps.sendSms && underTest()) return 'test run';
  if (!plan.to.length) return 'no number';
  const out = [];
  for (const to of plan.to) { try { out.push((await (deps.sendSms || scanSms)({ to, body: text })).status); } catch { out.push('failed'); } }
  return out.join(', ');
}

const busy = new Set(); 
export async function answerBalance(acc, body, { owed, meta = {}, tellStaff = () => {}, deps = {} } = {}) {
  const ok = body?.answer === 'yes';
  if (!ok && body?.answer !== 'no') return { ok: false, error: 'Say if the balance is right or not.' };
  const by = String(body?.name || '').replace(/\s+/g, ' ').trim().slice(0, 80);
  if (by.length < 2) return { ok: false, error: 'Write your name.' };
  const as = String(body?.capacity || '');
  if (!CAPACITIES.includes(as)) return { ok: false, error: 'Pick who you are: owner, partner, manager or accountant.' };
  if (body?.accepted !== true) return { ok: false, error: 'Tick the box first.' };
  if (!Number.isFinite(owed)) return { ok: false, status: 503, error: 'The balance cannot be read just now. Please try again in a few minutes.' };
  if (typeof body?.seen !== 'number' || Math.abs(body.seen - owed) > 0.5) return { ok: false, status: 409, code: 'changed', balance: owed, error: 'Your balance has just changed. Please look at the new amount and answer again.' };
  let said = null; const note = String(body?.note || '').trim().slice(0, 500);
  if (!ok) {
    if (body?.amount !== '' && body?.amount != null) {
      said = round2(Number(body.amount));
      if (!Number.isFinite(said) || Math.abs(said) > 1e9) return { ok: false, error: 'Write the amount in rupees.' };
      if (Math.abs(said - owed) <= 0.5) return { ok: false, error: 'That is the same as our balance. Press "Yes, it is right" instead.' };
    }
    if (said == null && note.length < 5) return { ok: false, error: 'Write the balance in your books, or what is different.' };
  }
  const key = `${acc.firm}\u0000${acc.ledger}`;
  if (busy.has(key)) return { ok: false, status: 409, error: 'Your answer is being saved. Please wait.' };
  busy.add(key);
  try {
    const state = confirmState(acc, owed);
    if (!state.terms) return { ok: false, status: 503, error: 'This is not ready yet. Please ask the Avatar office.' };
    if (ok && state.done && state.last.status === 'Confirmed') return { ok: true, already: true, state };
    if (state.rows.filter((r) => indiaYmdOf(r.at) === state.today).length >= MAX_A_DAY) return { ok: false, status: 429, error: 'You have answered a few times today. Please call the Avatar office.' };
    const snap = await (deps.generateSnapshot || (await import('./account-confirmation/statementSnapshotService.mjs')).generateSnapshot)({ firm: acc.firm, retailerLedgerName: acc.ledger, cutoffDate: state.today, generatedBy: 'Shop app' });
    if (!snap.ok) return { ok: false, status: 503, error: snap.code === 'stale_sync' ? 'Avatar’s books are being updated just now. Please try again later today.' : 'Could not save your answer. Please try again.' };
    const snapshot = Store.getSnapshot(snap.snapshotId);
    if (Math.abs(owedOf(snapshot) - owed) > 0.5) return { ok: false, status: 409, code: 'changed', balance: owedOf(snapshot), error: 'Your balance has just changed. Please look at the new amount and answer again.' };
    const requestId = Number(Store.createRequest({ firm: acc.firm, retailerLedgerName: acc.ledger, retailerId: snapshot.retailer_id, snapshotId: snapshot.id, status: 'Viewed', channel: CHANNEL, createdBy: 'Shop app' }));
    const saved = recordAnswer({ request: Store.getRequest(requestId), snapshot, termsId: state.terms.id, ok, by, as, note, saidPaise: said == null ? null : Store.rupeesToPaise(-said), meta, deviceId: 'shop app' });
    const title = ok ? 'Balance confirmed' : 'Balance not agreed';
    const line = ok ? `${acc.ledger} confirmed ${rupees(owed)} ${sideWords(owed)}` : `${acc.ledger} does not agree with ${rupees(owed)} ${sideWords(owed)}${said != null ? `, says ${rupees(said)} ${sideWords(said)}` : ''}${note ? `: ${note.slice(0, 100)}` : ''}`;
    try { tellStaff(title, line); } catch {  }
    const sms = await smsOffice(balanceSmsText({ shop: acc.ledger, ok, owed, said, by, date: state.today }), deps);
    try { Store.appendAuditEvent({ requestId, actorType: 'system', actorId: 'shop app', action: 'office_sms', metadata: { result: sms } }); } catch {  }
    return { ok: true, status: 200, saved: saved.status, state: confirmState(acc, owed) };
  } finally { busy.delete(key); }
}
