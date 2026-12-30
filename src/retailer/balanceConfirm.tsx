import React, { useState } from 'react';
import { BigButton, Field, FilterChips, InlineError, ListRow, MCard, MInput, Notice, SectionTitle, Skeleton, StatusText, type Tone } from '../mobile/ui';
import { indiaDateLabel, indiaIsoDate } from '../utils/indiaDate';
import { displayDate } from '../utils/format';
import { api, SignedOut, type BalanceConfirm } from './api';
import { money, useLoad, type SignedOutFn } from './shared';
import { useLang } from './lang';

const side = (n: number) => (n > 0.5 ? 'You have to pay' : n < -0.5 ? 'Avatar has to pay you' : 'Nothing is due');
const dayOf = (iso: string) => indiaDateLabel(indiaIsoDate(new Date(iso).getTime()));

export function BalanceConfirmCard({ onSignedOut }: { onSignedOut: SignedOutFn }) {
  const { t, line } = useLang();
  const q = useLoad(() => api.balanceConfirm(), [], onSignedOut);
  const [fresh, setFresh] = useState<BalanceConfirm | null>(null);
  const [answer, setAnswer] = useState<'' | 'yes' | 'no'>('');
  const [name, setName] = useState('');
  const [capacity, setCapacity] = useState('Owner');
  const [amount, setAmount] = useState('');
  const [theirSide, setTheirSide] = useState<'pay' | 'get'>('pay');
  const [note, setNote] = useState('');
  const [accepted, setAccepted] = useState(false);
  const [showTerms, setShowTerms] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ tone: Tone; text: string } | null>(null);
  if (q.loading && !q.data) return <Skeleton rows={2} />;
  if (q.error) return <InlineError error={q.error} onRetry={q.reload} />;
  const s = fresh || q.data;
  if (!s || !s.terms) return null;
  const pick = (a: 'yes' | 'no') => { setAnswer(a); setMsg(null); };

  async function send() {
    if (!s || !answer) return;
    setBusy(true); setMsg(null);
    try {
      const typed = amount.trim() === '' ? null : Number(amount) * (theirSide === 'get' ? -1 : 1);
      const out = await api.answerBalance({ answer, seen: s.balance, name, capacity, accepted, note, amount: answer === 'no' ? typed : null });
      setFresh(out.state); setAnswer(''); setAccepted(false); setAmount(''); setNote('');
      setMsg({ tone: 'green', text: t(answer === 'yes' ? 'Thank you. Avatar has your confirmation.' : 'Thank you. Avatar will check and call you.') });
    } catch (e: any) {
      if (e instanceof SignedOut) { onSignedOut(); return; }
      setMsg({ tone: 'red', text: t(e?.message || 'Could not send.') });
      if (/just changed/.test(e?.message || '')) { setAnswer(''); setAccepted(false); setFresh(null); q.reload(); }
    } finally { setBusy(false); }
  }
  const ready = name.trim().length > 1 && accepted && (answer === 'yes' || amount.trim() !== '' || note.trim().length > 4);

  return (
    <MCard className="space-y-3 p-4">
      <SectionTitle>{t('Is your balance right?')}</SectionTitle>
      <div>
        <div className="text-[13px] text-[var(--text-3)]">{t(side(s.balance))} · {t('as on {d}', { d: displayDate(s.today) })}</div>
        <div className="text-[26px] font-bold leading-tight">{money(s.balance)}</div>
      </div>
      {msg && <Notice tone={msg.tone} role="status">{line(msg.text)}</Notice>}
      {s.done && !answer && !msg && <Notice tone={s.last?.status === 'Disputed' ? 'amber' : 'green'}>{t(s.last?.status === 'Disputed' ? 'You told Avatar this is different. The office will call you.' : 'You confirmed this balance today.')}</Notice>}
      {!answer && !(s.done && s.last?.status !== 'Disputed') && (
        <div className="grid grid-cols-2 gap-2">
          <BigButton onClick={() => pick('yes')}>{t('Yes, it is right')}</BigButton>
          <BigButton tone="ghost" onClick={() => pick('no')}>{t('No, it is different')}</BigButton>
        </div>
      )}
      {answer && (
        <div className="space-y-3 border-t border-[var(--border-soft)] pt-3">
          {answer === 'no' && (
            <>
              <Field label={t('Balance in your books (₹)')}><MInput inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value.replace(/[^0-9.]/g, '').replace(/^(\d*\.?\d{0,2}).*$/, '$1'))} /></Field>
              <FilterChips<'pay' | 'get'> value={theirSide} onChange={setTheirSide} options={[{ key: 'pay', label: t('I have to pay') }, { key: 'get', label: t('Avatar has to pay me') }]} />
              <Field label={t('What is different? (optional)')}><MInput value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} placeholder={t('For example: a payment is missing')} /></Field>
            </>
          )}
          <Field label={t('Your name')}><MInput value={name} maxLength={80} autoComplete="name" onChange={(e) => setName(e.target.value)} /></Field>
          <div><div className="mb-1.5 text-[13px] font-medium text-[var(--text-2)]">{t('You are the')}</div>
            <FilterChips<string> value={capacity} onChange={setCapacity} options={s.capacities.map((c) => ({ key: c, label: t(c) }))} /></div>
          <label className="flex min-h-11 items-start gap-3 text-[13px] text-[var(--text-2)]">
            <input type="checkbox" className="mt-0.5 h-5 w-5 shrink-0" checked={accepted} onChange={(e) => setAccepted(e.target.checked)} />
            <span>{t('I can answer for this shop, and I agree to the terms.')}</span>
          </label>
          <button type="button" className="min-h-10 text-[13px] font-semibold text-[var(--accent-text)] underline" onClick={() => setShowTerms((v) => !v)}>{t(showTerms ? 'Hide the terms' : 'Read the terms')}</button>
          {showTerms && <div className="max-h-60 overflow-y-auto whitespace-pre-wrap rounded-[var(--r-md)] bg-[var(--surface-2)] p-3 text-[12px] text-[var(--text-3)]">{s.terms.text}</div>}
          <div className="grid grid-cols-2 gap-2">
            <BigButton tone="ghost" onClick={() => { setAnswer(''); setMsg(null); }} disabled={busy}>{t('Back')}</BigButton>
            <BigButton onClick={send} busy={busy} disabled={!ready}>{busy ? t('Sending…') : t(answer === 'yes' ? 'Confirm balance' : 'Tell Avatar')}</BigButton>
          </div>
        </div>
      )}
      {s.rows.length > 0 && (
        <div className="-mx-4 -mb-4 border-t border-[var(--border-soft)]">{s.rows.slice(0, 3).map((r) => (
          <ListRow key={r.id} title={money(r.balance)} subtitle={`${dayOf(r.at)} · ${r.by}`}
            right={<StatusText tone={r.status === 'Disputed' ? 'amber' : 'green'}>{t(r.status === 'Disputed' ? 'Being checked' : r.status === 'Reconciled' ? 'Settled' : 'Confirmed')}</StatusText>} />
        ))}</div>
      )}
    </MCard>
  );
}
