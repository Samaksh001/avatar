import React, { useCallback, useEffect, useRef, useState } from 'react';
import { retailerRepo, type StaffOnlinePayment } from '../data/repositories/retailerRepo';
import { isoToTimeAgo } from '../utils/format';
import { brandText, profile } from '../../server/lib/companyProfileCore.mjs';
import { openWhatsApp, shareOrCopy } from './share';

const rs = (n: number) => `₹${Number(n || 0).toLocaleString('en-IN', { minimumFractionDigits: n % 1 ? 2 : 0, maximumFractionDigits: 2 })}`;
import { BigButton, BottomSheet, Field, MInput, Notice } from './ui';

export default function OnlinePaySheet({ open, onClose, id, shop, outstanding, whatsapp }: { open: boolean; onClose: () => void; id: string; shop: string; outstanding: number; whatsapp: string }) {
  const [pay, setPay] = useState<StaffOnlinePayment | null>(null);
  const [test, setTest] = useState(false);
  const [max, setMax] = useState(500000);
  const [amount, setAmount] = useState('');
  const [busy, setBusy] = useState('');
  const [msg, setMsg] = useState('');
  useEffect(() => {
    if (!open) return;
    setMsg(''); setPay(null); setAmount(outstanding > 0 ? String(Math.round(outstanding)) : '');
    retailerRepo.onlinePay(id).then((d) => {
      setRecent(d.rows.filter((r) => r.status === 'paid' && !r.entered && Date.now() - Date.parse(r.paidAt) < 7 * 86_400_000));
      seen.current = d.rows.filter((r) => r.status === 'paid').map((r) => r.id); setTest(!!d.test); setMax(d.max || 500000); setPay(d.rows.find((r) => r.status === 'open') || null); }).catch((e) => setMsg(e?.message || 'Could not load.'));
  }, [open, id, outstanding]);
  const seen = useRef<number[]>([]);
  const [recent, setRecent] = useState<StaffOnlinePayment[]>([]); 
  const openId = pay?.status === 'open' ? pay.id : 0;
  const check = useCallback(async (loud: boolean) => {
    if (!openId) return;
    if (loud) { setBusy('check'); setMsg(''); }
    try {
      const { payment } = await retailerRepo.checkOnlinePay(id, openId);
      setPay((p) => (p && p.id === payment.id ? payment : p));
      if (payment.status !== 'open') setMsg('');
      if (loud && payment.status === 'open') setMsg('Not paid yet.');
    } catch (e: any) { if (loud) setMsg(e?.message || 'Could not check.'); } finally { if (loud) setBusy(''); }
  }, [id, openId]);
  useEffect(() => {
    if (!open || !openId) return undefined;
    const t = window.setInterval(() => { if (document.visibilityState === 'visible') check(false); }, 8000);
    return () => window.clearInterval(t);
  }, [open, openId, check]);

  const typed = Number(amount) || 0;
  async function make() {
    setBusy('make'); setMsg('');
    try { setPay((await retailerRepo.startOnlinePay(id, amount, seen.current)).payment); } catch (e: any) { setMsg(e?.message || 'Could not make the link.'); } finally { setBusy(''); }
  }
  const text = pay ? `${pay.test ? 'TEST: ' : ''}${shop}\nPay ${rs(pay.amount)} to ${profile().app.name} online:\n${pay.url}` : '';
  const live = pay?.status === 'open' ? pay : null;
  return (
    <BottomSheet open={open} onClose={onClose} title={test ? 'Pay link (TEST)' : 'Pay link'}
      footer={live
        ? <BigButton onClick={() => check(true)} disabled={!!busy}>{busy === 'check' ? 'Checking…' : 'Check if paid'}</BigButton>
        : pay?.status === 'paid' ? <BigButton onClick={onClose}>Done</BigButton>
          : <BigButton onClick={make} disabled={!!busy || typed < 1 || typed > max}>{busy === 'make' ? 'Making the link…' : typed >= 1 ? `Make link for ${rs(typed)}` : 'Make link'}</BigButton>}>
      <div className="space-y-3 pb-2">
        {test && <Notice tone="amber">TEST only. No real money moves. Salesmen and shops do not see this yet.</Notice>}
        {pay?.status === 'paid' ? (
          <Notice tone="green" role="status"><b>Paid {rs(pay.amount)}{pay.test ? ' (TEST)' : ''}.</b> {pay.test ? 'Do not enter it in Tally.' : 'It counts as collection after the office enters the Receipt in Tally.'}</Notice>
        ) : live ? (
          <>
            <div className="flex flex-col items-center gap-1 rounded-[var(--r-lg)] bg-white p-3">
              {live.qr && <img src={live.qr} alt="QR of the pay link" className="h-56 w-56" />}
              <div className="text-[18px] font-bold text-[#111]">{rs(live.amount)}</div>
              <div className="text-center text-[12.5px] text-[#555]">The shop scans this with the phone camera and pays on Razorpay’s page</div>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <BigButton tone="ghost" onClick={async () => { try { if (await shareOrCopy(brandText('Pay Avatar'), text) === 'copied') setMsg('Link copied.'); } catch { setMsg('Sharing is not available.'); } }}>Share link</BigButton>
              <BigButton tone="ghost" onClick={() => openWhatsApp(whatsapp, text)}>WhatsApp</BigButton>
            </div>
            <button type="button" className="min-h-11 w-full text-[13.5px] font-semibold text-[var(--accent-text)]" onClick={() => { setAmount(String(live.amount)); setPay(null); setMsg(''); }}>Change the amount</button>
          </>
        ) : (
          <>
            <div className="rounded-[var(--r-md)] bg-[var(--surface-3)] p-3 text-[12px]"><span className="text-[var(--text-4)]">{shop} owes: </span><b>{rs(Math.max(0, outstanding))}</b></div>
            <Field label="Amount"><MInput inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value.replace(/[^0-9.]/g, '').replace(/^(\d*\.?\d{0,2}).*$/, '$1'))} placeholder="₹" /></Field>
            {recent.length > 0 && <Notice tone="blue">Already paid online, not in the balance yet: {recent.map((r) => `${rs(r.amount)}${r.test ? ' (TEST)' : ''} ${isoToTimeAgo(r.paidAt)}`).join(', ')}. Make a new link only for something else.</Notice>}
            {typed > max && <div className="text-[12.5px] text-[var(--bad)]">One online payment can be at most {rs(max)}.</div>}
            {typed <= max && typed > Math.max(0, outstanding) + 1 && <div className="text-[12.5px] text-[var(--text-3)]">This is more than the shop owes.</div>}
          </>
        )}
        {msg && <div role="status" className="text-[13px] text-[var(--text-2)]">{msg}</div>}
      </div>
    </BottomSheet>
  );
}
