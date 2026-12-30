import React, { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { EmptyState, Field, FilterChips, InlineError, ListRow, MCard, MInput, Notice, Pill, SectionTitle, Skeleton, StatusText, BigButton, type Tone } from '../mobile/ui';
import { inr, inrDrCr, displayDate, isoToTimeAgo } from '../utils/format';
import { checkPromise, promiseMinDate } from '../utils/promiseCheck';
import { shareFile } from '../mobile/share';
import { api, fyToDate, monthsBack, SignedOut, type Account, type Bill, type Scheme } from './api';
import { CreditNote, money, plainVoucher, useLoad, VoucherSheet, waNumber, type SignedOutFn, type VoucherRef } from './shared';
import { indiaDateLabel, indiaIsoDate } from '../utils/indiaDate';
import { useLang, useT } from './lang';
import { useElectrical, useWord } from '../app/company';
import { MeterCard } from './home';
import { PayOnlineCard } from './payOnline';
import { BalanceConfirmCard } from './balanceConfirm';

const STAGE_TONE: Record<string, Tone> = { 'Under review': 'amber', Confirmed: 'blue', Dispatched: 'purple', Delivered: 'green', Cancelled: 'red', Draft: 'ink' };

function BalanceCard({ account }: { account: Account | null }) {
  if (!account) return <Skeleton rows={2} />;
  const owes = account.balance > 0.5;
  const used = account.creditLimit ? Math.min(100, Math.max(0, (account.balance / account.creditLimit) * 100)) : 0;
  return (
    <MCard className="space-y-3 p-4">
      <div className="flex items-end justify-between gap-3">
        <div>
          <div className="text-[12px] font-semibold uppercase tracking-wide text-[var(--text-4)]">{owes ? 'You owe' : account.balance < -0.5 ? 'In your favour' : 'Balance'}</div>
          <div className={`text-[28px] font-bold leading-tight ${owes ? 'text-[var(--bad)]' : 'text-[var(--ok)]'}`}>{inr(Math.abs(account.balance))}</div>
        </div>
        {account.creditLimit != null && (
          <div className="text-right text-[12px] text-[var(--text-3)]">
            <div>Credit limit <b className="text-[var(--text)]">{inr(account.creditLimit)}</b></div>
            <div>Available <b className={account.availableCredit ? 'text-[var(--ok)]' : 'text-[var(--bad)]'}>{inr(account.availableCredit || 0)}</b></div>
            <CreditNote n={account.notBilled?.count} />
          </div>
        )}
      </div>
      {account.creditLimit != null && account.creditLimit > 0 && (
        <div className="h-2 overflow-hidden rounded-full bg-[var(--surface-3)]"><div className={`h-full ${used >= 100 ? 'bg-[var(--bad)]' : used > 80 ? 'bg-[var(--warn)]' : 'bg-[var(--ok)]'}`} style={{ width: `${used}%` }} /></div>
      )}
      <div className="text-[11px] text-[var(--text-4)]">As of {isoToTimeAgo(account.asOf)}{account.lastBillDate ? ` · last bill ${displayDate(account.lastBillDate)}` : ''}</div>
    </MCard>
  );
}

function SchemeList({ schemes }: { schemes: Scheme[] }) {
  if (!schemes.length) return <EmptyState title="No running schemes" sub="New schemes will show here." />;
  return (
    <MCard>{schemes.map((s) => (
      <ListRow key={s.id} title={s.name}
        subtitle={<span>{s.on}{s.target ? ` · target ${s.target}` : ''}{s.gift ? ` · ${s.gift}` : ''}</span>}
        right={<Pill tone="purple">till {displayDate(String(s.to).replace(/-/g, ''))}</Pill>} />
    ))}</MCard>
  );
}

type Period = 'fy' | '3m' | '1m';
type AccTab = 'bills' | 'payments' | 'statement' | 'promise';
const periodRange = (p: Period) => (p === 'fy' ? fyToDate() : monthsBack(p === '3m' ? 3 : 1));
const fileSafe = (s: string) => s.replace(/[^\p{L}\p{M}\p{N} ._&-]+/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, 60) || 'Avatar';

export function AccountScreen({ account, onSignedOut, onSignOut }: { account: Account | null; onSignedOut: SignedOutFn; onSignOut?: () => void }) {
  const word = useWord(), electrical = useElectrical();
  const t = useT();
  const [sp, setSp] = useSearchParams();
  const [promised, setPromised] = useState(0);
  const tab = (['bills', 'payments', 'statement', 'promise'].includes(sp.get('tab') || '') ? sp.get('tab') : 'bills') as AccTab;
  const [period, setPeriod] = useState<Period>('fy');
  const [voucher, setVoucher] = useState<VoucherRef | null>(null);
  const range = periodRange(period);
  return (
    <div className="space-y-3">
      <MeterCard account={account} />
      <div className="grid grid-cols-2 gap-2">
        <Link to="/r/chat" className="flex min-h-11 items-center rounded-[var(--r-lg)] border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-[13px] font-semibold leading-tight text-[var(--accent-text)]">{t('Chat with Avatar')}</Link>
        <Link to="/r/ads" className="flex min-h-11 items-center rounded-[var(--r-lg)] border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-[13px] font-semibold leading-tight text-[var(--accent-text)]">{t('Boards & display')}</Link>
        <Link to="/r/profile" className="flex min-h-11 items-center rounded-[var(--r-lg)] border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-[13px] font-semibold leading-tight text-[var(--accent-text)]">{t('My shop details')}</Link>
        <Link to="/r/help" className="flex min-h-11 items-center rounded-[var(--r-lg)] border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-[13px] font-semibold leading-tight text-[var(--accent-text)]">{t('Complaints & warranty')}</Link>
        <button type="button" onClick={() => { setSp({ tab: 'statement' }); window.setTimeout(() => document.getElementById('balance-confirm')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 150); }} className="col-span-2 flex min-h-11 items-center rounded-[var(--r-lg)] border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-left text-[13px] font-semibold leading-tight text-[var(--accent-text)]">{t('Confirm your balance')}</button>
        <Link to="/r/settings" className="col-span-2 flex min-h-11 items-center justify-between rounded-[var(--r-lg)] border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-[13px] font-semibold leading-tight text-[var(--accent-text)]">{t('Settings and log out')}<span aria-hidden>→</span></Link>
      </div>
      <FilterChips<AccTab> value={tab} onChange={(v) => setSp(v === 'bills' ? {} : { tab: v })} options={[{ key: 'bills', label: t('Bills') }, { key: 'payments', label: t('Payments') }, { key: 'statement', label: t('Statement') }, { key: 'promise', label: t('Pay / promise') }]} />
      {tab !== 'promise' && <FilterChips<Period> value={period} onChange={setPeriod} options={[{ key: 'fy', label: t('This year') }, { key: '3m', label: t('3 months') }, { key: '1m', label: t('This month') }]} />}
      {tab === 'bills' && <BillsTab range={range} account={account} onSignedOut={onSignedOut} onOpen={setVoucher} />}
      {tab === 'payments' && <StatementTab range={range} onSignedOut={onSignedOut} onOpen={setVoucher} paymentsOnly />}
      {tab === 'statement' && <div id="balance-confirm" className="scroll-mt-28"><BalanceConfirmCard onSignedOut={onSignedOut} /></div>}
      {tab === 'statement' && <StatementTab range={range} onSignedOut={onSignedOut} onOpen={setVoucher} />}
      {tab === 'promise' && (
        <>
          <PayOnlineCard balance={account?.balance || 0} onSignedOut={onSignedOut} />
          <PayCard onSignedOut={onSignedOut} />
          <PromiseTab account={account} onSignedOut={onSignedOut} onSent={() => setPromised((n) => n + 1)} />
          <MyPromises tick={promised} onSignedOut={onSignedOut} />
        </>
      )}
      <VoucherSheet open={voucher} onClose={() => setVoucher(null)} onSignedOut={onSignedOut} />
      {onSignOut && <button type="button" onClick={onSignOut} className="mt-4 w-full rounded-full border border-[var(--border)] py-3 text-[13.5px] font-semibold text-[var(--text-3)]">{t('Sign out')}</button>}
      { }
      <div className="mt-3 flex justify-center gap-4 text-[12.5px] font-semibold text-[var(--text-3)]">
        <a href="/privacy" className="underline">{t('Privacy policy')}</a>
        <a href="/delete-account" className="underline">{t('Delete my account')}</a>
      </div>
      { }
      <div className="mt-2 flex justify-center">
        {electrical && <a href="/start?switch=1" className="inline-flex min-h-11 items-center px-4 text-[12.5px] font-semibold text-[var(--accent-text)] underline">{word(t('Shop or electrician? Switch app'))}</a>}
      </div>
    </div>
  );
}

function PdfButton({ label, make }: { label: string; make: () => Promise<{ bytes: Uint8Array; name: string; text: string }> }) {
  const { t, line } = useLang();
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');
  async function go() {
    setBusy(true); setNote('');
    try {
      const { bytes, name, text } = await make();
      const out = await shareFile(bytes, name, 'application/pdf', text);
      if (out === 'downloaded') setNote('The PDF is saved on this phone.');
    } catch (e: any) { setNote(e?.message || 'Could not make the PDF.'); }
    finally { setBusy(false); }
  }
  return (
    <div>
      <button type="button" onClick={go} disabled={busy} className="w-full rounded-[var(--r-lg)] border border-[var(--border)] bg-[var(--surface)] px-4 py-3 text-[14px] font-semibold text-[var(--accent-text)] disabled:opacity-60">{busy ? t('Making the PDF…') : label}</button>
      {note && <div className="mt-1.5 text-[12px] text-[var(--text-3)]">{line(note)}</div>}
    </div>
  );
}

function billWhere(b: { dispatch?: string; transporter?: string; lr?: string; vehicle?: string; heldFor?: string }) {
  if (b.dispatch === 'to_send') return 'Being packed today';
  if (b.dispatch === 'not_sent' && b.heldFor?.startsWith('Delivery problem')) return b.heldFor;
  if (b.dispatch === 'not_sent') return `Not sent yet${b.heldFor ? ` · ${b.heldFor}` : ''}`;
  const how = [b.transporter, b.lr ? `LR ${b.lr}` : '', b.vehicle].filter(Boolean).join(' · ');
  return `Sent${how ? ` · ${how}` : ''}`;
}

function PaidText({ b }: { b: Bill }) {
  const t = useT();
  if (b.due == null) return null;
  if (b.due <= 0.5) return <StatusText tone="green">{t('Paid')}</StatusText>;
  if (b.due >= Math.abs(b.amount) - 0.5) return <StatusText tone="red">{t('Not paid')}</StatusText>;
  return <StatusText tone="amber">{t('{a} still due', { a: money(b.due) })}</StatusText>;
}

function BillsTab({ range, account, onSignedOut, onOpen }: { range: { from: string; to: string }; account: Account | null; onSignedOut: SignedOutFn; onOpen: (v: VoucherRef) => void }) {
  const { t, line } = useLang();
  const { data, error, loading, reload } = useLoad(() => api.bills(range.from, range.to), [range.from, range.to], onSignedOut);
  if (loading && !data) return <Skeleton rows={6} />;
  if (error) return <InlineError error={error} onRetry={reload} />;
  const rows = data?.rows || [];
  return (
    <div className="space-y-2">
      {rows.length > 0 && account && (
        <PdfButton label={t(rows.length === 1 ? 'Share {n} bill as PDF' : 'Share {n} bills as PDF', { n: rows.length })} make={async () => {
          const { salesListPdf } = await import('../mobile/statementPdf');
          const bytes = await salesListPdf({ ledgerName: account.shop, firmName: account.company, lines: rows.map((b) => ({ date: b.date, no: b.no, type: 'Bill', amount: b.amount })) });
          return { bytes, name: `Bills ${fileSafe(account.shop)}.pdf`, text: `${account.shop} · ${rows.length} bills` };
        }} />
      )}
      {rows.some((b) => b.due != null) && (
        <p className="px-1 text-[12px] leading-snug text-[var(--text-3)]">
          {account && account.balance > 0.5 ? t('Paid / not paid: your balance of {a} is counted against your newest bills; payments clear the oldest bills first.', { a: money(account.balance) }) : t('Nothing is due, so every bill is paid.')}
        </p>
      )}
      {!rows.length ? <EmptyState title={t('No bills in this period')} /> : (
        <MCard>{rows.map((b) => <ListRow key={b.id} title={b.no} subtitle={<span>{t('Bill')} · {displayDate(b.date)}{b.dispatch && <><br /><span className={b.dispatch === 'not_sent' ? 'font-semibold text-[var(--bad)]' : b.dispatch === 'to_send' ? 'font-semibold text-[var(--warn)]' : 'text-[var(--ok)]'}>{line(billWhere(b))}</span></>}</span>} right={money(b.amount)} rightSub={<PaidText b={b} />} tone="ink" onClick={() => onOpen({ id: b.id, no: b.no, type: b.type, cls: 'SALES' })} />)}</MCard>
      )}
    </div>
  );
}

function StatementTab({ range, onSignedOut, onOpen, paymentsOnly }: { range: { from: string; to: string }; onSignedOut: SignedOutFn; onOpen: (v: VoucherRef) => void; paymentsOnly?: boolean }) {
  const t = useT();
  const { data, error, loading, reload } = useLoad(() => api.statement(range.from, range.to), [range.from, range.to], onSignedOut);
  if (loading && !data) return <Skeleton rows={6} />;
  if (error) return <InlineError error={error} onRetry={reload} />;
  const st = data?.statement;
  if (!st) return <EmptyState title={t('No statement for this period')} />;
  const bal = (n: number) => inrDrCr(n, { money });
  const lines: any[] = [...(st.lines || [])].reverse();
  const shown = paymentsOnly ? lines.filter((l) => l.credit > 0 && plainVoucher(l.cls, l.voucherType, l.kind, true) === 'Payment received') : lines;
  const paid = shown.reduce((n, l) => n + (l.credit || 0), 0);
  return (
    <div className="space-y-2">
      {!paymentsOnly && (
        <>
          <PdfButton label={t('Share statement as PDF')} make={async () => {
            const { statementPdf } = await import('../mobile/statementPdf');
            const plain = { ...st, lines: (st.lines || []).map((l: any) => ({ ...l, voucherType: plainVoucher(l.cls, l.voucherType, l.kind, !l.debit) })) };
            const bytes = await statementPdf({ ledgerName: data!.shop, firmName: data!.company, from: range.from, to: range.to, statement: plain });
            return { bytes, name: `Statement ${fileSafe(data!.shop)}.pdf`, text: `${data!.shop} · statement ${displayDate(range.from)} to ${displayDate(range.to)}` };
          }} />
          <div className="grid grid-cols-2 gap-2">
            <MCard className="p-3"><div className="text-[11px] text-[var(--text-4)]">{t('Opening')}</div><div className="text-[16px] font-bold">{bal(st.opening)}</div></MCard>
            <MCard className="p-3"><div className="text-[11px] text-[var(--text-4)]">{t('Closing')}</div><div className={`text-[16px] font-bold ${st.closing < -0.5 ? 'text-[var(--bad)]' : ''}`}>{bal(st.closing)}</div></MCard>
          </div>
        </>
      )}
      {paymentsOnly && shown.length > 0 && <MCard className="p-3"><div className="text-[11px] text-[var(--text-4)]">{t('Paid in this period')}</div><div className="text-[18px] font-bold text-[var(--ok)]">{money(paid)}</div></MCard>}
      {!shown.length ? <EmptyState title={t(paymentsOnly ? 'No payments in this period' : 'No entries in this period')} /> : (
        <MCard>{shown.slice(0, 300).map((l, i) => (
          <ListRow key={i} title={`${t(plainVoucher(l.cls, l.voucherType, l.kind, !l.debit))} ${l.voucherNo || ''}`.trim()} subtitle={`${displayDate(l.date)}${paymentsOnly ? '' : ` · ${t('balance {a}', { a: bal(l.balance) })}`}`}
            right={l.debit ? `+ ${money(l.debit)}` : `− ${money(l.credit)}`} rightSub={t(l.debit ? 'you owe more' : 'you owe less')} tone={l.debit ? 'ink' : 'green'}
            onClick={l.voucherId ? () => onOpen({ id: l.voucherId, no: l.voucherNo || '', type: l.voucherType, cls: l.cls, kind: l.kind, credit: !l.debit }) : undefined} />
        ))}</MCard>
      )}
    </div>
  );
}

function PromiseTab({ account, onSignedOut, onSent }: { account: Account | null; onSignedOut: SignedOutFn; onSent?: () => void }) {
  const { t, line } = useLang();
  const [amount, setAmount] = useState('');
  const [date, setDate] = useState(() => indiaIsoDate(Date.now() + 86400_000));
  const [note, setNote] = useState('');
  const [overReason, setOverReason] = useState('');
  const check = checkPromise({ date, amount, balance: account && account.balance > 0.5 ? account.balance : null, overReason });
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ tone: Tone; text: string } | null>(null);
  async function send() {
    if (check.error) { setMsg({ tone: 'red', text: line(check.error.replace('the shop owes', 'you owe')) }); return; }
    setBusy(true); setMsg(null);
    try { await api.promise(Number(amount), date, note, check.over ? { confirmOver: true, overReason: overReason.trim() } : undefined); setMsg({ tone: 'green', text: t('Thank you. Avatar has your promise of {a} by {d}.', { a: inr(Number(amount)), d: displayDate(date.replace(/-/g, '')) }) }); setAmount(''); setNote(''); setOverReason(''); onSent?.(); }
    catch (e: any) { if (e instanceof SignedOut) onSignedOut(); else setMsg({ tone: 'red', text: t(e?.message || 'Could not send.') }); }
    finally { setBusy(false); }
  }
  return (
    <MCard className="space-y-3 p-4">
      <SectionTitle>{t('Promise to pay')}</SectionTitle>
      <p className="text-[13px] text-[var(--text-3)]">{account && account.balance > 0.5 ? t('Tell Avatar when you will pay (you owe {a}). It helps your next orders go through.', { a: inr(account.balance) }) : t('Tell Avatar when you will pay. It helps your next orders go through.')}</p>
      <Field label={t('Amount (₹)')}><MInput inputMode="decimal" pattern="[0-9]*[.]?[0-9]{0,2}" enterKeyHint="next" value={amount} onChange={(e) => setAmount(e.target.value.replace(/[^0-9.]/g, '').replace(/^(\d*\.?\d{0,2}).*$/, '$1'))} placeholder={t('e.g. 5000')} /></Field>
      <Field label={t('I will pay by')}><MInput type="date" min={promiseMinDate()} value={date} onChange={(e) => setDate(e.target.value)} /></Field>
      {check.over && <Field label={t('That is more than you owe. What is it for?')}><MInput value={overReason} onChange={(e) => setOverReason(e.target.value)} placeholder={t('For example: also the next order')} /></Field>}
      <Field label={t('Note (optional)')}><MInput value={note} onChange={(e) => setNote(e.target.value)} placeholder={t('Cheque, UPI, cash…')} /></Field>
      {msg && <Notice tone={msg.tone}>{line(msg.text)}</Notice>}
      <BigButton onClick={send} disabled={busy || !(Number(amount) > 0) || !date}>{busy ? t('Sending…') : t('Send promise')}</BigButton>
    </MCard>
  );
}

