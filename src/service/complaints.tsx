import React, { useMemo, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { IconPhone, IconChat, IconMap, IconPlus } from './icons';
import { useService } from './store';
import { getSession, type Complaint, type ReplacementTag } from './api';
import { shareOrDownloadTag, tagRows } from './replacementTagPdf';
import * as A from './actions';
import {
  Page, Pill, Rail, Button, Card, Section, LinkText, Row, List, Empty, Chips, Search, Field, Input, TextArea, Pick, Segmented, Note, Sheet,
  useRun, rupees, day, dayTime, plural, problemOf, isUrgent, isOpen, matches, statusWord, phoneOk, statusTone, telLink, whatsappLink, mapsLink, isPlaceholder, centreBalance, toast, productNameOf, todayIndia,
} from './kit';
import { complaintText, centreText, copyText, type CopyLook } from './copy';
import { AskSparesSheet, lowStock } from './stock';
import { useCentreHealth } from './centres';
import { ComplaintPhotos } from './photos';
import { Stepper } from './kit';
import { complaintStage, countComplaintStages, isLateComplaint, lateDays } from '../utils/complaintStage';
import { brandText, profile } from '../../server/lib/companyProfileCore.mjs';


export function TicketCard({ c, showCentre = true }: { c: Complaint; showCentre?: boolean }) {
  const svc = useService();
  const { look, office, admin, act } = svc;
  const nav = useNavigate();
  const [expanded, setExpanded] = useState(false);
  const [sheet, setSheet] = useState<OpenSheet>(null);
  const r = useRun();
  const madeTag = (svc.data.replacementTags || []).find((t) => t.complaintId === c.id && t.status === 'Approved' && t.tagNumber);
  const centre = c.assignedServiceCentreId ? look.centre.get(c.assignedServiceCentreId) : undefined;
  const product = productNameOf(c, look.product);
  const days = Math.max(0, Math.floor((Date.now() - c.createdAt) / 86_400_000));
  const urgent = isUrgent(c) && isOpen(c);
  const late = isLate(c);
  const name = isPlaceholder(c.customerName) ? 'No name' : c.customerName;
  const phone = c.customerMobile && !isPlaceholder(c.customerMobile) ? c.customerMobile : '';
  const address = [c.address, c.city].filter((x) => x && !isPlaceholder(x)).join(', ');
  const mineToWork = !office && c.assignedServiceCentreId === svc.myCentre;

  let next: { label: string; go: () => void; tone?: 'primary' | 'ok' } | null = null;
  if (office) {
    if (c.status === 'Registered') next = { label: 'Send to a centre', go: () => setSheet('send') };
    else if (c.status === 'Completed' && admin) next = { label: 'Close it', go: () => setSheet('close'), tone: 'ok' };
  } else if (mineToWork) {
    if (['Assigned', 'Accepted'].includes(c.status)) next = { label: 'Start', go: () => { void r.run(() => act(A.startJob(c)), 'Started. The office can see you are on it.'); } };
    else if (c.status === 'WIP') next = { label: 'Complete', go: () => setSheet('finish'), tone: 'ok' };
  }

  return (
    <div className={`s-card overflow-hidden ${urgent ? 'ring-1 ring-[var(--warn)]' : ''}`}>
      <button type="button" onClick={() => setExpanded((v) => !v)} aria-expanded={expanded} className="s-press flex w-full items-start gap-3 p-3.5 text-left">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <span className="break-words text-[15.5px] font-semibold text-[var(--text)]">{name}</span>
            {urgent && <Pill tone="warn">Urgent</Pill>}
          </div>
          <div className="mt-0.5 break-words text-[13.5px] text-[var(--text-2)]">{problemOf(c)}</div>
          <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-[12.5px] text-[var(--text-3)]">
            <Pill tone={c.codeWaiting ? 'warn' : statusTone(c.status)}>{statusWord(c)}</Pill>
            {office && c.status === 'Registered' && c.returnedNote && <Pill tone="bad">Sent back by a centre</Pill>}
            {svc.waitingOn.has(c.id) && <Pill tone="warn">Waiting to send</Pill>}
            {madeTag ? <Pill tone="info">Tag {madeTag.tagNumber}</Pill> : c.replacementRef && <Pill tone="info">Replacement</Pill>}
            {showCentre && centre && <span className="break-words">{centre.centreName}</span>}
            {!showCentre && product && <span className="break-words">{product}</span>}
          </div>
          {svc.refusedOn.has(c.id) && <div className="mt-1.5 text-[12.5px] font-medium text-[var(--bad)]">Not accepted, undone: {svc.refusedOn.get(c.id)}</div>}
        </div>
        <div className="shrink-0 text-right">
          <div className={`s-num text-[15px] font-semibold ${late ? 'text-[var(--bad)]' : 'text-[var(--text-2)]'}`}>{days === 0 ? 'today' : `${days}d`}</div>
          <svg aria-hidden viewBox="0 0 24 24" width={18} height={18} className={`ml-auto mt-1 text-[var(--text-4)] transition-transform ${expanded ? 'rotate-180' : ''}`} fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round"><path d="M6 9l6 6 6-6" /></svg>
        </div>
      </button>

      {!expanded && next && (
        <div className="px-3.5 pb-3.5">
          <Button small tone={next.tone || 'primary'} disabled={r.busy} onClick={next.go}>{r.busy ? 'Saving…' : next.label}</Button>
          {r.error && <div className="mt-2"><Note tone="bad">{r.error}</Note></div>}
        </div>
      )}
      {expanded && (
        <div className="space-y-3 border-t border-[var(--border-soft)] p-3.5 pt-3">
          {phone && (
            <div className="grid grid-cols-2 gap-2">
              <a href={telLink(phone)} className="s-press inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-[var(--r-md)] border border-[var(--border)] text-[14px] font-semibold text-[var(--accent-text)]"><IconPhone width={18} height={18} />Call {phone}</a>
              <a href={whatsappLink(phone, `Namaste ${name}, this is about ${brandText('your Avatar complaint')} ${c.complaintNumber}.`)} target="_blank" rel="noreferrer" className="s-press inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-[var(--r-md)] border border-[var(--border)] text-[14px] font-semibold text-[var(--ok)]"><IconChat width={18} height={18} />WhatsApp</a>
            </div>
          )}
          <dl className="grid grid-cols-[88px_1fr] gap-x-3 gap-y-1.5 text-[14px]">
            <dt className="text-[var(--text-3)]">Problem</dt><dd className="text-[var(--text)]">{problemOf(c)}</dd>
            <dt className="text-[var(--text-3)]">Product</dt><dd>{product || 'Not written'}{c.warrantyStatus ? <span className={c.warrantyStatus === 'In Warranty' ? 'text-[var(--ok)]' : 'text-[var(--text-3)]'}> · {c.warrantyStatus === 'In Warranty' ? 'in warranty' : c.warrantyStatus.toLowerCase()}</span> : null}</dd>
            {address && <><dt className="text-[var(--text-3)]">Address</dt><dd>{address}</dd></>}
            {office && <><dt className="text-[var(--text-3)]">Centre</dt><dd>{centre ? `${centre.centreName}${centre.mobile ? ` · ${centre.mobile}` : ''}` : 'Not sent yet'}</dd></>}
            {c.assignedServiceCentreId && c.serviceFee != null && <><dt className="text-[var(--text-3)]">Payout</dt><dd className="s-num">{rupees(c.serviceFee)}</dd></>}
            {c.replacementRef && <><dt className="text-[var(--text-3)]">Tag</dt><dd>Replacement{c.replacementRef !== 'waiting' ? ` · ${c.replacementRef} · ${(c.replacementStatus || '').toLowerCase()}` : ' · waiting to send'}</dd></>}
            {c.serviceRemarks && <><dt className="text-[var(--text-3)]">Last note</dt><dd>{c.serviceRemarks}</dd></>}
            <dt className="text-[var(--text-3)]">Number</dt><dd className="s-num text-[var(--text-2)]">{c.complaintNumber} · {day(c.createdAt)}</dd>
          </dl>
          {r.error && <Note tone="bad">{r.error}</Note>}
          {next && <Button tone={next.tone || 'primary'} disabled={r.busy} onClick={next.go}>{r.busy ? 'Saving…' : next.label}</Button>}
          {madeTag && <Button small tone="quiet" onClick={() => setSheet('tagview')}>Show the replacement tag</Button>}
          {office && <CopyButton c={c} />}
          <div className="grid grid-cols-3 gap-2">
            { }
            {office && <Button small tone="quiet" onClick={() => setSheet('edit')}>Edit details</Button>}
            {isOpen(c) && <Button small tone="quiet" onClick={() => setSheet('note')}>Add a note</Button>}
            <Button small tone="quiet" onClick={() => nav(`/s/c/${c.id}`)}>Full page</Button>
          </div>
        </div>
      )}

      {sheet === 'tagview' && madeTag && <TagViewSheet c={c} tag={madeTag} onClose={() => setSheet(null)} />}
      {sheet === 'send' && <SendToCentreSheet open c={c} onClose={() => setSheet(null)} />}
      {sheet === 'finish' && <FinishSheet open c={c} onClose={() => setSheet(null)} />}
      {sheet === 'close' && <CloseSheet c={c} onClose={() => setSheet(null)} />}
      <TextSheet open={sheet === 'note'} title="Add a note" label="Note" button="Save note" onClose={() => setSheet(null)} onSave={(t) => act(A.addNote(c, t))} done="Note saved." />
      {sheet === 'edit' && <EditSheet c={c} onClose={() => setSheet(null)} />}
    </div>
  );
}

function useCopyLook(): CopyLook {
  const { look } = useService();
  return { productName: (c) => productNameOf(c, look.product), centreName: (id) => (id ? look.centre.get(id)?.centreName || '' : '') };
}
export function CopyButton({ c, list, centreName, label }: { c?: Complaint; list?: Complaint[]; centreName?: string; label?: string }) {
  const copyLook = useCopyLook();
  const [done, setDone] = useState(false);
  const copy = async () => {
    const text = c ? complaintText(c, copyLook) : centreText(centreName || 'Centre', list || [], copyLook);
    if (await copyText(text)) { setDone(true); toast('Copied. Paste it in WhatsApp.'); window.setTimeout(() => setDone(false), 2000); }
    else toast('Could not copy on this phone. Long-press the text instead.', 'bad');
  };
  return <Button small tone="quiet" onClick={copy}>{done ? 'Copied' : label || 'Copy for centre'}</Button>;
}

function CloseSheet({ c, onClose }: { c: Complaint; onClose: () => void }) {
  const { act } = useService();
  const [text, setText] = useState('');
  const [payout, setPayout] = useState(c.serviceFee != null ? String(c.serviceFee) : String(profile().service.feeTown));
  const r = useRun();
  const save = () => {
    const amount = payout.trim() === '' ? null : Number(payout);
    if (!text.trim()) { r.setError('Write why it is closed.'); return; }
    if (c.assignedServiceCentreId && (amount == null || !Number.isFinite(amount) || amount < 0)) { r.setError('The payout should be a number, 0 or more.'); return; }
    const changes = [...(c.assignedServiceCentreId && amount != null && (amount !== c.serviceFee || c.feeHold) ? A.setPayout(c, amount) : []), ...A.closeJob(c, text.trim())];
    r.run(() => act(changes), 'Closed.', onClose);
  };
  return (
    <Sheet open onClose={onClose} title="Close this complaint" footer={<div className="pb-1"><Button tone="ok" busy={r.busy} onClick={save}>{r.busy ? 'Closing…' : 'Close complaint'}</Button></div>}>
      {c.status !== 'Completed' && <div className="mb-3"><Note tone="warn">Closing without the customer’s Happy Code. It is recorded as closed by the office.</Note></div>}
      {c.assignedServiceCentreId
        ? <Field label="Payout to the centre (₹)" hint="What the centre earns for this job. Paid into its account once."><Input inputMode="decimal" value={payout} onChange={(e) => setPayout(e.target.value)} /></Field>
        : <p className="mb-3 text-[13.5px] text-[var(--text-3)]">Not sent to a centre, so no payout.</p>}
      <Field label="Why is it closed?"><TextArea value={text} maxLength={500} onChange={(e) => setText(e.target.value)} /></Field>
      {r.error && <Note tone="bad">{r.error}</Note>}
    </Sheet>
  );
}

function PayoutSheet({ c, onClose }: { c: Complaint; onClose: () => void }) {
  const { act } = useService();
  const [payout, setPayout] = useState(c.serviceFee != null ? String(c.serviceFee) : String(profile().service.feeTown));
  const r = useRun();
  const save = () => {
    const amount = Number(payout);
    if (payout.trim() === '' || !Number.isFinite(amount) || amount < 0) { r.setError('The payout should be a number, 0 or more.'); return; }
    r.run(() => act(A.setPayout(c, amount)), 'Payout saved.', onClose);
  };
  return (
    <Sheet open onClose={onClose} title="Payout for this job" footer={<div className="pb-1"><Button busy={r.busy} onClick={save}>{r.busy ? 'Saving…' : 'Save payout'}</Button></div>}>
      <Field label="Payout to the centre (₹)" hint={c.status === 'Closed' ? 'This job is closed: the centre’s account is put right to this amount.' : 'Paid into the centre’s account once, when the job closes. The centre sees it.'}>
        <Input inputMode="decimal" value={payout} onChange={(e) => setPayout(e.target.value)} autoFocus />
      </Field>
      {r.error && <Note tone="bad">{r.error}</Note>}
    </Sheet>
  );
}

function EditSheet({ c, onClose }: { c: Complaint; onClose: () => void }) {
  const { office, act } = useService();
  const r = useRun();
  const { data } = useService();
  const start = { customerName: c.customerName, customerMobile: c.customerMobile, address: c.address, city: c.city, productId: c.productId || 0, purchaseDate: c.purchaseDate || 0, productModel: c.productModel, serialNumber: c.serialNumber, issueDescription: c.issueDescription, warrantyStatus: c.warrantyStatus || 'Pending Check', priority: c.priority || 'Normal', billNumber: c.billNumber || '', warrantyCardNumber: c.warrantyCardNumber || '', dealerName: c.dealerName || '', pincode: c.pincode || '' };
  const [f, setF] = useState(start);
  const set = (k: keyof typeof start) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setF({ ...f, [k]: e.target.value });
  const changed = Object.fromEntries(Object.entries(f).filter(([k, v]) => String(v ?? '') !== String((start as Record<string, unknown>)[k] ?? '') && (office || k !== 'priority'))) as A.EditFields;
  const save = () => {
    if ('customerMobile' in changed && f.customerMobile.trim() && !phoneOk(f.customerMobile)) { r.setError('The phone number must have 10 digits.'); return; }
    r.run(() => act(A.editComplaint(c, changed)), 'Saved.', onClose);
  };
  return (
    <Sheet open onClose={onClose} title="Edit details" footer={<div className="pb-1"><Button disabled={r.busy || !Object.keys(changed).length || !f.customerName.trim()} onClick={save}>{r.busy ? 'Saving…' : Object.keys(changed).length ? 'Save changes' : 'Nothing changed'}</Button></div>}>
      {r.error && <div className="mb-3"><Note tone="bad">{r.error}</Note></div>}
      <Field label="Customer name"><Input value={f.customerName} maxLength={120} onChange={set('customerName')} /></Field>
      <Field label="Phone"><Input inputMode="tel" maxLength={16} value={f.customerMobile} onChange={set('customerMobile')} /></Field>
      <Field label="Address"><TextArea rows={2} maxLength={300} value={f.address} onChange={set('address')} /></Field>
      <Field label="Town"><Input value={f.city} onChange={set('city')} /></Field>
      <Field label="Pincode"><Input inputMode="numeric" value={f.pincode} onChange={set('pincode')} /></Field>
      {office && <Field label="Product" hint="The centre picks spares from this product's list."><Pick<number> label="Product" value={f.productId || null} placeholder="Choose the product" onChange={(v) => setF({ ...f, productId: v })} options={data.products.filter((p) => p.active || p.id === f.productId).map((p) => ({ value: p.id, label: p.productName, sub: [p.category, p.model].filter(Boolean).join(' · ') }))} empty="No products in the list." /></Field>}
      <Field label={office ? 'Model / product written' : 'Product'}><Input value={f.productModel} onChange={set('productModel')} /></Field>
      <Field label="Purchase date"><Input type="date" value={f.purchaseDate ? new Date(f.purchaseDate).toISOString().slice(0, 10) : ''} onChange={(e) => setF({ ...f, purchaseDate: e.target.value ? new Date(`${e.target.value}T12:00:00`).getTime() : 0 })} /></Field>
      <Field label="Serial number"><Input value={f.serialNumber} onChange={set('serialNumber')} /></Field>
      <Field label="Bill number"><Input value={f.billNumber} onChange={set('billNumber')} /></Field>
      <Field label="Warranty card number"><Input value={f.warrantyCardNumber} onChange={set('warrantyCardNumber')} /></Field>
      <Field label="Bought from (dealer)"><Input value={f.dealerName} onChange={set('dealerName')} /></Field>
      <Field label="Problem"><TextArea rows={3} maxLength={1000} value={f.issueDescription} onChange={set('issueDescription')} /></Field>
      <Field label="Warranty"><Segmented value={f.warrantyStatus} onChange={(v) => setF({ ...f, warrantyStatus: v })} options={[{ key: 'In Warranty', label: 'In warranty' }, { key: 'Out of Warranty', label: 'Out' }, { key: 'Pending Check', label: 'Not sure' }]} /></Field>
      {office && <Field label="Priority"><Segmented value={f.priority === 'Urgent' ? 'Urgent' : 'Normal'} onChange={(v) => setF({ ...f, priority: v })} options={[{ key: 'Normal', label: 'Normal' }, { key: 'Urgent', label: 'Urgent' }]} /></Field>}
    </Sheet>
  );
}

function Tickets({ list, limit = 60, showCentre = true, empty }: { list: Complaint[]; limit?: number; showCentre?: boolean; empty: React.ReactNode }) {
  const [n, setN] = useState(limit);
  if (!list.length) return <>{empty}</>;
  return (
    <div className="space-y-2">
      {list.slice(0, n).map((c) => <TicketCard key={c.id} c={c} showCentre={showCentre} />)}
      {list.length > n && limit >= 10 && <Button tone="quiet" onClick={() => setN(n + 60)}>Show {Math.min(60, list.length - n)} more</Button>}
    </div>
  );
}

const newestFirst = (a: Complaint, b: Complaint) => (Number(isUrgent(b) && isOpen(b)) - Number(isUrgent(a) && isOpen(a))) || b.updatedAt - a.updatedAt;


export const isLate = (x: Complaint) => isLateComplaint(x.status, x.createdAt);
export function OfficeHome() {
  const { data, me } = useService();
  const nav = useNavigate();
  const { health } = useCentreHealth();
  const c = data.complaints;
  const notSent = c.filter((x) => x.status === 'Registered').length;
  const toClose = c.filter((x) => x.status === 'Completed').length;
  const late = c.filter(isLate).length;
  const also = [
    { n: data.spareRequests.filter((r) => r.status === 'REQUESTED').length, title: 'Centres asking for spares', to: '/s/stock?show=requests' },
    { n: data.spareTransferLogs.filter((l) => l.transferType === 'CENTRE_USED_RETURN' && l.status === 'PENDING').length, title: 'Used spares coming back', to: '/s/stock?show=returns' },
    { n: (data.replacementTags || []).filter((t) => t.status === 'Pending').length, title: me.role === 'ADMIN' ? 'Replacement tags to approve' : 'Replacement tags waiting for an admin', to: '/s/complaints?show=tags' },
    { n: data.tagRequests.filter((t) => t.status === 'SUBMITTED').length, title: 'Warranty claim tags to answer', to: '/s/more/tags' },
    { n: lowStock(data).length, title: 'Spares running low', to: '/s/stock?low=1' },
    { n: health?.shortages.length || 0, title: 'Centres running short of a spare', to: '/s/centres?short=1' },
    { n: health?.centres.filter((x) => x.overdue).length || 0, title: 'Centre visits overdue', to: '/s/centres' },
  ].filter((w) => w.n > 0);
  const hour = new Date().getHours();
  const hello = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';
  const jobs = [
    { n: notSent, title: 'Send new complaints to a centre', none: 'No new complaint waiting', to: '/s/complaints?show=new', tone: 'var(--accent-text)' },
    { n: toClose, title: 'Close the finished ones', none: 'Nothing finished to close', to: '/s/complaints?show=done', tone: 'var(--ok)' },
    { n: late, title: `Chase jobs at centres over ${lateDays()} days old`, none: 'No centre is running late', to: '/s/complaints?show=late', tone: 'var(--bad)' },
  ];
  return (
    <div>
      <div className="s-band px-4 pb-5" style={{ paddingTop: 'max(env(safe-area-inset-top), 18px)' }}>
        <div className="relative z-[1]">
          <div className="text-[14px] opacity-80">{hello}, {me.name.split(' ')[0]}</div>
          <div className="s-h mt-1 text-[24px] leading-tight">What to do now</div>
        </div>
      </div>
      <main className="space-y-3 px-4 pb-8 pt-4">
        {jobs.map((j) => (
          <button key={j.title} type="button" onClick={() => nav(j.to)} className="s-card s-press flex w-full items-center gap-3 p-4 text-left">
            <span className="min-w-0 flex-1">
              <span className="block text-[16px] font-semibold text-[var(--text)]">{j.n ? j.title : j.none}</span>
              {j.n > 0 && <span className="block text-[13px] text-[var(--text-3)]">Tap to see them</span>}
            </span>
            <span className="s-num text-[28px] font-bold leading-none" style={{ color: j.n ? j.tone : 'var(--text-4)' }}>{j.n}</span>
          </button>
        ))}
        <Button onClick={() => nav('/s/new')}><IconPlus width={18} height={18} /> New complaint</Button>
        {also.length > 0 && (
          <Section title="Also waiting">
            <List>{also.map((w) => <Row key={w.title} title={w.title} onClick={() => nav(w.to)} right={w.n} />)}</List>
          </Section>
        )}
        <div className="grid grid-cols-2 gap-2 pt-1">
          <Button tone="quiet" small onClick={() => nav('/s/stock?send=1')}>Send spares</Button>
          <Button tone="quiet" small onClick={() => nav('/s/stock')}>Stock</Button>
        </div>
      </main>
    </div>
  );
}


type Show = 'new' | 'centres' | 'done' | 'late' | 'urgent' | 'closed' | 'tags' | 'made' | 'all';
export function ComplaintsTab() {
  const { data } = useService();
  const nav = useNavigate();
  const { look } = useService();
  const [params, setParams] = useSearchParams();
  const show = (params.get('show') as Show) || 'new';
  const centre = params.get('centre') ? Number(params.get('centre')) : null;
  const [q, setQ] = useState('');
  const set = (k: string, v: string | null) => { const p = new URLSearchParams(params); if (v == null) p.delete(k); else p.set(k, v); setParams(p, { replace: true }); };

  const groups: Record<Show, (c: Complaint) => boolean> = {
    new: (c) => c.status === 'Registered',
    centres: (c) => complaintStage(c.status) === 'atCentre',
    done: (c) => c.status === 'Completed',
    late: isLate,
    urgent: (c) => isOpen(c) && isUrgent(c),
    closed: (c) => ['Closed', 'Rejected', 'Cancelled'].includes(c.status),
    tags: (c) => (data.replacementTags || []).some((t) => t.complaintId === c.id && t.status === 'Pending'),
    made: (c) => (data.replacementTags || []).some((t) => t.complaintId === c.id && t.status === 'Approved'),
    all: () => true,
  };
  const base = data.complaints.filter((c) => centre == null || c.assignedServiceCentreId === centre);
  // A search looks in every list. What is in the chosen list comes alone; when nothing is there, the others show.
  const found = useMemo(() => base.filter((c) => matches(c, q, data)).sort(newestFirst), [base, q, data]);
  const here = found.filter(groups[show]);
  const elsewhere = !!q.trim() && !here.length && found.length > 0;
  const list = elsewhere ? found : here;
  const count = (s: Show) => base.filter(groups[s]).length;

  return (
    <Page title="Find a complaint" action={<button type="button" onClick={() => nav('/s/new')} aria-label="New complaint" className="mr-1 grid h-11 w-11 place-items-center rounded-full bg-[var(--accent)] text-[var(--on-accent)]"><IconPlus width={20} height={20} /></button>}>
      <Search value={q} onChange={setQ} placeholder="Name, phone, number, city…" />
      <div className="mt-3">
        <Chips<Show> value={show} onChange={(v) => set('show', v)} options={[
          { key: 'new', label: 'Not sent', count: count('new') },
          { key: 'centres', label: 'At centres', count: count('centres') },
          { key: 'done', label: 'To close', count: count('done') },
          { key: 'late', label: `Late (over ${lateDays()} days)`, count: count('late') },
          { key: 'urgent', label: 'Urgent', count: count('urgent') },
          { key: 'closed', label: 'Closed', count: count('closed') },
          ...(count('tags') || show === 'tags' ? [{ key: 'tags' as Show, label: 'Tags to approve', count: count('tags') }] : []),
          ...(count('made') || show === 'made' ? [{ key: 'made' as Show, label: 'Replacement tags', count: count('made') }] : []),
          { key: 'all', label: 'All', count: base.length },
        ]} />
      </div>
      <div className="mt-2">
        <Pick<number> label="Centre" value={centre} placeholder="Every centre" onChange={(v) => set('centre', v ? String(v) : null)}
          options={[{ value: 0, label: 'Every centre' }, ...data.serviceCentres.map((c) => ({ value: c.id, label: c.centreName, sub: c.city }))]} />
      </div>
      {centre != null && centre > 0 && base.some(isOpen) && (
        <div className="mt-2"><CopyButton list={base.filter((c) => isOpen(c) && c.status !== 'Completed')} centreName={look.centre.get(centre)?.centreName} label={`Copy all open for ${look.centre.get(centre)?.centreName || 'this centre'}`} /></div>
      )}
      <div className="mb-2 mt-4 text-[13px] text-[var(--text-3)]">{plural(list.length, 'complaint')}{q ? ` matching “${q}”` : ''}{elsewhere ? ', in the other lists' : ''}
        {q.trim() && !elsewhere && found.length > here.length && <> · <LinkText onClick={() => set('show', 'all')}>{found.length - here.length} more in other lists</LinkText></>}</div>
      {(show === 'centres' || show === 'late') && centre == null && !elsewhere
        ? <ByCentre list={list} empty={<Empty title={q ? 'Nothing matches' : 'None here'} sub={q ? 'Try a shorter word, or a phone number.' : 'No centre has a job right now.'} />} />
        : <Tickets list={list} empty={<Empty title={q ? 'Nothing matches' : 'None here'} sub={q ? 'Try a shorter word, or a phone number.' : 'Nothing in this list right now.'} />} />}
    </Page>
  );
}

function ByCentre({ list, empty }: { list: Complaint[]; empty: React.ReactNode }) {
  const { look } = useService();
  const [open, setOpen] = useState<number | null>(null);
  const groups = useMemo(() => {
    const m = new Map<number, Complaint[]>();
    for (const c of list) {
      const id = c.assignedServiceCentreId;
      if (id == null || !look.centre.get(id)?.active) continue;
      if (!m.has(id)) m.set(id, []);
      m.get(id)!.push(c);
    }
    return [...m.entries()].map(([id, jobs]) => ({ centre: look.centre.get(id)!, jobs, oldest: Math.max(...jobs.map((j) => Math.floor((Date.now() - j.createdAt) / 86_400_000))) }))
      .sort((a, b) => b.jobs.length - a.jobs.length || b.oldest - a.oldest);
  }, [list, look]);
  if (!groups.length) return <>{empty}</>;
  return (
    <div className="space-y-2">
      {groups.map(({ centre, jobs, oldest }) => {
        const on = open === centre.id;
        return (
          <div key={centre.id} className="s-card overflow-hidden">
            <button type="button" onClick={() => setOpen(on ? null : centre.id)} aria-expanded={on} className="s-press flex w-full items-center gap-3 p-3.5 text-left">
              <span className="s-num grid h-11 min-w-11 place-items-center rounded-[12px] bg-[var(--accent-soft)] px-2 text-[17px] font-bold text-[var(--accent-text)]">{jobs.length}</span>
              <div className="min-w-0 flex-1">
                <div className="break-words text-[15.5px] font-semibold text-[var(--text)]">{centre.centreName}</div>
                <div className="break-words text-[13px] text-[var(--text-3)]">{[centre.city, centre.ownerName].filter(Boolean).join(' · ')}{jobs.some((j) => isUrgent(j)) ? ' · has urgent' : ''}</div>
              </div>
              <div className="shrink-0 text-right">
                <div className={`s-num text-[14px] font-semibold ${oldest > 7 ? 'text-[var(--bad)]' : 'text-[var(--text-2)]'}`}>{oldest}d</div>
                <div className="text-[11px] text-[var(--text-4)]">oldest</div>
              </div>
              <svg aria-hidden viewBox="0 0 24 24" width={18} height={18} className={`shrink-0 text-[var(--text-4)] transition-transform ${on ? 'rotate-180' : ''}`} fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round"><path d="M6 9l6 6 6-6" /></svg>
            </button>
            {on && (
              <div className="space-y-2 border-t border-[var(--border-soft)] bg-[var(--surface-2)] p-2.5">
                {centre.mobile && (
                  <div className="grid grid-cols-2 gap-2">
                    <a href={telLink(centre.mobile)} className="s-press inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-[var(--r-md)] border border-[var(--border)] bg-[var(--surface)] text-[13.5px] font-semibold text-[var(--accent-text)]"><IconPhone width={16} height={16} />Call centre</a>
                    <a href={whatsappLink(centre.mobile, `Namaste ${centre.ownerName || centre.centreName}, about your ${jobs.length} open ${brandText('Avatar')} ${jobs.length === 1 ? 'job' : 'jobs'}:`)} target="_blank" rel="noreferrer" className="s-press inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-[var(--r-md)] border border-[var(--border)] bg-[var(--surface)] text-[13.5px] font-semibold text-[var(--ok)]"><IconChat width={16} height={16} />WhatsApp</a>
                  </div>
                )}
                { }
                <CopyButton list={jobs.filter(isOpen)} centreName={centre.centreName} label={`Copy all ${jobs.filter(isOpen).length} for ${centre.centreName}`} />
                <Tickets list={[...jobs].sort((a, b) => a.createdAt - b.createdAt)} showCentre={false} empty={null} />
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}


type JobShow = 'todo' | 'done' | 'all';
export function CentreJobs() {
  const { data, myCentre, look, me } = useService();
  const nav = useNavigate();
  const [params, setParams] = useSearchParams();
  const asked = params.get('show');
  const show: JobShow = asked === 'done' || asked === 'all' ? asked : 'todo';
  const [q, setQ] = useState('');
  const centre = myCentre ? look.centre.get(myCentre) : undefined;
  const mine = data.complaints.filter((c) => c.assignedServiceCentreId === myCentre);
  const groups: Record<JobShow, (c: Complaint) => boolean> = {
    todo: (c) => ['Assigned', 'Accepted', 'WIP'].includes(c.status),
    done: (c) => ['Completed', 'Closed'].includes(c.status),
    all: () => true,
  };
  const found = mine.filter((c) => matches(c, q, data));
  const elsewhere = !!q.trim() && found.length > 0 && !found.some(groups[show]);
  const list = (elsewhere ? found : found.filter(groups[show])).sort(show === 'todo' ? (a, b) => a.createdAt - b.createdAt : newestFirst);
  const count = (s: JobShow) => mine.filter(groups[s]).length;
  const fresh = mine.filter((c) => c.status === 'Assigned' || c.status === 'Accepted').length;
  const working = mine.filter((c) => c.status === 'WIP').length;
  const waitingClose = countComplaintStages(mine.filter((c) => !c.codeWaiting).map((c) => c.status)).toClose;
  const codeWaiting = mine.filter((c) => c.codeWaiting).length;
  const arriving = data.stockShipments.filter((s) => s.receiverServiceCentreId === myCentre && s.status === 'SENT').length + data.spareRequests.filter((r) => r.serviceCentreId === myCentre && r.status === 'DISPATCHED').length;
  const balance = centreBalance(data.ledgerEntries, centre);

  return (
    <div>
      <div className="s-band px-4 pb-5" style={{ paddingTop: 'max(env(safe-area-inset-top), 18px)' }}>
        <div className="relative z-[1]">
          <div className="text-[14px] opacity-80">{centre?.centreName || me.name}</div>
          <div className="s-h mt-1 text-[26px] leading-tight">{count('todo') ? `${plural(count('todo'), 'job')} to do` : 'No jobs waiting'}</div>
          <div className="mt-4 grid grid-cols-3 gap-2">
            {[{ n: fresh, l: 'To start' }, { n: working, l: 'Working' }, { n: mine.filter((c) => c.status === 'Closed' && (c.closedAt || 0) > Date.now() - 30 * 864e5).length, l: 'Done lately' }].map((t) => (
              <div key={t.l} className="rounded-[14px] bg-white/12 px-3 py-2.5">
                <div className="s-num text-[24px] font-bold leading-none">{t.n}</div>
                <div className="mt-1 text-[12.5px] opacity-80">{t.l}</div>
              </div>
            ))}
          </div>
          { }
          {codeWaiting > 0 && <div className="mt-2.5 text-[13px] opacity-85">{plural(codeWaiting, 'job')} finished, code not checked yet (no signal)</div>}
          {waitingClose > 0 && <div className="mt-2.5 text-[13px] opacity-85">{plural(waitingClose, 'job')} done by you, waiting for the office to close</div>}
        </div>
      </div>
      <main className="px-4 pb-6 pt-4">
        {arriving > 0 && <div className="mb-3"><Card onClick={() => nav('/s/spares')} className="px-4 py-3"><div className="flex items-center gap-3"><span className="s-num grid h-9 min-w-9 place-items-center rounded-[10px] bg-[var(--ok-bg)] px-2 font-bold text-[var(--ok)]">{arriving}</span><div className="flex-1"><div className="font-semibold">Spares on the way to you</div><div className="text-[13px] text-[var(--text-3)]">Tap “I received them” when they arrive</div></div></div></Card></div>}
        <Search value={q} onChange={setQ} placeholder="Name, phone, number…" />
        <div className="mt-3">
          <Chips<JobShow> value={show} onChange={(v) => setParams({ show: v }, { replace: true })} options={[
            { key: 'todo', label: 'To do', count: count('todo') },
            { key: 'done', label: 'Done', count: count('done') },
            { key: 'all', label: 'All', count: mine.length },
          ]} />
        </div>
        <div className="mt-3">
          {elsewhere && <div className="mb-2 text-[13px] text-[var(--text-3)]">Found in your other jobs</div>}
          <Tickets list={list} showCentre={false} empty={<Empty title={q ? 'Nothing matches' : show === 'todo' ? 'Nothing to do' : 'None here'} sub={show === 'todo' ? 'When the office sends you a complaint it shows here.' : undefined} />} />
        </div>
        <div className="mt-4"><Button tone="quiet" onClick={() => nav('/s/new')}><IconPlus width={18} height={18} /> Register a complaint</Button></div>
        {balance !== 0 && <p className="mt-4 text-center text-[13px] text-[var(--text-3)]">Account: {balance > 0 ? `you owe ${rupees(balance)}` : `office owes you ${rupees(-balance)}`}</p>}
      </main>
    </div>
  );
}


type OpenSheet = null | 'rtag' | 'tagview' | 'edit' | 'send' | 'finish' | 'close' | 'note' | 'code' | 'reject' | 'handback' | 'delete' | 'correct' | 'tag' | 'tagAnswer' | 'spares' | 'payout' | 'replace';

export function ComplaintPage() {
  const { id } = useParams();
  const svc = useService();
  const { data, look, office, admin, me, act } = svc;
  const nav = useNavigate();
  const [open, setOpen] = useState<OpenSheet>(null);
  const r = useRun();
  const [photoCount, setPhotoCount] = useState(0);
  const c = look.complaint.get(Number(id));
  if (!c) return <Page title="Complaint" back><Empty title="This complaint is not in your list" sub="It may have moved to another centre or been deleted." action={<Button tone="quiet" onClick={() => nav('/s')}>Go to the list</Button>} /></Page>;

  const centre = c.assignedServiceCentreId ? look.centre.get(c.assignedServiceCentreId) : undefined;
  const product = look.product.get(c.productId);
  const used = data.complaintSpareUsages.filter((u) => u.complaintId === c.id);
  const tag = data.tagRequests.find((t) => t.complaintId === c.id);
  const rtag = (data.replacementTags || []).find((t) => t.complaintId === c.id);
  const requests = data.spareRequests.filter((x) => x.relatedComplaintId === c.id);
  const corrections = data.complaintCorrectionLogs.filter((x) => x.complaintId === c.id);
  const mineToWork = !office && c.assignedServiceCentreId === svc.myCentre;
  const doIt = (changes: ReturnType<typeof A.setStatus>, done: string) => r.run(() => act(changes), done);

  let next: { label: string; go: () => void; tone?: 'primary' | 'ok' } | null = null;
  if (office) {
    if (c.status === 'Registered') next = { label: 'Send to a centre', go: () => setOpen('send') };
    else if (c.status === 'Completed' && admin) next = { label: 'Close this complaint', go: () => setOpen('close'), tone: 'ok' };
  } else if (mineToWork) {
    if (['Assigned', 'Accepted'].includes(c.status)) next = { label: 'Start / on my way', go: () => { void doIt(A.startJob(c), 'Started. The office can see you are on it.'); } };
    else if (c.status === 'WIP') next = { label: 'Complete the complaint', go: () => setOpen('finish'), tone: 'ok' };
  }

  const more: { label: string; go: () => void; danger?: boolean }[] = [];
  if (office && ['Assigned', 'Accepted', 'WIP'].includes(c.status)) more.push({ label: 'Move to another centre', go: () => setOpen('send') });
  if (admin && ['Registered', 'Assigned', 'Accepted', 'WIP'].includes(c.status)) more.push({ label: 'Close without the Happy Code', go: () => setOpen('close') });
  if (office && c.assignedServiceCentreId && c.status !== 'Cancelled' && c.status !== 'Rejected') more.push({ label: c.serviceFee != null ? `Change the payout (${rupees(c.serviceFee)})` : 'Set the payout', go: () => setOpen('payout') });
  if (office && c.status !== 'Cancelled' && (rtag ? rtag.status === 'Refused' : !c.replacementRef)) more.push({ label: rtag ? 'Issue the replacement tag again' : 'Issue replacement tag', go: () => setOpen('replace') });
  if (mineToWork && ['Assigned', 'Accepted'].includes(c.status)) more.push({ label: 'Complete the complaint', go: () => setOpen('finish') });
  if (mineToWork && ['Assigned', 'Accepted', 'WIP'].includes(c.status)) more.push({ label: 'Ask for spares for this job', go: () => setOpen('spares') });
  if (office) more.unshift({ label: 'Edit details', go: () => setOpen('edit') });
  if (isOpen(c)) more.push({ label: 'Add a note', go: () => setOpen('note') });
  if (office && isOpen(c)) more.push({ label: 'New Happy Code for the customer', go: () => setOpen('code') });
  if ((office || mineToWork) && c.assignedServiceCentreId && (!tag || tag.status === 'CORRECTION_REQUIRED' || tag.status === 'REJECTED')) more.push({ label: tag ? 'Ask for the claim tag again' : 'Ask for a warranty claim tag', go: () => setOpen('tag') });
  if (office && ['Completed', 'Closed'].includes(c.status) && c.assignedServiceCentreId) more.push({ label: 'Change the spares used', go: () => setOpen('correct') });
  if (mineToWork && ['Assigned', 'Accepted', 'WIP'].includes(c.status)) more.push({ label: 'Hand back to the office', go: () => setOpen('handback'), danger: true });
  if (office && isOpen(c)) more.push({ label: 'Reject this complaint', go: () => setOpen('reject'), danger: true });
  if (office && (admin || me.role === 'REGISTRAR') && c.status !== 'Cancelled') more.push({ label: 'Delete this complaint', go: () => setOpen('delete'), danger: true });

  const address = [c.address, c.city].filter((x) => x && !isPlaceholder(x)).join(', ');
  const hasPhone = !!c.customerMobile && !isPlaceholder(c.customerMobile);
  return (
    <Page title={c.complaintNumber} back>
      <div className="s-card overflow-hidden">
        <div className="p-4">
          <div className="flex items-start gap-2">
            <div className="min-w-0 flex-1">
              <div className="s-h text-[21px] leading-tight">{isPlaceholder(c.customerName) ? 'No name' : c.customerName}</div>
              <div className="mt-0.5 text-[13.5px] text-[var(--text-3)]">Registered {dayTime(c.createdAt)}</div>
            </div>
            <Pill tone={c.codeWaiting ? 'warn' : statusTone(c.status)}>{statusWord(c)}</Pill>
          </div>
          <div className="mt-3"><Rail status={c.status} /></div>
          <div className="mt-1.5 grid grid-cols-4 gap-1 text-[10.5px] font-medium text-[var(--text-4)]"><span>Registered</span><span>Sent</span><span>Working</span><span>Done</span></div>
          {c.codeWaiting && <div className="mt-3"><Note tone="warn">Finished here. The Happy Code is checked when you have signal. If it is wrong the job opens again, so read the code back to the customer before you leave.</Note></div>}
          {office && c.status === 'Registered' && c.returnedNote && <div className="mt-3"><Note tone="bad">A centre sent this back: {c.returnedNote}</Note></div>}
          {office && c.feeHold && <div className="mt-3"><Note tone="warn">The centre registered this complaint itself. Its fee is paid only after you agree the payout. <button type="button" onClick={() => setOpen('payout')} className="min-h-[36px] font-semibold underline">Agree the payout</button></Note></div>}
          {!office && c.feeHold && <div className="mt-3"><Note tone="info">You registered this one. The office agrees the fee before it is paid.</Note></div>}
          {svc.waitingOn.has(c.id) && !c.codeWaiting && <div className="mt-3"><Note tone="warn">Waiting to send. Saved here; it goes to the server when you are online.</Note></div>}
          {svc.refusedOn.has(c.id) && <div className="mt-3"><Note tone="bad">Not accepted, so undone here. {svc.refusedOn.get(c.id)}</Note></div>}
          {isUrgent(c) && isOpen(c) && <div className="mt-3"><Note tone="warn">Urgent</Note></div>}
          <div className="mt-3 rounded-[12px] bg-[var(--surface-2)] p-3 text-[15px] leading-snug text-[var(--text)]">{problemOf(c)}</div>
        </div>
        {next && <div className="border-t border-[var(--border-soft)] p-4 pt-3"><Button tone={next.tone || 'primary'} disabled={r.busy} onClick={next.go}>{r.busy ? 'Saving…' : next.label}</Button></div>}
        {r.error && <div className="px-4 pb-4"><Note tone="bad">{r.error}</Note></div>}
      </div>

      {rtag && <ReplacementTagCard c={c} tag={rtag} onDecide={() => setOpen('rtag')} onShow={() => setOpen('tagview')} />}
      {office && isOpen(c) && <HappyCodeCard c={c} onNew={() => setOpen('code')} />}

      {office && <div className="mt-3"><CopyButton c={c} /></div>}

      { }
      {(hasPhone || address) && (
        <div className={`mt-3 grid gap-2 ${hasPhone ? 'grid-cols-3' : 'grid-cols-1'}`}>
          {hasPhone && <>
          <a href={telLink(c.customerMobile)} className="s-card s-press flex min-h-[64px] flex-col items-center justify-center gap-1 text-[13px] font-semibold text-[var(--accent-text)]"><IconPhone width={20} height={20} />Call</a>
          <a href={whatsappLink(c.customerMobile, `Namaste ${c.customerName}, this is about ${brandText('your Avatar complaint')} ${c.complaintNumber}.`)} target="_blank" rel="noreferrer" className="s-card s-press flex min-h-[64px] flex-col items-center justify-center gap-1 text-[13px] font-semibold text-[var(--ok)]"><IconChat width={20} height={20} />WhatsApp</a>
          </>}
          <a href={address ? mapsLink(address) : undefined} target="_blank" rel="noreferrer" aria-disabled={!address} className={`s-card s-press flex min-h-[64px] flex-col items-center justify-center gap-1 text-[13px] font-semibold ${address ? 'text-[var(--info)]' : 'pointer-events-none text-[var(--text-4)]'}`}><IconMap width={20} height={20} />Directions</a>
        </div>
      )}

      <Section title="Customer">
        <List>
          <Row title={c.customerMobile || 'No phone'} sub="Phone" />
          <Row title={address || 'No address'} sub="Address" wrap />
          {c.pincode && <Row title={c.pincode} sub="Pincode" />}
          {c.dealerName && <Row title={c.dealerName} sub="Bought from" />}
        </List>
      </Section>

      <Section title="Product">
        <List>
          <Row title={productNameOf(c, look.product) || 'No product'} sub={[product?.category, c.productModel && productNameOf(c, look.product) !== c.productModel ? `Model ${c.productModel}` : ''].filter(Boolean).join(' · ') || 'Product'} />
          {c.serialNumber && <Row title={c.serialNumber} sub="Serial number" />}
          <Row title={c.billNumber || 'Not written'} sub="Bill number" />
          <Row title={c.warrantyCardNumber || 'Not written'} sub="Warranty card number" />
          <Row title={c.warrantyStatus || 'Not checked'} sub={c.purchaseDate ? `Bought ${day(c.purchaseDate)}${product?.warrantyPeriodMonths ? ` · ${product.warrantyPeriodMonths} months warranty` : ''}` : 'Warranty'} />
        </List>
      </Section>

      <Section title="Service">
        <List>
          <Row title={centre?.centreName || 'Not sent to a centre yet'} sub={centre ? [centre.city, centre.mobile].filter(Boolean).join(' · ') : 'Centre'} right={c.serviceFee != null && centre ? rupees(c.serviceFee) : undefined} rightSub={c.serviceFee != null && centre ? 'payout' : undefined} />
          {c.serviceRemarks && <Row title={c.serviceRemarks} sub="Latest note" wrap />}
          {c.finalRemarks && <Row title={c.finalRemarks} sub="Closing words" wrap />}
          {c.completedAt && <Row title={dayTime(c.completedAt)} sub="Finished" />}
          {c.closedAt && <Row title={dayTime(c.closedAt)} sub="Closed" />}
        </List>
      </Section>

      {(used.length > 0 || corrections.length > 0) && (
        <Section title="Spares used" action={office && c.assignedServiceCentreId && ['Completed', 'Closed'].includes(c.status) ? <LinkText onClick={() => setOpen('correct')}>Change</LinkText> : undefined}>
          <List>
            {used.map((u) => <Row key={u.id} title={look.spare.get(u.spareId)?.spareName || 'Spare'} sub={[u.bucket === 'used' ? 'used part fitted' : 'fresh part fitted', u.unitValue && u.bucket !== 'used' ? `${rupees(u.unitValue)} each` : ''].filter(Boolean).join(' · ')} right={`× ${u.quantityUsed}`} />)}
            {corrections.map((x) => <Row key={x.id} title={`Corrected: ${x.reason || 'no reason'}`} sub={`${x.oldSpareUsageJson || 'none'} → ${x.newSpareUsageJson || 'none'} · ${day(x.createdAt)}`} />)}
          </List>
        </Section>
      )}

      {requests.length > 0 && (
        <Section title="Spares asked for this job">
          <List>{requests.map((x) => <Row key={x.id} title={`${look.spare.get(x.spareId)?.spareName || 'Spare'} × ${x.quantityRequested}`} sub={x.adminRemarks || x.reason} right={<Pill tone={x.status === 'FULFILLED' ? 'ok' : x.status === 'REJECTED' || x.status === 'CANCELLED' ? 'mute' : 'accent'}>{REQUEST_WORD[x.status] || x.status}</Pill>} />)}</List>
        </Section>
      )}

      {tag && (
        <Section title="Warranty claim tag">
          <Card className="p-4">
            <div className="flex items-center justify-between gap-2"><div className="font-semibold">{tag.reason || 'Claim tag'}</div><Pill tone={TAG_TONE[tag.status] || 'accent'}>{TAG_WORD[tag.status] || tag.status}</Pill></div>
            {tag.adminRemarks && <div className="mt-1 text-[13.5px] text-[var(--text-3)]">Office: {tag.adminRemarks}</div>}
            {office && tag.status === 'SUBMITTED' && <div className="mt-3"><Button small onClick={() => setOpen('tagAnswer')}>Answer this claim tag</Button></div>}
          </Card>
        </Section>
      )}

      {c.replacementRef && !rtag && (
        <Section title="Tag">
          <Card className="p-4"><div className="flex items-center justify-between gap-2"><div className="font-semibold">Replacement</div><Pill tone="info">{c.replacementRef === 'waiting' ? 'Waiting to send' : c.replacementStatus || 'Requested'}</Pill></div>
            <div className="mt-1 text-[13.5px] text-[var(--text-3)]">{c.replacementRef === 'waiting' ? 'The replacement case opens when this reaches the server.' : `Sent for replacement as ${c.replacementRef}.`}</div></Card>
        </Section>
      )}

      <Section title="Photos">
        <Card className="p-4"><ComplaintPhotos complaintId={c.id} canAdd={office || mineToWork} onCount={setPhotoCount} refreshKey={open} /></Card>
      </Section>

      {more.length > 0 && (
        <Section title="More">
          <List>{more.map((m) => <Row key={m.label} title={<span className={m.danger ? 'text-[var(--bad)]' : ''}>{m.label}</span>} onClick={m.go} />)}</List>
        </Section>
      )}

      <SendToCentreSheet open={open === 'send'} c={c} onClose={() => setOpen(null)} />
      <FinishSheet open={open === 'finish'} c={c} onClose={() => setOpen(null)} />
      {open === 'close' && <CloseSheet c={c} onClose={() => setOpen(null)} />}
      {open === 'payout' && <PayoutSheet c={c} onClose={() => setOpen(null)} />}
      {open === 'replace' && <IssueTagSheet c={c} onClose={() => setOpen(null)} onMade={() => setOpen('tagview')} />}
      {open === 'tagview' && rtag && <TagViewSheet c={c} tag={rtag} onClose={() => setOpen(null)} />}
      {open === 'rtag' && rtag && <DecideTagSheet c={c} tag={rtag} onClose={() => setOpen(null)} />}
      <TextSheet open={open === 'note'} title="Add a note" label="Note" button="Save note" onClose={() => setOpen(null)} onSave={(t) => act(A.addNote(c, t))} done="Note saved." />
      <TextSheet open={open === 'reject'} title="Reject this complaint" label="Why?" button="Reject" danger onClose={() => setOpen(null)} onSave={(t) => act(A.setStatus(c, 'Rejected', t, 'Reject'))} done="Rejected." />
      <TextSheet open={open === 'handback'} title="Hand back to the office" label="Why can’t you do it?" hint="The office will send it to another centre." button="Hand back" danger onClose={() => setOpen(null)} onSave={(t) => act(A.setStatus(c, 'Rejected', t, 'Hand back'))} done="Handed back to the office." after={() => nav('/s')} />
      <TextSheet open={open === 'delete'} title="Delete this complaint" label="Why?" hint="It is kept on the server as deleted, with its history." button="Delete" danger onClose={() => setOpen(null)} onSave={(t) => act(A.deleteComplaint(c, t))} done="Deleted." after={() => nav(-1)} />
      <TextSheet open={open === 'tag'} title="Ask for a warranty claim tag" label="What is the claim for?" hint="Add the bill, warranty card and product photos above. The office sees them with the claim." button="Ask the office" onClose={() => setOpen(null)} onSave={(t) => act(A.askClaimTag(c, t, photoCount > 0))}
        extra={open === 'tag' ? <ComplaintPhotos complaintId={c.id} canAdd={office || mineToWork} onCount={setPhotoCount} /> : undefined} done="Claim tag asked for." />
      <HappyCodeSheet open={open === 'code'} c={c} onClose={() => setOpen(null)} />
      <TagAnswerSheet open={open === 'tagAnswer'} complaintId={c.id} onClose={() => setOpen(null)} />
      <CorrectSheet open={open === 'correct'} c={c} onClose={() => setOpen(null)} />
      {open === 'edit' && <EditSheet c={c} onClose={() => setOpen(null)} />}
      {c.assignedServiceCentreId && <AskSparesSheet open={open === 'spares'} centreId={c.assignedServiceCentreId} complaintId={c.id} onClose={() => setOpen(null)} />}
    </Page>
  );
}


const RTAG_WORD: Record<string, string> = { Pending: 'Waiting for admin', Approved: 'Approved', Refused: 'Refused' };
const RTAG_TONE: Record<string, 'ok' | 'mute' | 'accent'> = { Pending: 'accent', Approved: 'ok', Refused: 'mute' };

function TagViewSheet({ c, tag, onClose }: { c: Complaint; tag: ReplacementTag; onClose: () => void }) {
  const { look } = useService();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const product = look.product.get(c.productId);
  const centre = c.assignedServiceCentreId ? look.centre.get(c.assignedServiceCentreId) : undefined;
  const info = { c, tag, productName: productNameOf(c, look.product) || c.productModel, productType: product?.category || '', model: product?.model || c.productModel, centreName: centre?.centreName };
  const pdf = async () => {
    setBusy(true); setErr('');
    try { await shareOrDownloadTag(info); } catch (e) { setErr(`Could not share the tag: ${(e as Error)?.message || e}`); }
    setBusy(false);
  };
  return (
    <Sheet open onClose={onClose} title="Replacement tag" footer={tag.tagNumber ? <div className="pb-1"><Button busy={busy} onClick={pdf}>{busy ? 'Making the PDF…' : 'Share the PDF'}</Button></div> : undefined}>
      {err && <div className="mb-3"><Note tone="bad">{err}</Note></div>}
      <div className="rounded-[12px] border border-[var(--border-strong)] bg-white p-4 text-[#1a1a1f]">
        {profile().app.logo || profile().app.name === 'Avatar' ? <img src={profile().app.logo || '/brand/avatar-logo.png'} alt={profile().app.name} translate="no" className="h-10 w-auto" /> : <b translate="no" className="text-[18px]">{profile().company.legalName || profile().app.name}</b>}
        <div className="s-num mt-3 text-[18px] font-bold text-[#c81e24]">{tag.tagNumber ? `Tag No ${tag.tagNumber}` : 'The number comes when this reaches the server'}</div>
        <div className="mt-1 text-[12.5px] text-[#55555e]">Do not stick this tag on the product. Send it along with the challan.</div>
        <dl className="mt-3 divide-y divide-[#e4e4e8] border-t border-[#e4e4e8] text-[14px]">
          {tagRows(info).map(([k, v]) => <div key={k} className="grid grid-cols-[124px_1fr] gap-3 py-2"><dt className="text-[#55555e]">{k}</dt><dd className="min-w-0 break-words font-medium">{v && !isPlaceholder(v) ? v : '-'}</dd></div>)}
        </dl>
      </div>
    </Sheet>
  );
}

function ReplacementTagCard({ c, tag, onDecide, onShow }: { c: Complaint; tag: ReplacementTag; onDecide: () => void; onShow: () => void }) {
  const { admin } = useService();
  return (
    <Section title="Replacement tag">
      <Card className="p-4">
        <div className="flex items-center justify-between gap-2">
          <div className="font-semibold">{tag.tagNumber ? `Tag No ${tag.tagNumber}` : 'Replacement tag'}{tag.quantity > 1 ? ` · ${tag.quantity} pcs` : ''}</div>
          <Pill tone={RTAG_TONE[tag.status] || 'accent'}>{RTAG_WORD[tag.status] || tag.status}</Pill>
        </div>
        <div className="mt-1 text-[13.5px] text-[var(--text-3)]">
          {[tag.reason, tag.requestedBy && `Issued by ${tag.requestedBy}${tag.requestedAt ? ` on ${day(tag.requestedAt)}` : ''}`, tag.decidedBy && tag.status !== 'Pending' && `${tag.status === 'Refused' ? 'Refused' : 'Approved'} by ${tag.decidedBy}${tag.decidedAt ? ` on ${day(tag.decidedAt)}` : ''}`, tag.note && `Admin: ${tag.note}`].filter(Boolean).join(' · ')}
        </div>
        {tag.status === 'Pending' && !admin && <div className="mt-2 text-[13px] text-[var(--text-3)]">Issued before 24 Dec, waiting for an admin. Tags made now are approved at once.</div>}
        {tag.status === 'Pending' && admin && <div className="mt-3"><Button small onClick={onDecide}>Approve or refuse this tag</Button></div>}
        {tag.status === 'Approved' && (tag.tagNumber
          ? <div className="mt-3"><Button small onClick={onShow}>Show the tag</Button></div>
          : <div className="mt-2 text-[13px] text-[var(--text-3)]">Approved. The tag number comes when this reaches the server.</div>)}
        {tag.status === 'Approved' && c.replacementRef && c.replacementRef !== 'waiting' && <div className="mt-2 text-[13px] text-[var(--text-3)]">Replacement case {c.replacementRef}{c.replacementStatus ? ` · ${c.replacementStatus}` : ''}</div>}
      </Card>
    </Section>
  );
}

function IssueTagSheet({ c, onClose, onMade }: { c: Complaint; onClose: () => void; onMade: () => void }) {
  const { act, data } = useService();
  const r = useRun();
  const [qty, setQty] = useState('1');
  const [note, setNote] = useState('');
  const [bill, setBill] = useState(c.billNumber || '');
  const [card, setCard] = useState(c.warrantyCardNumber || '');
  const [no, setNo] = useState(String(data.nextTagNumber || 1));
  const save = () => {
    if (!bill.trim() && !card.trim()) { r.setError('Write the bill number or the warranty card number.'); return; }
    const quantity = Number(qty); const number = no.trim() ? Number(no) : undefined;
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > 999) { r.setError('Write how many pieces: a whole number from 1 to 999.'); return; }
    if (number !== undefined && (!Number.isInteger(number) || number < 1)) { r.setError('The tag number must be a whole number, 1 or more.'); return; }
    r.run(() => act(A.tagReplacement(c, { note: note.trim(), quantity, billNumber: bill.trim(), warrantyCardNumber: card.trim(), tagNumber: number })), 'Tag made.', onMade);
  };
  return (
    <Sheet open onClose={onClose} title="Issue replacement tag" footer={<div className="pb-1"><Button busy={r.busy} onClick={save}>Make the tag</Button></div>}>
      {r.error && <div className="mb-3"><Note tone="bad">{r.error}</Note></div>}
      <Note tone="info">The tag is made at once with the next number, and the PDF with all the details is ready to share.</Note>
      <div className="mt-3" />
      <Field label="Bill number"><Input value={bill} onChange={(e) => setBill(e.target.value)} /></Field>
      <Field label="Warranty card number" hint="Write at least one of the two."><Input value={card} onChange={(e) => setCard(e.target.value)} /></Field>
      <Field label="Quantity"><Input inputMode="numeric" value={qty} onChange={(e) => setQty(e.target.value)} /></Field>
      <Field label="Why replace it? (optional)"><TextArea rows={2} value={note} onChange={(e) => setNote(e.target.value)} /></Field>
      {<Field label="Tag number" hint={`Next free number this year (${data.tagFy || ''}). Change it only to match the paper tags.`}><Input inputMode="numeric" value={no} onChange={(e) => setNo(e.target.value)} /></Field>}
    </Sheet>
  );
}

function DecideTagSheet({ c, tag, onClose }: { c: Complaint; tag: ReplacementTag; onClose: () => void }) {
  const { act, data } = useService();
  const r = useRun();
  const [no, setNo] = useState(String(data.nextTagNumber || 1));
  const [note, setNote] = useState('');
  const fy = data.tagFy || '';
  const approve = () => { const n = Number(no); if (!Number.isInteger(n) || n < 1) { r.setError('Write the tag number: a whole number, 1 or more.'); return; } r.run(() => act(A.decideReplacementTag(c, 'APPROVED', n, note.trim())), 'Tag approved. The PDF is ready.', onClose); };
  const refuse = () => { if (!note.trim()) { r.setError('Write why it is refused.'); return; } r.run(() => act(A.decideReplacementTag(c, 'REFUSED', null, note.trim())), 'Tag refused.', onClose); };
  return (
    <Sheet open onClose={onClose} title="Replacement tag" footer={<div className="grid grid-cols-2 gap-2 pb-1"><Button tone="quiet" disabled={r.busy} onClick={refuse}>Refuse</Button><Button busy={r.busy} onClick={approve}>Approve</Button></div>}>
      {r.error && <div className="mb-3"><Note tone="bad">{r.error}</Note></div>}
      <Card className="mb-3 p-3 text-[13.5px]">
        <div><b>{c.customerName}</b> · {c.complaintNumber}</div>
        <div className="text-[var(--text-3)]">{[c.productName || c.productModel, tag.quantity > 1 ? `${tag.quantity} pcs` : '', c.billNumber && `Bill ${c.billNumber}`, c.warrantyCardNumber && `Card ${c.warrantyCardNumber}`].filter(Boolean).join(' · ')}</div>
        {tag.reason && <div className="mt-1">{tag.reason}</div>}
        {tag.requestedBy && <div className="mt-1 text-[var(--text-3)]">Issued by {tag.requestedBy}</div>}
      </Card>
      <Field label="Tag number" hint={`Shows as ${String(Math.round(Number(no)) || 0).padStart(4, '0')}/${fy}. The next free number is filled in.`}><Input inputMode="numeric" value={no} onChange={(e) => setNo(e.target.value)} /></Field>
      <Field label="Note (needed to refuse)"><TextArea rows={2} value={note} onChange={(e) => setNote(e.target.value)} /></Field>
    </Sheet>
  );
}

export const REQUEST_WORD: Record<string, string> = { REQUESTED: 'Asked', APPROVED: 'Approved', DISPATCHED: 'On the way', FULFILLED: 'Received', REJECTED: 'Refused', CANCELLED: 'Deleted' };
export const TAG_WORD: Record<string, string> = { SUBMITTED: 'Waiting for office', APPROVED: 'Approved', REJECTED: 'Refused', CORRECTION_REQUIRED: 'Needs correction', DRAFT: 'Draft' };
const TAG_TONE: Record<string, 'ok' | 'mute' | 'warn' | 'accent'> = { APPROVED: 'ok', REJECTED: 'mute', CORRECTION_REQUIRED: 'warn', SUBMITTED: 'accent' };


function TextSheet({ open, title, label, hint, button, danger, required = true, onClose, onSave, done, after, extra }: {
  open: boolean; title: string; label: string; hint?: string; button: string; danger?: boolean; required?: boolean; extra?: React.ReactNode;
  onClose: () => void; onSave: (text: string) => Promise<{ ok: boolean; queued?: boolean; error?: string }>; done: string; after?: () => void;
}) {
  const [text, setText] = useState('');
  const r = useRun();
  const save = () => {
    if (required && !text.trim()) { r.setError('Please write a few words.'); return; }
    r.run(() => onSave(text.trim()), done, () => { setText(''); onClose(); after?.(); });
  };
  return (
    <Sheet open={open} onClose={onClose} title={title} footer={<div className="pb-1"><Button tone={danger ? 'danger' : 'primary'} disabled={r.busy} onClick={save}>{r.busy ? 'Saving…' : button}</Button></div>}>
      {extra && <div className="mb-4">{extra}</div>}
      <Field label={label} hint={hint}><TextArea value={text} maxLength={500} onChange={(e) => setText(e.target.value)} autoFocus /></Field>
      {r.error && <Note tone="bad">{r.error}</Note>}
    </Sheet>
  );
}

function SendToCentreSheet({ open, c, onClose }: { open: boolean; c: Complaint; onClose: () => void }) {
  const { data, act } = useService();
  const [centre, setCentre] = useState<number | null>(c.assignedServiceCentreId);
  const [fee, setFee] = useState(String(c.serviceFee ?? profile().service.feeTown));
  const r = useRun();
  const open_ = data.complaints.filter((x) => isOpen(x) && x.status !== 'Registered');
  const options = data.serviceCentres.filter((x) => x.active).map((x) => ({
    value: x.id, label: x.centreName,
    sub: [x.city, `${open_.filter((j) => j.assignedServiceCentreId === x.id).length} open jobs`].filter(Boolean).join(' · '),
  }));
  options.sort((a, b) => Number(data.serviceCentres.find((x) => x.id === b.value)?.city.toLowerCase() === c.city.toLowerCase()) - Number(data.serviceCentres.find((x) => x.id === a.value)?.city.toLowerCase() === c.city.toLowerCase()));
  const save = () => {
    if (!centre) { r.setError('Choose a centre.'); return; }
    const f = fee.trim() === '' ? null : Number(fee);
    if (f != null && (!Number.isFinite(f) || f < 0)) { r.setError('The fee should be a number.'); return; }
    r.run(() => act(A.sendToCentre(c, centre, f)), 'Sent to the centre.', onClose);
  };
  return (
    <Sheet open={open} onClose={onClose} title={c.assignedServiceCentreId ? 'Move to another centre' : 'Send to a centre'} footer={<div className="pb-1"><Button disabled={r.busy} onClick={save}>{r.busy ? 'Sending…' : 'Send'}</Button></div>}>
      <Field label="Centre" hint={c.city ? `Centres in ${c.city} are at the top.` : undefined}><Pick<number> label="Choose a centre" value={centre} onChange={setCentre} options={options} /></Field>
      <Field label="Job fee (₹)" hint="Paid to the centre once, when the job is closed."><Input inputMode="decimal" value={fee} onChange={(e) => setFee(e.target.value)} /></Field>
      {r.error && <Note tone="bad">{r.error}</Note>}
    </Sheet>
  );
}

/** The same limit as the server's MAX_SPARES_PER_JOB. */
const MAX_SPARE = 20;
type FinishLine = { spareId: number; quantity: number; bucket: 'fresh' | 'used' };
function FinishSpares({ c, lines, onChange, noLimit = false }: { c: Complaint; lines: FinishLine[]; onChange: (l: FinishLine[]) => void; noLimit?: boolean }) {
  const { data } = useService();
  const centre = c.assignedServiceCentreId;
  const forProduct = data.spares.filter((s) => s.active && c.productId && s.compatibleProductId === c.productId);
  const extraIds = [...new Set(lines.map((l) => l.spareId))].filter((id) => !forProduct.some((s) => s.id === id));
  const shown = [...forProduct, ...data.spares.filter((s) => extraIds.includes(s.id))];
  const qty = (id: number, bucket: 'fresh' | 'used') => lines.find((l) => l.spareId === id && l.bucket === bucket)?.quantity || 0;
  const set = (id: number, bucket: 'fresh' | 'used', n: number) => onChange([...lines.filter((l) => !(l.spareId === id && l.bucket === bucket)), ...(n > 0 ? [{ spareId: id, bucket, quantity: n }] : [])]);
  const others = data.spares.filter((s) => s.active && !shown.some((x) => x.id === s.id))
    .map((s) => ({ value: s.id, label: s.spareName, sub: `${A.freshAt(data, s.id, centre)} fresh · ${A.usedAt(data, s.id, centre)} used` }));
  const product = data.products.find((p) => p.id === c.productId);
  return (
    <div>
      <div className="mb-1.5 text-[13.5px] font-semibold text-[var(--text-2)]">Spares used{product ? <span className="font-normal text-[var(--text-3)]"> · {product.productName}</span> : null}</div>
      {shown.length ? (
        <List>
          {shown.map((s) => {
            const fresh = A.freshAt(data, s.id, centre), used = A.usedAt(data, s.id, centre);
            return (
              <div key={s.id} className="px-3.5 py-2.5">
                <div className="break-words text-[14.5px] font-semibold">{s.spareName}</div>
                <div className="mt-2 grid grid-cols-2 gap-3">
                  <div><div className={`mb-1 text-[12px] ${fresh < 0 || (!noLimit && qty(s.id, 'fresh') > fresh) ? 'font-semibold text-[var(--bad)]' : 'text-[var(--text-3)]'}`}>Fresh · {fresh} in stock{!noLimit && qty(s.id, 'fresh') > fresh ? ` → ${fresh - qty(s.id, 'fresh')}` : ''}</div><Stepper max={MAX_SPARE} value={qty(s.id, 'fresh')} onChange={(n) => set(s.id, 'fresh', n)} /></div>
                  <div><div className={`mb-1 text-[12px] ${used < 0 || (!noLimit && qty(s.id, 'used') > used) ? 'font-semibold text-[var(--bad)]' : 'text-[var(--text-3)]'}`}>Used · {used} in stock{!noLimit && qty(s.id, 'used') > used ? ` → ${used - qty(s.id, 'used')}` : ''}</div><Stepper max={MAX_SPARE} value={qty(s.id, 'used')} onChange={(n) => set(s.id, 'used', n)} /></div>
                </div>
              </div>
            );
          })}
        </List>
      ) : <p className="text-[13px] text-[var(--text-3)]">{product ? 'No spares are listed under this product yet.' : 'This complaint has no product chosen.'}</p>}
      { }
      {!noLimit && lines.some((l) => l.quantity > (l.bucket === 'used' ? A.usedAt(data, l.spareId, centre) : A.freshAt(data, l.spareId, centre))) && <div className="mt-2"><Note tone="warn">More than your stock shows. Check the numbers. If they are right, your stock goes below zero (shown red) until the office puts it right.</Note></div>}
      <div className="mt-2"><Pick<number> label="Another spare" value={null} placeholder="+ Another spare" onChange={(v) => set(v, 'fresh', 1)} options={others} empty="No other spares." /></div>
    </div>
  );
}

function FinishSheet({ open, c, onClose }: { open: boolean; c: Complaint; onClose: () => void }) {
  const { act } = useService();
  const [code, setCode] = useState('');
  const [remarks, setRemarks] = useState('');
  const [lines, setLines] = useState<FinishLine[]>([]);
  const [noSpare, setNoSpare] = useState(false);
  const { data } = useService();
  const [really, setReally] = useState(false);
  const [asked, setAsked] = useState(false);
  const r = useRun();
  React.useEffect(() => { r.setError(''); }, [open, code, lines, noSpare, really]); // eslint-disable-line react-hooks/exhaustive-deps
  const short = asked || lines.some((l) => l.quantity > (l.bucket === 'used' ? A.usedAt(data, l.spareId, c.assignedServiceCentreId) : A.freshAt(data, l.spareId, c.assignedServiceCentreId)));
  const save = () => {
    if (!/^\d{4,8}$/.test(code.trim())) { r.setError('Type the Happy Code the customer gives you (4 digits).'); return; }
    if (!lines.length && !noSpare) { r.setError('Choose the spare you used, fresh or used, or tick “No spare was used”.'); return; }
    if (short && !really) { r.setError('Your stock shows fewer spares than you wrote. Check the numbers, or tick “I really used these”.'); return; }
    r.run(() => act(A.finishJob(c, code, remarks.trim() || 'Completed', lines, short && really)), 'Job finished and closed.', onClose, (x) => { if (x.needsStockConfirm) setAsked(true); });
  };
  return (
    <Sheet open={open} onClose={onClose} title="Finish the job" footer={<div className="pb-1"><Button tone="ok" disabled={r.busy} onClick={save}>{r.busy ? 'Checking…' : 'Finish and close'}</Button></div>}>
      <Field label="Happy Code from the customer" hint="Ask the customer for it only when the product works."><Input inputMode="numeric" maxLength={8} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} className="s-num text-center text-[22px] tracking-[0.3em]" /></Field>
      <FinishSpares c={c} lines={lines} onChange={(l) => { setLines(l); setReally(false); setAsked(false); if (l.length) setNoSpare(false); }} />
      {short && <label className="mt-3 flex min-h-[44px] items-center gap-3 rounded-[12px] bg-[var(--warn-bg)] px-3 text-[14.5px] text-[var(--warn)]"><input type="checkbox" checked={really} onChange={(e) => setReally(e.target.checked)} className="h-5 w-5 accent-[var(--accent)]" /><span>I really used these. The office will check my stock.</span></label>}
      <label className="mt-3 flex min-h-[44px] items-center gap-3 text-[14.5px]"><input type="checkbox" checked={noSpare && !lines.length} disabled={lines.length > 0} onChange={(e) => setNoSpare(e.target.checked)} className="h-5 w-5 accent-[var(--accent)]" /><span>No spare was used <span className="block text-[12px] text-[var(--text-3)]">Only cleaning, setting or wiring.</span></span></label>
      <div className="mt-3"><Field label="Note (optional)"><TextArea rows={2} maxLength={500} value={remarks} onChange={(e) => setRemarks(e.target.value)} placeholder="e.g. Changed the capacitor" /></Field></div>
      {r.error && <div className="mt-3"><Note tone="bad">{r.error}</Note></div>}
    </Sheet>
  );
}

function HappyCodeSheet({ open, c, onClose }: { open: boolean; c: Complaint; onClose: () => void }) {
  const { act } = useService();
  const [code, setCode] = useState('');
  const r = useRun();
  const make = () => {
    const next = A.happyCode();
    r.run(() => act(A.newHappyCode(c, next)), 'New Happy Code saved.', () => setCode(next));
  };
  const close = () => { setCode(''); onClose(); };
  return (
    <Sheet open={open} onClose={close} title="New Happy Code">
      {!code ? (
        <>
          <p className="mb-4 text-[14.5px] text-[var(--text-2)]">The customer gives this code to the technician only when the product is fixed. Making a new one stops the old one working.</p>
          {r.error && <div className="mb-3"><Note tone="bad">{r.error}</Note></div>}
          <Button disabled={r.busy} onClick={make}>{r.busy ? 'Saving…' : 'Make a new code'}</Button>
        </>
      ) : (
        <HappyCodeShare c={c} code={code} fresh />
      )}
    </Sheet>
  );
}

const happyText = (c: Complaint, code: string) => `Namaste ${isPlaceholder(c.customerName) ? '' : c.customerName}, ${brandText('your Avatar complaint')} ${c.complaintNumber} is registered. When the technician has fixed your product, give them this Happy Code: ${code}. Do not share it before.`.replace('Namaste ,', 'Namaste,');

function smsLine(c: Complaint): { tone: 'ok' | 'warn' | 'bad' | 'info'; text: string } {
  const s = c.sms;
  if (!s) return { tone: 'info', text: 'SMS: not known yet. It shows here when the complaint reaches the server.' };
  if (s.state === 'sent') {
    if (s.oldCode) return { tone: 'warn', text: `SMS sent ${dayTime(s.at)}, but with the old code. Give the customer the new one.` };
    if (s.otherNumber) return { tone: 'warn', text: `SMS sent ${dayTime(s.at)}, but to the number written before it was changed.` };
    return { tone: 'ok', text: `SMS sent to the customer, ${dayTime(s.at)}` };
  }
  if (s.state === 'waiting') return { tone: 'info', text: 'SMS is waiting for the SMS phone to send it.' };
  if (s.state === 'failed') return { tone: 'bad', text: `SMS not sent${s.why ? `: ${s.why}` : ''}. Send the code on WhatsApp.` };
  if (s.state === 'unknown') return { tone: 'warn', text: 'SMS was handed over, but we do not know if it was sent.' };
  return { tone: 'warn', text: `SMS not sent${s.why ? `: ${s.why}` : ''}.` };
}

function useSmsWatch(c: Complaint, on: boolean) {
  const { reload } = useService();
  const waiting = on && (!c.sms || c.sms.state === 'waiting');
  React.useEffect(() => {
    if (!waiting) return undefined;
    let n = 0;
    const t = window.setInterval(() => { if (++n > 12) window.clearInterval(t); else if (document.visibilityState === 'visible') reload(); }, 8000);
    return () => window.clearInterval(t);
  }, [waiting, c.id]); // eslint-disable-line react-hooks/exhaustive-deps
}

function OpenWhatsApp({ c, code }: { c: Complaint; code: string }) {
  if (!c.customerMobile || isPlaceholder(c.customerMobile)) return null;
  return <a href={whatsappLink(c.customerMobile, happyText(c, code))} target="_blank" rel="noreferrer" className="s-press inline-flex min-h-[50px] w-full items-center justify-center gap-2 rounded-[var(--r-md)] bg-[var(--ok)] font-semibold text-white"><IconChat width={18} height={18} /> Open WhatsApp</a>;
}

function HappyCodeCard({ c, onNew }: { c: Complaint; onNew: () => void }) {
  useSmsWatch(c, !!c.sms);
  const line = smsLine(c);
  return (
    <Section title="Happy Code">
      <Card className="p-4">
        {c.happyCode
          ? <div className="s-num text-center text-[38px] font-bold leading-tight tracking-[0.25em] text-[var(--accent-text)]">{c.happyCode}</div>
          : <div className="flex items-center justify-between gap-3 text-[13.5px] text-[var(--text-3)]"><span>This code was made before the office could see codes.</span><LinkText onClick={onNew}>Make a new one</LinkText></div>}
        <div className="mt-3"><Note tone={line.tone}>{line.text}</Note></div>
        {c.happyCode && <div className="mt-3"><OpenWhatsApp c={c} code={c.happyCode} /><p className="mt-2 text-center text-[12.5px] text-[var(--text-3)]">Opens the customer’s chat with the message ready. You press send.</p></div>}
      </Card>
    </Section>
  );
}

function HappyCodeShare({ c: made, code, fresh }: { c: Complaint; code: string; fresh?: boolean }) {
  const { office, data } = useService();
  const c = data.complaints.find((x) => x.id === made.id) || made;
  useSmsWatch(c, office && !fresh);
  const text = happyText(c, code);
  const line = smsLine(c);
  return (
    <div className="text-center">
      <div className="s-eyebrow">Happy Code</div>
      <div className="s-num my-2 text-[44px] font-bold tracking-[0.25em] text-[var(--accent-text)]">{code}</div>
      {office && !fresh && <div className="mb-3 text-left"><Note tone={line.tone}>{line.text}</Note></div>}
      <p className="mb-4 text-[13.5px] text-[var(--text-3)]">{fresh ? 'No SMS goes for a new code. Give it to the customer now.' : office ? 'It also stays on the complaint page.' : 'Send it to the customer now. It is not shown again.'}</p>
      <OpenWhatsApp c={c} code={code} />
      <button type="button" onClick={() => { navigator.clipboard?.writeText(text).then(() => toast('Copied.')).catch(() => undefined); }} className="mt-2 min-h-[44px] w-full font-semibold text-[var(--accent-text)]">Copy the message</button>
    </div>
  );
}

function TagAnswerSheet({ open, complaintId, onClose }: { open: boolean; complaintId: number; onClose: () => void }) {
  const { act } = useService();
  const [answer, setAnswer] = useState<'APPROVED' | 'REJECTED' | 'CORRECTION_REQUIRED'>('APPROVED');
  const [remarks, setRemarks] = useState('');
  const r = useRun();
  return (
    <Sheet open={open} onClose={onClose} title="Answer the claim tag" footer={<div className="pb-1"><Button disabled={r.busy} onClick={() => r.run(() => act(A.answerClaimTag(complaintId, answer, remarks.trim())), 'Answer saved.', onClose)}>Save answer</Button></div>}>
      <div className="mb-3"><Segmented value={answer} onChange={setAnswer} options={[{ key: 'APPROVED', label: 'Approve' }, { key: 'CORRECTION_REQUIRED', label: 'Fix it' }, { key: 'REJECTED', label: 'Refuse' }]} /></div>
      <Field label="Note to the centre"><TextArea value={remarks} onChange={(e) => setRemarks(e.target.value)} /></Field>
      {r.error && <Note tone="bad">{r.error}</Note>}
    </Sheet>
  );
}

function CorrectSheet({ open, c, onClose }: { open: boolean; c: Complaint; onClose: () => void }) {
  const { data, me, act } = useService();
  const current: FinishLine[] = data.complaintSpareUsages.filter((u) => u.complaintId === c.id).map((u) => ({ spareId: u.spareId, quantity: u.quantityUsed, bucket: u.bucket === 'used' ? 'used' : 'fresh' }));
  const [lines, setLines] = useState<FinishLine[]>(current);
  React.useEffect(() => { if (open) setLines(current); }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  const [reason, setReason] = useState('');
  const r = useRun();
  const save = () => {
    if (!reason.trim()) { r.setError('Write why it is being corrected.'); return; }
    r.run(() => act(A.correctSpares(data, me, c, lines, reason.trim())), 'Spares corrected.', onClose);
  };
  return (
    <Sheet open={open} onClose={onClose} title="Change the spares used" footer={<div className="pb-1"><Button disabled={r.busy} onClick={save}>Save</Button></div>}>
      <p className="mb-3 text-[13.5px] text-[var(--text-3)]">The centre’s stock is put right: the old spares go back, these come out. A fresh spare fitted leaves a used one at the centre.</p>
      <FinishSpares c={c} lines={lines} onChange={setLines} noLimit />
      <div className="mt-3"><Field label="Why?"><TextArea value={reason} onChange={(e) => setReason(e.target.value)} /></Field></div>
      {r.error && <Note tone="bad">{r.error}</Note>}
    </Sheet>
  );
}


type WarrantyPick = 'auto' | 'In Warranty' | 'Out of Warranty' | 'Pending Check';
const NEW_STEPS = ['Customer', 'Product', 'Problem & send'] as const;

function AddProductSheet({ open, start, onClose, onMade }: { open: boolean; start: string; onClose: () => void; onMade: (id: number, model: string) => void }) {
  const { data, me, act } = useService();
  const [f, setF] = useState({ productName: '', category: '', model: '', months: '12' });
  const r = useRun();
  React.useEffect(() => { if (open) { setF({ productName: start, category: '', model: '', months: '12' }); r.setError(''); } }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  const save = () => {
    if (r.busy) return;
    const name = f.productName.trim();
    if (!name) { r.setError('Write the product’s name.'); return; }
    const same = data.products.find((p) => p.active && p.productName.trim().toLowerCase() === name.toLowerCase());
    if (same) { onMade(same.id, ''); toast(`${same.productName} is already in the list. Chosen.`); onClose(); return; }
    const { product, changes } = A.addProduct(data, me, { productName: name, category: f.category, model: f.model, months: Number(f.months) || 0 });
    r.run(() => act(changes), 'Product added and chosen.', () => { onMade(product.id, ''); onClose(); });
  };
  return (
    <Sheet open={open} onClose={onClose} title="Add a product" footer={<div className="pb-1"><Button busy={r.busy} onClick={save}>{r.busy ? 'Adding…' : 'Add and choose it'}</Button></div>}>
      <Field label="Name"><Input value={f.productName} onChange={(e) => setF({ ...f, productName: e.target.value })} autoCapitalize="words" placeholder="e.g. Ceiling fan 1200 mm" /></Field>
      <div className="grid grid-cols-2 gap-x-2.5">
        <Field label="Category"><Input value={f.category} onChange={(e) => setF({ ...f, category: e.target.value })} placeholder="Fan" /></Field>
        <Field label="Model"><Input value={f.model} onChange={(e) => setF({ ...f, model: e.target.value })} /></Field>
      </div>
      <Field label="Warranty (months)"><Input inputMode="numeric" value={f.months} onChange={(e) => setF({ ...f, months: e.target.value })} /></Field>
      <p className="mb-2 text-[13px] text-[var(--text-3)]">It joins the product list for everyone. Change it later in More → Products.</p>
      {r.error && <Note tone="bad">{r.error}</Note>}
    </Sheet>
  );
}

export function NewComplaintPage() {
  const { data, me, office, myCentre, act, look } = useService();
  const nav = useNavigate();
  const blank = { customerName: '', customerMobile: '', address: '', city: '', productId: 0, productModel: '', serialNumber: '', purchase: '', dealerName: '', issueDescription: '', priority: 'Normal', centreId: null as number | null, fee: String(profile().service.feeTown), billNumber: '', warrantyCardNumber: '', pincode: '' };
  const draftKey = `avatar.service.draft.${getSession()?.user.id || 'none'}`;
  const [draft] = useState(() => { try { return JSON.parse(localStorage.getItem(draftKey) || 'null') as { f: typeof blank; step: number; warranty?: WarrantyPick } | null; } catch { return null; } });
  const [f, setF] = useState({ ...blank, ...(draft?.f || {}) });
  const [warranty, setWarranty] = useState<WarrantyPick>(draft?.warranty || 'auto');
  const [made, setMade] = useState<{ c: Complaint; code: string } | null>(null);
  const [step, setStep] = useState(Math.min(NEW_STEPS.length - 1, Math.max(0, Number(draft?.step) || 0)));
  const typed = !!(f.customerName || f.customerMobile || f.address || f.issueDescription || f.serialNumber || f.productId || f.productModel);
  // What is typed stays on the phone until it is registered or cleared, so a refresh loses nothing.
  React.useEffect(() => { try { if (typed && !made) localStorage.setItem(draftKey, JSON.stringify({ f, step, warranty })); else localStorage.removeItem(draftKey); } catch { /* no storage */ } }); // eslint-disable-line react-hooks/exhaustive-deps
  const [adding, setAdding] = useState(false);
  const r = useRun();
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setF({ ...f, [k]: e.target.value });
  const product = look.product.get(f.productId);
  const purchaseMs = f.purchase ? new Date(`${f.purchase}T12:00:00`).getTime() : 0;
  const autoWarranty = purchaseMs && product?.warrantyPeriodMonths
    ? (Date.now() < new Date(purchaseMs).setMonth(new Date(purchaseMs).getMonth() + product.warrantyPeriodMonths) ? 'In Warranty' : 'Out of Warranty')
    : 'Pending Check';
  const warrantyStatus = warranty === 'auto' ? autoWarranty : warranty;
  const known = f.customerMobile.replace(/\D/g, '').length >= 10 ? data.complaints.filter((x) => x.customerMobile.replace(/\D/g, '').endsWith(f.customerMobile.replace(/\D/g, '').slice(-10))) : [];
  const before = known.sort((a, b) => b.createdAt - a.createdAt)[0];

  const missing = (n: number) => n === 0 ? (!f.customerName.trim() ? 'Write the customer’s name.' : !phoneOk(f.customerMobile) ? 'Write the customer’s 10-digit phone number.' : '')
    : n === 1 ? (!f.productId && !f.productModel.trim() ? 'Choose the product, or write its model.' : office && !f.billNumber.trim() && !f.warrantyCardNumber.trim() ? 'Write the bill number or the warranty card number.' : '')
    : !f.issueDescription.trim() ? 'Write what is wrong with it.' : '';
  const next = () => { const m = missing(step); if (m) { r.setError(m); return; } r.setError(''); setStep((n) => Math.min(n + 1, NEW_STEPS.length - 1)); };
  const back = () => { r.setError(''); setStep((n) => Math.max(n - 1, 0)); };

  const save = () => {
    if (r.busy) return;
    for (let n = 0; n < NEW_STEPS.length; n++) { const m = missing(n); if (m) { setStep(n); r.setError(m); return; } }
    const code = office ? A.happyCode() : ''; // a centre never makes or sees the code: the server sends it to the customer
    const fee = f.fee.trim() === '' ? null : Number(f.fee);
    const { complaint, changes } = A.registerComplaint({
      customerName: f.customerName, customerMobile: f.customerMobile, address: f.address, city: f.city, productId: f.productId,
      productModel: f.productModel || product?.model || product?.productName || '', serialNumber: f.serialNumber, purchaseDate: purchaseMs, dealerName: f.dealerName, billNumber: f.billNumber, warrantyCardNumber: f.warrantyCardNumber, pincode: f.pincode,
      issueDescription: f.issueDescription, warrantyStatus, priority: f.priority, centreId: office ? f.centreId : myCentre, serviceFee: Number.isFinite(fee as number) ? fee : profile().service.feeTown, happyCode: code,
    }, me);
    r.run(() => act(changes), 'Complaint registered.', () => setMade({ c: complaint, code }));
  };

  if (made) {
    return (
      <Page title="Registered" back>
        <Card className="p-5">
          <div className="text-center">
            <div className="s-eyebrow">Complaint number</div>
            <div className="s-num mt-1 text-[22px] font-bold">{made.c.complaintNumber}</div>
          </div>
          <div className="my-5 border-t border-dashed border-[var(--border-strong)]" />
          {office ? <HappyCodeShare c={made.c} code={made.code} />
            : <p className="text-center text-[14px] text-[var(--text-2)]">The office sends the Happy Code to the customer. Ask the customer for it when the product works. The office agrees your fee for this job.</p>}
        </Card>
        <div className="mt-4 grid grid-cols-2 gap-2.5">
          <Button tone="quiet" onClick={() => { setMade(null); setWarranty('auto'); setStep(0); setF({ ...f, customerName: '', customerMobile: '', address: '', serialNumber: '', issueDescription: '', purchase: '', dealerName: '', billNumber: '', warrantyCardNumber: '', pincode: '' }); }}>Register another</Button>
          <Button onClick={() => nav('/s', { replace: true })}>Done</Button>
        </div>
      </Page>
    );
  }

  const productLabel = product?.productName || f.productModel;
  return (
    <Page title="New complaint" back onBack={step > 0 ? back : undefined}>
      { }
      <div className="mb-4">
        <div className="flex items-baseline justify-between gap-2">
          <span className="text-[15.5px] font-semibold">{NEW_STEPS[step]}</span>
          <span className="text-[13px] text-[var(--text-3)]">Step {step + 1} of {NEW_STEPS.length}</span>
        </div>
        <div className="mt-2 grid grid-cols-3 gap-1" aria-hidden>
          {NEW_STEPS.map((k, i) => <span key={k} className={`h-1 rounded-full ${i <= step ? 'bg-[var(--accent)]' : 'bg-[var(--surface-3)]'}`} />)}
        </div>
      </div>

      {step === 0 && <>
        <Field label="Customer’s phone"><Input inputMode="tel" value={f.customerMobile} onChange={set('customerMobile')} placeholder="10 digits" maxLength={16} /></Field>
        {draft && typed && <p className="-mt-2 mb-3 text-[13px] text-[var(--text-3)]">Your unfinished complaint is kept here. <LinkText onClick={() => { setF(blank); setWarranty('auto'); setStep(0); r.setError(''); }}>Clear it</LinkText></p>}
        {before && !f.customerName && (
          <div className="-mt-2 mb-4">
            <button type="button" onClick={() => setF({ ...f, customerName: before.customerName, address: before.address, city: before.city })} className="s-card s-press min-h-11 w-full px-4 py-2 text-left text-[13px]">
              Registered before as <b>{before.customerName}</b>{before.city ? `, ${before.city}` : ''}. <span className="font-semibold text-[var(--accent-text)]">Use these details</span>
            </button>
          </div>
        )}
        <Field label="Customer’s name"><Input value={f.customerName} maxLength={120} onChange={set('customerName')} autoCapitalize="words" /></Field>
        <Field label="Address"><Input value={f.address} maxLength={300} onChange={set('address')} /></Field>
        <Field label="Town / city"><Input value={f.city} onChange={set('city')} autoCapitalize="words" /></Field>
        <Field label="Pincode"><Input inputMode="numeric" value={f.pincode} onChange={set('pincode')} /></Field>
      </>}

      {step === 1 && <>
        <Field label="Product">
          <Pick<number> label="Choose the product" value={f.productId || null} onChange={(v) => setF({ ...f, productId: v })} empty={office ? 'No products yet. Tap “Add a new product” below.' : 'No products yet. Ask the office to add it, or write the model below.'}
            options={data.products.filter((p) => p.active).map((p) => ({ value: p.id, label: p.productName, sub: [p.category, p.model].filter(Boolean).join(' · ') }))} />
          {office && (
            <button type="button" onClick={() => setAdding(true)} className="mt-1.5 inline-flex min-h-11 items-center gap-1.5 rounded-full px-1 text-[14px] font-semibold text-[var(--accent-text)]">
              <IconPlus width={17} height={17} />Not in the list? Add a new product
            </button>
          )}
        </Field>
        <AddProductSheet open={adding} start="" onClose={() => setAdding(false)} onMade={(id) => { setF((x) => ({ ...x, productId: id })); r.setError(''); }} />
        <Field label="Model (if different)"><Input value={f.productModel} onChange={set('productModel')} placeholder={product?.model || ''} /></Field>
        <Field label="Serial number"><Input value={f.serialNumber} onChange={set('serialNumber')} /></Field>
        <Field label="Bought on" hint={product?.warrantyPeriodMonths ? `${product.warrantyPeriodMonths} months warranty` : undefined}><Input type="date" value={f.purchase} max={todayIndia()} onChange={set('purchase')} /></Field>
        <Field label="Warranty">
          <Segmented value={warranty} onChange={setWarranty} options={[{ key: 'auto', label: warranty === 'auto' ? (autoWarranty === 'Pending Check' ? 'Not sure' : autoWarranty === 'In Warranty' ? 'In (auto)' : 'Out (auto)') : 'Auto' }, { key: 'In Warranty', label: 'In' }, { key: 'Out of Warranty', label: 'Out' }]} />
        </Field>
        <Field label="Bill number"><Input value={f.billNumber} onChange={set('billNumber')} placeholder="Dealer's bill no." /></Field>
        <Field label="Warranty card number" hint={office ? 'Write at least one: bill number or warranty card number.' : undefined}><Input value={f.warrantyCardNumber} onChange={set('warrantyCardNumber')} /></Field>
        <Field label="Bought from (shop)"><Input value={f.dealerName} onChange={set('dealerName')} /></Field>
      </>}

      {step === 2 && <>
        { }
        <Card className="mb-4 divide-y divide-[var(--border)]">
          {([
            ['Customer', [f.customerName, f.customerMobile, f.city].filter(Boolean).join(' · '), 0],
            ['Product', [productLabel, f.serialNumber && `S/N ${f.serialNumber}`, f.billNumber && `Bill ${f.billNumber}`, f.warrantyCardNumber && `Card ${f.warrantyCardNumber}`, warrantyStatus === 'Pending Check' ? 'warranty not sure' : warrantyStatus].filter(Boolean).join(' · '), 1],
          ] as [string, string, number][]).map(([k, v, to]) => (
            <div key={k} className="flex items-start gap-2 py-2 pl-4 pr-1">
              <div className="min-w-0 flex-1"><div className="text-[13px] text-[var(--text-3)]">{k}</div><div className="break-words text-[13px] font-semibold">{v}</div></div>
              <button type="button" onClick={() => { r.setError(''); setStep(to); }} className="min-h-11 shrink-0 rounded-full px-3 text-[13px] font-semibold text-[var(--accent-text)] active:bg-[var(--surface-3)]">Change</button>
            </div>
          ))}
        </Card>
        <Field label="What is wrong?"><TextArea maxLength={1000} value={f.issueDescription} onChange={set('issueDescription')} placeholder="e.g. Fan not starting, makes humming sound" /></Field>
        <Field label="How soon?"><Segmented value={f.priority} onChange={(v) => setF({ ...f, priority: v })} options={[{ key: 'Normal', label: 'Normal' }, { key: 'Urgent', label: 'Urgent' }]} /></Field>
        {office && (
          <>
            <Field label="Send to a centre (you can do it later)">
              <Pick<number> label="Choose a centre" value={f.centreId} placeholder="Not now" onChange={(v) => setF({ ...f, centreId: v || null })}
                options={[{ value: 0, label: 'Not now' }, ...data.serviceCentres.filter((x) => x.active).map((x) => ({ value: x.id, label: x.centreName, sub: x.city }))]} />
            </Field>
            {f.centreId ? <Field label="Job fee (₹)"><Input inputMode="decimal" value={f.fee} onChange={set('fee')} /></Field> : null}
          </>
        )}
      </>}

      {r.error && <div className="mb-3"><Note tone="bad">{r.error}</Note></div>}
      { }
      <div className="sticky bottom-[calc(env(safe-area-inset-bottom)+68px)] -mx-4 mt-2 flex gap-2 border-t border-[var(--border-soft)] bg-[var(--bg)] px-4 py-2">
        {step > 0 && <div className="w-1/3"><Button tone="quiet" onClick={back} disabled={r.busy}>Back</Button></div>}
        <div className="flex-1">
          {step < NEW_STEPS.length - 1
            ? <Button onClick={next}>Next</Button>
            : <Button busy={r.busy} onClick={save}>{r.busy ? 'Registering…' : 'Register complaint'}</Button>}
        </div>
      </div>
    </Page>
  );
}
