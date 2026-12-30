import React, { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { BigButton, BottomSheet, EmptyState, Field, FilterChips, InlineError, ListRow, MCard, MInput, MTextarea, Notice, SectionTitle, Skeleton, StatusText, type Tone } from '../mobile/ui';
import { indiaDateLabel } from '../utils/indiaDate';
import { useCart } from './cart';
import { useLang, useT } from './lang';
import { capturePhoto, type CapturedPhoto } from '../mobile/photo';
import { api, fyToDate, SignedOut, type SupportRequest } from './api';

type Kind = 'complaint' | 'warranty';
const KINDS: { key: Kind; label: string }[] = [
  { key: 'complaint', label: 'Product problem' },
  { key: 'warranty', label: 'Warranty claim' },
];
const STEPS = ['Product', 'Problem & photo', 'Check & send'] as const;

const STAGE_TONE: Record<string, Tone> = {
  Received: 'amber', 'Being worked on': 'blue', 'Visit planned': 'blue', 'Waiting for a part': 'amber',
  'Replacement being arranged': 'purple', Resolved: 'green', 'Not accepted': 'red', Cancelled: 'ink',
};

// What is typed stays on this phone until it is sent, so a refresh does not lose it. Photos are not kept.
const DRAFT = 'avatar.support.draft';
interface Draft { kind: Kind; product: string; problem: string; billNo: string; step: number }
const readDraft = (): Partial<Draft> => { try { return JSON.parse(sessionStorage.getItem(DRAFT) || '{}') || {}; } catch { return {}; } };

export function SupportScreen({ onSignedOut }: { onSignedOut: () => void }) {
  const [rows, setRows] = useState<SupportRequest[] | null>(null);
  const [loadError, setLoadError] = useState('');
  const [tick, setTick] = useState(0);
  const [sp, setSp] = useSearchParams();
  const [unit, setUnit] = useState(() => {
    const day = (k: string) => (/^\d{4}-\d{2}-\d{2}$/.test(sp.get(k) || '') ? sp.get(k)! : '');
    const code = (sp.get('unit') || '').replace(/[^0-9A-Za-z-]/g, '').slice(0, 24);
    return code ? { code, sold: day('sold'), till: day('till') } : null;
  });
  const [draft] = useState(() => (sp.get('product') ? {} : readDraft()));
  const [kind, setKind] = useState<Kind>((sp.get('kind') || draft.kind) === 'warranty' ? 'warranty' : 'complaint');
  const [product, setProduct] = useState((sp.get('product') || draft.product || '').slice(0, 200));
  const [problem, setProblem] = useState(draft.problem || '');
  const [billNo, setBillNo] = useState(draft.billNo || '');
  const [photos, setPhotos] = useState<CapturedPhoto[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [sent, setSent] = useState('');
  const [names, setNames] = useState<string[]>([]);
  const [bills, setBills] = useState<string[]>([]);
  const [fresh, setFresh] = useState('');
  const [openRef, setOpenRef] = useState<SupportRequest | null>(null);
  const [step, setStep] = useState(draft.product ? Math.min(Math.max(Number(draft.step) || 0, 0), draft.problem ? STEPS.length - 1 : 1) : 0);
  useEffect(() => {
    try { if (product || problem || billNo) sessionStorage.setItem(DRAFT, JSON.stringify({ kind, product, problem, billNo, step })); else sessionStorage.removeItem(DRAFT); } catch { /* private mode */ }
  }, [kind, product, problem, billNo, step]);
  const { t, line } = useLang();
  useEffect(() => { if (sp.toString()) setSp({}, { replace: true }); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const cartShows = useCart().lines.length > 0;

  const fail = (e: any, set: (m: string) => void) => { if (e instanceof SignedOut) onSignedOut(); else set(t(e?.message || 'Something went wrong.')); };
  useEffect(() => {
    let alive = true;
    api.support().then((r) => { if (alive) { setRows(r.rows); setLoadError(''); } }).catch((e) => alive && fail(e, setLoadError));
    return () => { alive = false; };
  }, [tick]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    api.catalogue().then((c) => setNames([...new Set([...c.usual.map((u) => u.n), ...c.items.filter((i) => i.s).map((i) => i.n)])].slice(0, 400))).catch(() => {});
    const fy = fyToDate();
    api.bills(fy.from, fy.to).then((r) => setBills(r.rows.slice(0, 60).map((b) => b.no).filter(Boolean))).catch(() => {});
  }, []);

  async function addPhoto() {
    setError('');
    try { const p = await capturePhoto({ camera: false }); if (p) setPhotos((list) => [...list, p].slice(0, 3)); }
    catch (e: any) { setError(t(e?.message || 'Could not add the photo.')); }
  }

  function next() {
    setError('');
    if (step === 0 && !product.trim()) { setError(t('Write which product it is.')); return; }
    if (step === 1 && !problem.trim()) { setError(t('Write what is wrong with it.')); return; }
    setSent('');
    setStep((n) => Math.min(n + 1, STEPS.length - 1));
  }
  function back() { setError(''); setStep((n) => Math.max(n - 1, 0)); }

  async function send() {
    if (busy) return;
    if (!product.trim() || !problem.trim()) { setError(t('Write the product and what is wrong with it.')); return; }
    setBusy(true); setError(''); setSent('');
    try {
      const out = await api.sendSupport({
        kind, product: product.trim(), problem: problem.trim() + (unit ? `\nUnit code ${unit.code}${unit.sold ? `, sold ${indiaDateLabel(unit.sold)}` : ''}${unit.till ? `, warranty till ${indiaDateLabel(unit.till)}` : ''}` : ''), billNo: billNo.trim(),
        photos: photos.map((p) => ({ mime: 'image/jpeg', base64: p.dataUrl.split(',')[1] || '' })),
      });
      setSent(t(kind === 'warranty' ? 'Warranty claim {n} is sent. The Avatar team will look at it and you can follow it below.' : 'Complaint {n} is sent. The Avatar team will look at it and you can follow it below.', { n: out.reference }));
      setProduct(''); setProblem(''); setBillNo(''); setPhotos([]); setUnit(null); setStep(0);
      setFresh(out.reference);
      setTick((n) => n + 1);
    } catch (e: any) { fail(e, setError); }
    finally { setBusy(false); }
  }

  useEffect(() => {
    if (!fresh || !rows?.some((r) => r.reference === fresh)) return;
    const el = document.getElementById(`req-${fresh}`);
    el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    const timer = window.setTimeout(() => setFresh(''), 6000);
    return () => window.clearTimeout(timer);
  }, [rows, fresh]);
  const open = useMemo(() => (rows || []).filter((r) => !['Resolved', 'Not accepted', 'Cancelled'].includes(r.stage)), [rows]);
  const done = useMemo(() => (rows || []).filter((r) => ['Resolved', 'Not accepted', 'Cancelled'].includes(r.stage)), [rows]);

  return (
    <div className="space-y-4">
      <div>
      <MCard className="space-y-3 p-4">
        {sent && <Notice tone="green" role="status">{sent}</Notice>}
        { }
        <div>
          <div className="flex items-baseline justify-between gap-2">
            <span className="text-[15px] font-semibold">{t(STEPS[step])}</span>
            <span className="text-[12px] text-[var(--text-3)]">{t('Step {n} of {m}', { n: step + 1, m: STEPS.length })}</span>
          </div>
          <div className="mt-2 grid grid-cols-3 gap-1" aria-hidden>
            {STEPS.map((k, i) => <span key={k} className={`h-1 rounded-full ${i <= step ? 'bg-[var(--accent)]' : 'bg-[var(--surface-3)]'}`} />)}
          </div>
        </div>
        {step === 0 && <>
          <FilterChips options={KINDS.map((k) => ({ ...k, label: t(k.label) }))} value={kind} onChange={setKind} />
          <div className="text-[13px] text-[var(--text-3)]">
            {kind === 'warranty'
              ? t('For a product that failed within its warranty. Add the bill number and a photo of the product (and its serial number, if it has one).')
              : t('Tell us what is wrong and the Avatar service team will get back to you.')}
          </div>
          {unit && (
            <div className="flex items-start gap-2 rounded-[var(--r-md)] border border-[var(--border)] py-2 pl-3 pr-1">
              <div className="min-w-0 flex-1 text-[13px]">
                <div className="font-semibold">{t('Scanned unit {c}', { c: unit.code })}</div>
                {unit.till && <div className="text-[var(--text-3)]">{t('In warranty till {d}', { d: indiaDateLabel(unit.till) })}</div>}
              </div>
              <button type="button" onClick={() => setUnit(null)} className="min-h-11 shrink-0 rounded-full px-3 text-[13px] font-semibold text-[var(--accent-text)] active:bg-[var(--surface-3)]">{t('Remove')}</button>
            </div>
          )}
          <Field label={t('Product')}>
            <MInput list="support-products" value={product} onChange={(e) => setProduct(e.target.value)} placeholder={t('e.g. Avatar 20W LED batten')} />
            <datalist id="support-products">{names.map((n) => <option key={n} value={n} />)}</datalist>
          </Field>
          <Field label={t('Bill number')} hint={t(kind === 'warranty' ? 'Helps us check the warranty' : 'If you have it')}>
            <MInput list="support-bills" value={billNo} onChange={(e) => setBillNo(e.target.value)} placeholder={t('e.g. OCT/359')} autoCapitalize="characters" />
            <datalist id="support-bills">{bills.map((b) => <option key={b} value={b} />)}</datalist>
          </Field>
        </>}
        {step === 1 && <>
          <Field label={t('What is wrong')}>
            <MTextarea rows={3} value={problem} onChange={(e) => setProblem(e.target.value)} placeholder={t('e.g. 2 pieces stopped working after a week')} />
          </Field>
          <div>
            <div className="mb-2 text-[13px] font-medium text-[var(--text-2)]">{t('Photos')} ({photos.length}/3)</div>
            <div className="flex flex-wrap gap-2">
              {photos.map((p, i) => (
                <div key={i} className="relative">
                  <img src={p.dataUrl} alt={t('Photo {n}', { n: i + 1 })} className="h-20 w-20 rounded-[var(--r-md)] object-cover" />
                  <button type="button" aria-label={t('Remove photo {n}', { n: i + 1 })} onClick={() => setPhotos((list) => list.filter((_, j) => j !== i))}
                  className="absolute -right-2 -top-2 flex h-11 w-11 items-start justify-end p-1">
                  <span className="grid h-7 w-7 place-items-center rounded-full bg-[var(--surface)] text-[15px] font-bold leading-none text-[var(--bad)] shadow-pop" aria-hidden>×</span>
                </button>
                </div>
              ))}
              {photos.length < 3 && (
                <button type="button" onClick={addPhoto} className="grid h-20 w-20 place-items-center rounded-[var(--r-md)] border border-dashed border-[var(--border)] text-[12px] font-semibold text-[var(--accent-text)] active:bg-[var(--surface-3)]">{t('+ Photo')}</button>
              )}
            </div>
          </div>
        </>}
        {step === 2 && (
          <div className="divide-y divide-[var(--border)] rounded-[var(--r-md)] border border-[var(--border)]">
            {([
              [t(kind === 'warranty' ? 'Warranty claim' : 'Product problem'), product + (billNo.trim() ? ` · ${t('bill {n}', { n: billNo.trim() })}` : ''), 0],
              [t('What is wrong'), problem, 1],
              [t('Photos'), photos.length ? `${photos.length}/3` : t('No photo'), 1],
            ] as [string, string, number][]).map(([k, v, to]) => (
              <div key={k} className="flex items-start gap-2 py-2 pl-3 pr-1">
                <div className="min-w-0 flex-1"><div className="text-[12px] text-[var(--text-3)]">{k}</div><div className="whitespace-pre-wrap break-words text-[13px] font-semibold">{v}</div></div>
                <button type="button" onClick={() => { setError(''); setStep(to); }} className="min-h-11 shrink-0 rounded-full px-3 text-[13px] font-semibold text-[var(--accent-text)] active:bg-[var(--surface-3)]">{t('Change')}</button>
              </div>
            ))}
          </div>
        )}
        {error && <Notice tone="red" role="alert">{line(error)}</Notice>}
      </MCard>
      { }
      <div className={`sticky z-20 -mx-3 flex gap-2 border-t border-[var(--border)] bg-[var(--bg)] px-3 pb-2 pt-3 ${cartShows ? 'bottom-[72px]' : 'bottom-0'}`}>
        {step > 0 && <div className="w-1/3"><BigButton tone="ghost" onClick={back} disabled={busy}>{t('Back')}</BigButton></div>}
        <div className="flex-1">
          {step < STEPS.length - 1
            ? <BigButton onClick={next}>{t('Next')}</BigButton>
            : <BigButton onClick={() => void send()} busy={busy}>{busy ? t(kind === 'warranty' ? 'Sending warranty claim…' : 'Sending complaint…') : kind === 'warranty' ? t('Send warranty claim') : t('Send complaint')}</BigButton>}
        </div>
      </div>
      </div>

      {loadError ? <InlineError error={loadError} onRetry={() => setTick((n) => n + 1)} /> : rows == null ? <Skeleton rows={3} /> : (
        <>
          <div>
            <SectionTitle>{t('Open')}</SectionTitle>
            {open.length === 0 ? <EmptyState title={t('Nothing open')} sub={t('Complaints and warranty claims you send show here until they are settled.')} /> : <RequestList rows={open} fresh={fresh} onOpen={setOpenRef} />}
          </div>
          {done.length > 0 && <div><SectionTitle>{t('Settled')}</SectionTitle><RequestList rows={done.slice(0, 30)} fresh={fresh} onOpen={setOpenRef} /></div>}
          <RequestSheet r={openRef} onClose={() => setOpenRef(null)} />
        </>
      )}
    </div>
  );
}

function nextLine(r: SupportRequest, t: ReturnType<typeof useT>): string {
  if (r.stage === 'Resolved' || r.stage === 'Not accepted' || r.stage === 'Cancelled') {
    return [r.closedOn ? t('Closed {d}', { d: indiaDateLabel(r.closedOn) }) : '', r.closingNote].filter(Boolean).join(': ');
  }
  const who = r.centre ? `${r.centre}${r.technician ? ` (${r.technician})` : ''}` : '';
  if (r.visitOn) return t('{who} visits {d}', { who: who || t('Service centre'), d: indiaDateLabel(r.visitOn) });
  if (who) return r.dueBy ? t('With {who}, expected by {d}', { who, d: indiaDateLabel(r.dueBy) }) : t('With {who}', { who });
  return r.dueBy ? t('Avatar will give it to a service centre; expected by {d}', { d: indiaDateLabel(r.dueBy) }) : t('Avatar will give it to a service centre');
}
function RequestList({ rows, fresh, onOpen }: { rows: SupportRequest[]; fresh?: string; onOpen: (r: SupportRequest) => void }) {
  const t = useT();
  return (
    <MCard>{rows.map((r) => (
      <div key={r.reference} id={`req-${r.reference}`} className={fresh === r.reference ? 'rounded-[var(--r-md)] bg-[var(--accent-soft)] ring-2 ring-[var(--accent)]' : ''}>
        <ListRow title={r.product || (r.kind === 'warranty' ? t('Warranty claim') : t('Complaint'))}
          subtitle={<span>{r.reference} · {indiaDateLabel(r.date)} · {nextLine(r, t)}{r.happyCode && <span className="block font-semibold text-[var(--text)]">{t('Happy Code {n}: tell it to the technician only when the job is done.', { n: r.happyCode })}</span>}</span>}
          rightSub={<StatusText tone={STAGE_TONE[r.stage] || 'ink'}>{t(r.stage)}</StatusText>} onClick={() => onOpen(r)} />
      </div>
    ))}</MCard>
  );
}
function RequestSheet({ r, onClose }: { r: SupportRequest | null; onClose: () => void }) {
  const { t, line } = useLang();
  const closed = !!r && ['Resolved', 'Not accepted', 'Cancelled'].includes(r.stage);
  return (
    <BottomSheet open={!!r} onClose={onClose} title={r ? `${r.reference} · ${t(r.stage)}` : ''}>
      {r && (
        <div className="space-y-3">
          <MCard className="space-y-1 p-3.5 text-[13.5px]">
            <div className="font-semibold">{r.product || (r.kind === 'warranty' ? t('Warranty claim') : t('Complaint'))}</div>
            {r.problem && <div className="text-[var(--text-2)]">{r.problem}</div>}
            <div className="text-[12.5px] text-[var(--text-3)]">{r.kind === 'warranty' ? t('Warranty claim') : t('Complaint')} · {t('sent {d}', { d: indiaDateLabel(r.date) })}{r.billNo ? ` · ${t('bill {n}', { n: r.billNo })}` : ''}</div>
          </MCard>
          <MCard className="space-y-2 p-3.5 text-[13.5px]">
            <div><span className="text-[var(--text-4)]">{t('Handled by')}: </span><b>{r.centre ? `${r.centre}${r.centreCity ? `, ${r.centreCity}` : ''}` : t('Avatar service team')}</b>{r.technician ? ` · ${r.technician}` : ''}</div>
            {r.centrePhone && <a href={`tel:${r.centrePhone.replace(/[^\d+]/g, '')}`} className="flex min-h-11 w-fit items-center rounded-full border border-[var(--border)] px-4 font-semibold text-[var(--accent-text)]">📞 {r.centreContact ? `${r.centreContact} · ` : ''}{r.centrePhone}</a>}
            {!closed && r.visitOn && <div><span className="text-[var(--text-4)]">{t('Visit on')}: </span><b>{indiaDateLabel(r.visitOn)}</b></div>}
            {!closed && r.dueBy && <div><span className="text-[var(--text-4)]">{t('Expected by')}: </span><b>{indiaDateLabel(r.dueBy)}</b></div>}
            {closed && r.closedOn && <div><span className="text-[var(--text-4)]">{t('Closed on')}: </span><b>{indiaDateLabel(r.closedOn)}</b></div>}
            {closed && r.closingNote && <div className="rounded-[var(--r-md)] bg-[var(--surface-3)] px-3 py-2"><div className="text-[12px] text-[var(--text-4)]">{t('Message from Avatar')}</div>{r.closingNote}</div>}
          </MCard>
          {!!r.steps?.length && (
            <div>
              <SectionTitle>{t('What happened')}</SectionTitle>
              <MCard>{r.steps.map((st, i) => <ListRow key={i} title={line(st.text)} subtitle={indiaDateLabel(st.on)} />)}</MCard>
            </div>
          )}
        </div>
      )}
    </BottomSheet>
  );
}