const PROMISE_TONE = (s: string): Tone => (s === 'Kept' ? 'green' : /^Part paid/.test(s) ? 'amber' : s === 'Waiting' ? 'blue' : s === 'Not kept' || s === 'Date passed' ? 'red' : 'ink');
function MyPromises({ tick, onSignedOut }: { tick: number; onSignedOut: SignedOutFn }) {
  const { t, line } = useLang();
  const p = useLoad(() => api.promises(), [tick], onSignedOut);
  if (p.loading && !p.data) return <Skeleton rows={2} />;
  if (p.error) return <InlineError error={p.error} onRetry={p.reload} />;
  const rows = p.data?.rows || [];
  return (
    <div>
      <SectionTitle>{t('Your promises')}</SectionTitle>
      {!rows.length ? <EmptyState title={t('No promises yet')} sub={t('Promises you send show here with what happened to them.')} /> : (
        <MCard>{rows.map((r) => (
          <ListRow key={r.id} title={t('{a} by {d}', { a: money(r.amount), d: indiaDateLabel(r.date) })}
            subtitle={`${r.madeBy === 'you' ? t('Made {d}', { d: indiaDateLabel(r.made) }) : t('Made {d} by {who}', { d: indiaDateLabel(r.made), who: t(r.madeBy) })}${r.note ? ` · ${r.note}` : ''}`}
            right={<StatusText tone={PROMISE_TONE(r.status)}>{line(r.status)}</StatusText>} />
        ))}</MCard>
      )}
    </div>
  );
}

