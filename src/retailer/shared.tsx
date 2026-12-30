import React, { useEffect, useState } from 'react';
import { BottomSheet, InlineError, ListRow, MCard, Skeleton } from '../mobile/ui';
import { displayDate } from '../utils/format';
import { api, SignedOut, type CatItem, type Learn, type Paper, type VoucherDetail } from './api';
import { shareFile } from '../mobile/share';
import { useLang, useT } from './lang';

export type SignedOutFn = () => void;

/** Says that orders on their way are already counted in the credit left. */
export function CreditNote({ n }: { n?: number }) {
  const t = useT();
  return n ? <span className="block text-[11px] font-normal normal-case tracking-normal opacity-80">{t(n === 1 ? 'after 1 order not billed yet' : 'after {n} orders not billed yet', { n })}</span> : null;
}

export function useLoad<T>(fn: () => Promise<T>, deps: unknown[], onSignedOut: SignedOutFn) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    let alive = true;
    setLoading(true); setError('');
    fn().then((d) => { if (alive) setData(d); }).catch((e) => {
      if (!alive) return;
      if (e instanceof SignedOut) onSignedOut(); else setError(e?.message || 'Could not load.');
    }).finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, [...deps, tick]); // eslint-disable-line react-hooks/exhaustive-deps
  return { data, error, loading, reload: () => setTick((t) => t + 1) };
}

export const fmtRate = (n: number) => `₹${n.toLocaleString('en-IN', { minimumFractionDigits: n % 1 ? 2 : 0, maximumFractionDigits: 2 })}`;
export const money = (n: number) => fmtRate(Math.round(Math.abs(Number(n) || 0) * 100) / 100);
export const itemsWord = (n: number) => `${n} ${n === 1 ? 'item' : 'items'}`;

const KIND_WORDS: Record<string, [string, string]> = {
  scheme: ['Scheme credit', 'Scheme charge'], rate: ['Rate difference', 'Rate difference'], discount: ['Discount', 'Discount taken back'],
  transfer: ['Balance transfer', 'Balance transfer'], freight: ['Freight', 'Freight'],
};
export function plainVoucher(cls?: string | null, type?: string | null, kind?: string | null, credit?: boolean): string {
  const c = String(cls || '').toUpperCase(); const t = String(type || '');
  if (c === 'RECEIPT' || /^receipt/i.test(t)) return 'Payment received';
  if (c === 'SALES' || /^sales/i.test(t)) return kind === 'scheme' ? 'Scheme bill' : 'Bill';
  if (c === 'PURCHASE' || /^purchase/i.test(t)) return 'Goods taken from you';
  if (/boun[sc]e|bonse/i.test(t)) return /charge/i.test(t) ? 'Cheque return charge' : 'Cheque returned';
  if (kind && KIND_WORDS[kind]) return KIND_WORDS[kind][credit === false ? 1 : 0];
  if (c === 'CREDIT_NOTE' || /credit\s*note/i.test(t)) return 'Credit note';
  if (c === 'DEBIT_NOTE' || /debit\s*note/i.test(t)) return 'Debit note';
  if (c === 'PAYMENT' || /^payment/i.test(t)) return 'Paid to you';
  if (c === 'JOURNAL' || c === 'CONTRA' || /journal|contra/i.test(t)) return credit === false ? 'Charge from Avatar' : 'Credit from Avatar';
  return t || 'Entry';
}

export function waNumber(raw?: string | null): string {
  let d = String(raw || '').replace(/\D/g, '');
  if (d.length === 11 && d.startsWith('0')) d = d.slice(1);
  if (d.length === 10) d = `91${d}`;
  return d.length >= 11 && d.length <= 15 ? d : '';
}

export function SafeImg({ src, fallback = null, ...rest }: Omit<React.ImgHTMLAttributes<HTMLImageElement>, 'src'> & { src?: string | null; fallback?: React.ReactNode }) {
  const [bad, setBad] = useState(false);
  useEffect(() => { setBad(false); }, [src]);
  if (!src || bad) return <>{fallback}</>;
  return <img src={src} {...rest} onError={() => setBad(true)} />;
}
export function LetterTile({ name, className = 'text-[17px]' }: { name: string; className?: string }) {
  const letters = String(name || '').replace(/^\d+\s*/, '').replace(/avatar/ig, '').trim().split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase() || 'S';
  return <span aria-hidden className={`r-h grid h-full w-full place-items-center text-[var(--accent)] ${className}`}>{letters}</span>;
}

