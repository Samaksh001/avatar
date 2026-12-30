import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Field, MCard, MInput, Notice, SectionTitle } from '../mobile/ui';
import { isoToTimeAgo } from '../utils/format';
import { api, SignedOut, type OnlinePayment } from './api';
import { money, useLoad, type SignedOutFn } from './shared';
import { useT } from './lang';

const clean = (s: string) => s.replace(/[^0-9.]/g, '').replace(/^(\d*\.?\d{0,2}).*$/, '$1');

export function PayOnlineCard({ balance, onSignedOut }: { balance: number; onSignedOut: SignedOutFn }) {
  const t = useT();
  const load = useLoad(() => api.payOnline(), [], onSignedOut);
  const [now, setNow] = useState<OnlinePayment | null>(null); 
  const [amt, setAmt] = useState('');
  const [busy, setBusy] = useState('');
  const [msg, setMsg] = useState('');
  const d = load.data;
  const [watch, setWatch] = useState(0); 
  const seen = useRef<Set<number> | null>(null); 
  const [again, setAgain] = useState(false); 
  useEffect(() => {
    if (!d?.on) return;
    const paid = d.rows.filter((r) => r.status === 'paid');
    const open = d.rows.find((r) => r.status === 'open') || null;
    const fresh = seen.current ? paid.find((r) => !seen.current!.has(r.id)) : undefined;
    seen.current = new Set([...(seen.current || []), ...paid.map((r) => r.id)]);
    if (fresh) { setNow(fresh); setMsg(''); setAgain(false); return; } 
    if (open) setWatch(open.id);
    setNow((n) => {
      if (!n) return open;
      if (n.status !== 'open') return n;
      const row = d.rows.find((r) => r.id === n.id);
      return !row || row.status === 'open' ? n : row.status === 'paid' ? row : open; 
    });
  }, [d]);
  useEffect(() => { if (balance > 0.5) setAmt((a) => a || String(Math.min(Math.round(balance * 100) / 100, d?.max || 500000))); }, [balance, d?.max]);

  const fail = useCallback((e: any) => { if (e instanceof SignedOut) onSignedOut(); else setMsg(/failed to fetch|load failed|networkerror/i.test(e?.message || '') ? 'No internet. Try again when it is back.' : e?.message || 'Something went wrong. Please try again.'); }, [onSignedOut]);
  const payId = now?.status === 'open' ? now.id : watch;
  const reloadNow = useRef(load.reload); reloadNow.current = load.reload;
  const reload = useCallback(() => reloadNow.current(), []);
  const beat = useRef(0);
  const check = useCallback(async (loud: boolean) => {
    if (!payId) return;
    if (loud) { setBusy('check'); setMsg(''); }
    try {
      const { payment } = await api.checkPayOnline(payId);
      if (payment.status === 'paid') { seen.current?.add(payment.id); setNow(payment); setMsg(''); setWatch(0); setAgain(false); reload(); }
      else if (payment.status !== 'open') { setNow((n) => (n && n.id === payment.id ? null : n)); setWatch(0); if (loud) setMsg('Not paid, link closed'); reload(); }
      else if (loud) setMsg('Not paid yet.');
      else if (++beat.current % 2 === 0) reload(); 
    } catch (e) { if (loud) fail(e); } finally { if (loud) setBusy(''); }
  }, [payId, fail, reload]);
  useEffect(() => {
    if (!payId) return undefined;
    const look = () => { if (document.visibilityState === 'visible') check(false); };
    document.addEventListener('visibilitychange', look);
    const timer = window.setInterval(look, 8000);
    return () => { document.removeEventListener('visibilitychange', look); window.clearInterval(timer); };
  }, [payId, check]);

  if (!d?.on) return null; 
  const typed = Number(amt) || 0;
  const waiting = d.rows.filter((r) => r.status === 'paid' && !r.entered && !r.test && Date.now() - Date.parse(r.paidAt) < 7 * 86_400_000);
  const waitingSum = waiting.reduce((a, r) => a + r.amount, 0);
  const tooBig = typed > (d.max || 500000);

  async function start() {
    setBusy('start'); setMsg('');
    try {
      const { payment } = await api.startPayOnline(amt, [...(seen.current || [])]);
      setNow(payment); setAgain(false);
      if (payment.status === 'paid') { seen.current?.add(payment.id); setWatch(0); reload(); } else setWatch(payment.id);
    } catch (e) { fail(e); } finally { setBusy(''); }
  }
  const paidNow = now?.status === 'paid' ? now : null;
  const openNow = now?.status === 'open' ? now : null;
  const main = 'r-press flex min-h-12 w-full items-center justify-center rounded-full bg-[var(--accent)] px-4 text-[15px] font-bold text-white disabled:opacity-60';
  const plain = 'flex min-h-11 w-full items-center justify-center rounded-full border border-[var(--border)] px-4 text-[13.5px] font-semibold text-[var(--accent-text)] disabled:opacity-60';
  return (
    <MCard className="space-y-3 p-4">
      <SectionTitle>{t('Pay online')}</SectionTitle>
      {d.test && <Notice tone="amber">{t('TEST only. No real money moves, and your balance does not change.')}</Notice>}
      {paidNow && (
        <Notice tone="green" role="status">
          <b>{t('Paid {a} online', { a: money(paidNow.amount) })}{paidNow.test ? ' (TEST)' : ''}</b>
          {!paidNow.test && <div>{t('Do not pay this again. Your balance changes after the office enters it in the books.')}</div>}
        </Notice>
      )}
      {!paidNow && waitingSum > 0 && <Notice tone="blue">{t('You already paid {a} online, and the office has not entered it yet. Pay again only if this is for something else.', { a: money(waitingSum) })}</Notice>}
      {openNow ? (
        <div className="space-y-2">
          <a href={openNow.url} target="_blank" rel="noreferrer" className={main}>{t('Open the payment page · {a}', { a: money(openNow.amount) })}</a>
          <p className="text-[12.5px] leading-snug text-[var(--text-3)]">{t('Come back here after paying. This page checks by itself.')}</p>
          <button type="button" disabled={!!busy} onClick={() => check(true)} className={plain}>{t(busy === 'check' ? 'Checking…' : 'I have paid, check now')}</button>
          <button type="button" disabled={!!busy} onClick={() => { setAmt(String(openNow.amount)); setWatch(openNow.id); setNow({ ...openNow, status: 'cancelled' }); setMsg(''); }} className={plain}>{t('Change the amount')}</button>
        </div>
      ) : paidNow && !again ? (
        <button type="button" onClick={() => { setAgain(true); setAmt(''); setMsg(''); }} className={plain}>{t('Pay another amount')}</button>
      ) : (
        <div className="space-y-2">
          <Field label={t('Amount to pay')}><MInput inputMode="decimal" value={amt} onChange={(e) => setAmt(clean(e.target.value))} placeholder={t('e.g. 5000')} /></Field>
          {tooBig && <div className="text-[12.5px] text-[var(--bad)]">{t('One online payment can be at most {m}.', { m: money(d.max || 500000) })}</div>}
          {!tooBig && typed > Math.max(0, balance) + 0.5 && <div className="text-[12.5px] text-[var(--text-3)]">{t('This is more than you owe ({a}). The rest stays as advance.', { a: money(Math.max(0, balance)) })}</div>}
          <button type="button" disabled={!!busy || typed < 1 || tooBig} onClick={start} className={main}>{busy === 'start' ? t('Getting the payment page…') : typed >= 1 ? t('Pay {a} online', { a: money(typed) }) : t('Pay online')}</button>
          <p className="text-[12.5px] leading-snug text-[var(--text-3)]">{t('UPI, card or netbanking, on Razorpay’s secure page.')}</p>
        </div>
      )}
      {msg && <div role="alert" className="text-[13px] text-[var(--bad)]">{t(msg)}</div>}
      {d.rows.some((r) => r.status === 'paid') && (
        <div>
          <div className="mb-1 text-[13px] font-semibold text-[var(--text-2)]">{t('Online payments')}</div>
          <ul className="divide-y divide-[var(--border)]">
            {d.rows.filter((r) => r.status === 'paid').slice(0, 5).map((r) => (
              <li key={r.id} className="flex items-start justify-between gap-3 py-2 text-[13px]">
                <span className="min-w-0 text-[var(--text-3)]">{isoToTimeAgo(r.paidAt)}<br />{r.test ? 'TEST' : t(r.entered ? 'Entered in the books' : 'Waiting for the office to enter it')}</span>
                <b>{money(r.amount)}</b>
              </li>
            ))}
          </ul>
        </div>
      )}
    </MCard>
  );
}