function copyText(text: string): Promise<boolean> {
  try { return navigator.clipboard.writeText(text).then(() => true, () => false); } catch { return Promise.resolve(false); }
}
function CopyRow({ label, value }: { label: string; value: string }) {
  const t = useT();
  const [done, setDone] = useState(false);
  return (
    <div className="flex items-center justify-between gap-3 border-b border-[var(--border-soft)] px-4 py-2.5 last:border-0">
      <div className="min-w-0"><div className="text-[12px] text-[var(--text-4)]">{t(label)}</div><div className="select-all break-all text-[15px] font-semibold">{value}</div></div>
      <button type="button" onClick={() => void copyText(value).then((ok) => { setDone(ok); if (ok) window.setTimeout(() => setDone(false), 1800); })}
        className="min-h-10 shrink-0 rounded-full bg-[var(--accent-soft)] px-3.5 text-[13px] font-bold text-[var(--accent-text)]">{done ? t('Copied ✓') : t('Copy')}</button>
    </div>
  );
}
function PayCard({ onSignedOut }: { onSignedOut: SignedOutFn }) {
  const t = useT();
  const [asked, setAsked] = useState<number | undefined>(undefined);
  const pay = useLoad(() => api.pay(asked), [asked], onSignedOut);
  const [amt, setAmt] = useState('');
  const d = pay.data;
  React.useEffect(() => { if (d && !amt) setAmt((d.capped || d.amount) > 0 ? String(d.capped || d.amount) : ''); }, [d]); // eslint-disable-line react-hooks/exhaustive-deps
  if (pay.loading && !d) return <Skeleton rows={3} />;
  if (pay.error) return <InlineError error={pay.error} onRetry={pay.reload} />;
  if (!d) return null;
  const typed = Number(amt);
  const changed = typed > 0 && Math.abs(typed - (d.capped || d.amount)) > 0.004;
  const tapKey = `r-pay-tap:${d.company}`;
  const lastTap = (() => { try { return JSON.parse(localStorage.getItem(tapKey) || 'null') as { amount: number; at: string } | null; } catch { return null; } })();
  const recentTap = lastTap && lastTap.at > (d.asOf || '') && Date.now() - new Date(lastTap.at).getTime() < 3 * 86400000 ? lastTap : null;
  const noteTap = () => { try { localStorage.setItem(tapKey, JSON.stringify({ amount: d.amount, at: new Date().toISOString() })); } catch {  } };
  const phones = [d.contact.mobile, d.contact.phone].filter(Boolean).join(' / ').split(/\s*(?:\/|,|\band\b)\s*/i).map((x) => x.trim()).filter((x) => /\d{6,}/.test(x));
  const wa = waNumber(d.contact.whatsapp);
  return (
    <MCard className="space-y-3 p-4">
      <SectionTitle>{t('Pay Avatar')}</SectionTitle>
      {(d.upi || d.bank) && (
        <Field label={t('Amount to pay')} hint={d.balance > 0.5 ? `${t('You owe')} ${money(d.balance)}` : undefined}>
          <div className="flex gap-2">
            <MInput inputMode="decimal" value={amt} onChange={(e) => setAmt(e.target.value.replace(/[^0-9.]/g, '').replace(/^(\d*\.?\d{0,2}).*$/, '$1'))} placeholder={t('e.g. 5000')} />
          </div>
        </Field>
      )}
      {d.asOf && <div className="text-[12px] text-[var(--text-3)]">{t('Balance as per books updated {a}', { a: isoToTimeAgo(d.asOf) })}</div>}
      {recentTap && (
        <Notice tone="amber">{t('You opened UPI to pay {a} {w}. If that payment went through, do not pay again: it shows here once the office enters it in the books.', { a: money(recentTap.amount), w: isoToTimeAgo(recentTap.at) })}</Notice>
      )}
      {d.upi && !changed && d.capped ? (
        <Notice tone="blue">{t('One UPI payment can be at most {m}. This link asks for {m}; pay the other {r} in another UPI payment after this one, or by bank transfer.', { m: money(d.upiMax || 100000), r: money(Math.max(0, d.capped - d.amount)) })}</Notice>
      ) : null}
      {d.upi && (
        <div className="space-y-2">
          {changed ? (
            <button type="button" onClick={() => setAsked(typed)} className="r-press flex min-h-12 w-full items-center justify-center rounded-full bg-[var(--accent)] px-4 text-[15px] font-bold text-white">
              {t('Get UPI link for {a}', { a: money(typed) })}
            </button>
          ) : (
          <a href={d.upi.link} onClick={noteTap} className="r-press flex min-h-12 w-full items-center justify-center rounded-full bg-[var(--accent)] px-4 text-[15px] font-bold text-white">
            {t('Pay by UPI')}{d.amount > 0 ? ` · ${money(d.amount)}` : ''}
          </a>
          )}
          {d.upi.qr && !changed && (
            <div className="flex flex-col items-center gap-1 rounded-[var(--r-lg)] bg-white p-3">
              <img src={d.upi.qr} alt={t('UPI QR for {n}', { n: d.upi.payee })} className="h-52 w-52" />
              <div className="text-center text-[12px] text-[#555]">{t('Scan this QR in any UPI app')}</div>
            </div>
          )}
          <MCard><CopyRow label={`UPI ID · ${d.upi.payee}`} value={d.upi.id} /></MCard>
        </div>
      )}
      {d.bank && (
        <div>
          <div className="mb-1 text-[13px] font-semibold text-[var(--text-2)]">{t('Bank transfer')}</div>
          <MCard>
            <CopyRow label="Name" value={d.bank.payee} />
            {d.bank.bankName && <CopyRow label="Bank" value={d.bank.bankName} />}
            <CopyRow label="Account number" value={d.bank.account} />
            <CopyRow label="IFSC" value={d.bank.ifsc} />
          </MCard>
        </div>
      )}
      {!d.upi && !d.bank && (
        <p className="text-[13px] leading-snug text-[var(--text-2)]">{t(phones.length || wa ? 'Pay Avatar the way you do now (cheque, cash or bank). For the bank details, ask the Avatar office:' : 'Pay Avatar the way you do now (cheque, cash or bank). For the bank details, ask the Avatar office or your salesman.')}</p>
      )}
      {(phones.length > 0 || wa) && (
        <div className="flex flex-wrap gap-2">
          {phones.slice(0, 2).map((ph) => <a key={ph} href={`tel:${ph.replace(/[^\d+]/g, '')}`} className="flex min-h-11 items-center rounded-full border border-[var(--border)] px-4 text-[13.5px] font-semibold text-[var(--accent-text)]">📞 {ph}</a>)}
          {wa && <a href={`https://wa.me/${wa}`} target="_blank" rel="noreferrer" className="flex min-h-11 items-center rounded-full border border-[var(--border)] px-4 text-[13.5px] font-semibold text-[var(--accent-text)]">WhatsApp</a>}
        </div>
      )}
      <p className="text-[12px] leading-snug text-[var(--text-3)]">{t('A payment shows in Payments once the office enters it in the books. Paying later? Send a promise below.')}</p>
    </MCard>
  );
}