const priceCache: Record<string, number> = {};
const gstCache: Record<string, number | null> = {}; // null = the books do not say, so it stays "on the bill"
export const gstOf = (name: string) => gstCache[name] ?? null;
export function useLazyPrices(names: string[], withGst = false) {
  const [prices, setPrices] = useState<Record<string, number>>(() => ({ ...priceCache }));
  const key = names.join('\u0001');
  useEffect(() => {
    const need = names.filter((n) => !(n in priceCache) || (withGst && !(n in gstCache))).slice(0, 200);
    if (!need.length) { setPrices({ ...priceCache }); return; }
    let alive = true;
    const t = window.setTimeout(() => {
      api.prices(need).then((r) => { Object.assign(priceCache, r.prices); for (const n of need) gstCache[n] = r.gst?.[n] ?? null; if (alive) setPrices({ ...priceCache }); }).catch(() => {  });
    }, 150);
    return () => { alive = false; window.clearTimeout(t); };
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  return prices;
}
export const rememberPrices = (p: Record<string, number>) => { Object.assign(priceCache, p); };

export function PriceText({ price, unit, inSum }: { price: number | undefined; unit: string; inSum?: boolean }) {
  const t = useT();
  if (price == null) return <span className="text-[var(--text-4)]">{t('Price…')}</span>;
  if (!(price > 0)) return <span className="text-[var(--text-3)]">{t('Rate on bill')}</span>;
  return <b className="text-[var(--text)]">{fmtRate(price)}<span className="font-normal text-[var(--text-3)]"> / {unit}{inSum ? '' : ' + GST'}</span></b>;
}

export function PhotoViewer({ src, alt, onClose }: { src: string | null; alt: string; onClose: () => void }) {
  const t = useT();
  useEffect(() => {
    if (!src) return;
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [src, onClose]);
  if (!src) return null;
  return (
    <div role="dialog" aria-label={alt} className="fixed inset-0 z-[80] flex flex-col bg-black/95" onClick={onClose}>
      <div className="flex items-center justify-between px-4 py-3 text-white">
        <span className="min-w-0 break-words text-[14px] font-semibold">{alt}</span>
        <button type="button" onClick={onClose} className="min-h-11 shrink-0 rounded-full bg-white/15 px-4 text-[14px] font-bold">{t('Close')}</button>
      </div>
      <div className="flex flex-1 items-center justify-center overflow-auto p-4">
        <img src={src} alt={alt} className="max-h-full max-w-full touch-pinch-zoom object-contain" onClick={(e) => e.stopPropagation()} />
      </div>
    </div>
  );
}

export function Thumb({ item, size = 'h-14 w-14', onOpen }: { item: { p?: string; n: string }; size?: string; onOpen?: (src: string) => void }) {
  const t = useT();
  const blank = <div className={`${size} shrink-0 rounded-[var(--r-md)] bg-[var(--surface-3)]`} aria-hidden />;
  if (!item.p) return blank;
  const img = <SafeImg src={item.p} alt="" loading="lazy" decoding="async" className={`${size} shrink-0 rounded-[var(--r-md)] bg-white object-contain`} fallback={blank} />;
  return onOpen ? <button type="button" aria-label={t('Photo of {n}', { n: item.n })} onClick={() => onOpen(item.p!)} className="shrink-0">{img}</button> : img;
}

export const canOrder = (i: CatItem) => i.a !== 0;

const plainDetail = (msg?: string) => (msg && !/something went wrong|failed to fetch|networkerror|load failed|could not load/i.test(msg) ? msg : '');
export function ErrorCard({ title, sub, detail, onRetry, busy }: { title: string; sub?: string; detail?: string; onRetry: () => void; busy?: boolean }) {
  const { t, line } = useLang();
  const extra = plainDetail(detail);
  return (
    <div role="alert" className="rounded-[var(--r-xl)] border border-[var(--border)] bg-[var(--surface)] p-4 shadow-[0_10px_24px_-18px_rgba(63,42,107,.6)]">
      <div className="flex items-start gap-3">
        <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-[var(--bad-bg)] text-[var(--bad)]" aria-hidden>
          <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M2 8.8a15 15 0 0 1 20 0M5.5 12.4a10 10 0 0 1 13 0M9 16a5 5 0 0 1 6 0M12 19.5h.01" /><path d="M3 3l18 18" /></svg>
        </span>
        <div className="min-w-0 flex-1">
          <div className="text-[15px] font-bold leading-snug text-[var(--text)]">{title}</div>
          <div className="mt-0.5 text-[13px] leading-snug text-[var(--text-3)]">{sub || t('Check the internet and try again.')}</div>
          {extra && <div className="mt-1 break-words text-[12px] leading-snug text-[var(--text-3)]">{line(extra)}</div>}
        </div>
      </div>
      <button type="button" onClick={onRetry} disabled={busy}
        className="r-press mt-3 min-h-11 w-full rounded-full bg-[var(--accent)] px-5 text-[15px] font-bold text-white disabled:opacity-70">{t(busy ? 'Trying again…' : 'Retry')}</button>
    </div>
  );
}

export function LangToggle(props: { hindi?: boolean; onChange?: (hindi: boolean) => void }) {
  const app = useLang();
  const hindi = props.hindi ?? app.hindi;
  const onChange = props.onChange ?? ((h: boolean) => app.setLang(h ? 'hi' : 'en'));
  const opts: [string, boolean][] = [['English', false], ['हिंदी', true]];
  return (
    <div role="group" aria-label={app.t('Language')} className="inline-flex shrink-0 rounded-full border border-[var(--border)] bg-[var(--surface)] p-0.5">
      {opts.map(([label, value]) => (
        <button key={label} type="button" aria-pressed={hindi === value} onClick={() => onChange(value)}
          className={`min-h-10 min-w-[60px] rounded-full px-3 text-[13px] font-semibold transition-colors ${hindi === value ? 'bg-[var(--accent)] text-white' : 'text-[var(--text-2)]'}`}>{label}</button>
      ))}
    </div>
  );
}

let learnPromise: Promise<Learn> | null = null;
export function loadLearn(): Promise<Learn> {
  if (!learnPromise) learnPromise = api.learn().catch((e) => { learnPromise = null; throw e; });
  return learnPromise;
}

export interface VoucherRef { id: number; no: string; type?: string; cls?: string; kind?: string; credit?: boolean }
const PAPER_WORDS: Record<Paper, { file: string; button: string }> = {
  invoice: { file: 'Bill', button: 'Download bill PDF' }, credit: { file: 'Credit note', button: 'Download credit note PDF' }, debit: { file: 'Debit note', button: 'Download debit note PDF' },
};
function BillPdfButton({ id, no, paper }: { id: number; no: string; paper: Paper }) {
  const { t, line } = useLang();
  const word = PAPER_WORDS[paper];
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');
  const go = async () => {
    setBusy(true); setNote('');
    try {
      const out = await shareFile(await api.billPdf(id), `${word.file} ${String(no || '').replace(/[\\/:*?"<>|]+/g, '-')}.pdf`, 'application/pdf', `${word.file} ${no}`);
      if (out === 'downloaded') setNote('The PDF is saved on this phone.');
      else if (out === 'unsupported') setNote('This phone could not open the PDF. Try again.');
    } catch (e: any) { setNote(e?.message || 'Could not make the PDF.'); }
    finally { setBusy(false); }
  };
  return (
    <div>
      <button type="button" onClick={() => void go()} disabled={busy} className="min-h-12 w-full rounded-[var(--r-md)] bg-[var(--accent)] px-4 text-[15px] font-semibold text-white disabled:opacity-60">{t(busy ? 'Making the PDF…' : word.button)}</button>
      {note && <div className="mt-1 text-[12px] text-[var(--text-3)]">{line(note)}</div>}
    </div>
  );
}

function useGoodsText() {
  const t = useT();
  return (l: { qty: number; unit: string; rate: number; disc: number }) => `${l.qty} ${l.unit || ''} × ${fmtRate(l.rate)}${l.disc ? t(' = {g}, less {d}% discount', { g: fmtRate(Math.round(l.qty * l.rate * 100) / 100), d: l.disc }) : ''}`;
}
function BillFromItems({ b }: { b: VoucherDetail }) {
  const t = useT();
  const goods = useGoodsText();
  const lines = b.items.map((it) => {
    const qty = Math.abs(it.qty), rate = Math.abs(it.rate), amount = Math.abs(it.amount);
    const gross = Math.round(qty * rate * 100) / 100;
    const disc = gross > 0 && gross - amount > 0.5 ? Math.round((1 - amount / gross) * 10000) / 100 : 0;
    return { ...it, qty, rate, amount, disc };
  });
  const itemsTotal = Math.round(lines.reduce((n, l) => n + l.amount * 100, 0)) / 100;
  const billAmount = Math.abs(b.voucher.mag || b.voucher.amount);
  const rest = Math.round((billAmount - itemsTotal) * 100) / 100;
  return (
    <MCard>
      {lines.map((l, i) => (
        <ListRow key={i} title={l.name} subtitle={goods(l)} right={fmtRate(l.amount)} />
      ))}
      <div className="space-y-1 border-t border-[var(--border)] px-4 py-2.5 text-[13.5px]">
        <div className="flex justify-between font-semibold"><span>{t('Items total')}</span><span className="r-num">{fmtRate(itemsTotal)}</span></div>
        {Math.abs(rest) >= 0.01 && <div className="flex justify-between text-[var(--text-2)]"><span>{t('GST and round-off')}</span><span className="r-num">{rest < 0 ? '− ' : '+ '}{fmtRate(Math.abs(rest))}</span></div>}
      </div>
    </MCard>
  );
}

const amountWord = (cls?: string) => (cls === 'PURCHASE' || cls === 'CREDIT_NOTE' ? 'Credited to you' : cls === 'SALES' ? 'Bill amount' : 'Amount');

export function VoucherSheet({ open, onClose, onSignedOut }: { open: VoucherRef | null; onClose: () => void; onSignedOut: SignedOutFn }) {
  const { t, line } = useLang();
  const goods = useGoodsText();
  const v = useLoad(() => (open ? api.bill(open.id) : Promise.resolve(null)), [open?.id], onSignedOut);
  const b = v.data?.bill;
  const inv = v.data?.invoice;
  const isBill = !!b?.items?.length;
  const kind = t(plainVoucher(open?.cls, b?.voucher.type || open?.type, open?.kind, open?.credit));
  return (
    <BottomSheet open={!!open} onClose={onClose} title={open ? `${kind} ${open.no}` : ''}>
      {v.loading ? <Skeleton rows={4} /> : v.error ? <InlineError error={v.error} /> : b && (
        <div className="space-y-3">
          <div className="text-[13px] text-[var(--text-3)]">{kind} · {displayDate(b.voucher.date)}{b.voucher.ref ? ` · ${t(b.voucher.cls === 'PURCHASE' ? 'your bill no. {n}' : 'ref {n}', { n: b.voucher.ref })}` : ''}</div>
          {isBill && inv ? (
            <MCard>
              {inv.lines.map((l, i) => (
                <ListRow key={i} title={l.name}
                  subtitle={goods(l)}
                  right={fmtRate(l.amount)} />
              ))}
              <div className="space-y-1 border-t border-[var(--border)] px-4 py-2.5 text-[13.5px]">
                <div className="flex justify-between font-semibold"><span>{t('Items total')}</span><span className="r-num">{fmtRate(inv.itemsTotal)}</span></div>
                {inv.charges.map((c, i) => (
                  <div key={i} className="flex justify-between text-[var(--text-2)]"><span>{t(c.name)}</span><span className="r-num">{c.amount < 0 ? '− ' : '+ '}{fmtRate(Math.abs(c.amount))}</span></div>
                ))}
              </div>
            </MCard>
          ) : isBill ? (
            <BillFromItems b={b} />
          ) : (
            !!b.rows?.length && <MCard>{b.rows.map((r, i) => <ListRow key={i} title={line(t(r.name))} right={`${r.amount < 0 ? '− ' : ''}${fmtRate(Math.abs(r.amount))}`} />)}</MCard>
          )}
          <div className="flex justify-between px-1 text-[15px] font-bold"><span>{t(amountWord(open?.cls || b.voucher.cls))}</span><span>{fmtRate(Math.abs(inv && isBill ? inv.total : b.voucher.mag || b.voucher.amount))}</span></div>
          {v.data?.paper && open && <BillPdfButton id={open.id} no={open.no} paper={v.data.paper} />}
        </div>
      )}
    </BottomSheet>
  );
}
