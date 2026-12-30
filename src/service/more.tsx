import { csvCell } from '../utils/csvCell';
import React, { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useService } from './store';
import type { Product, Spare } from './api';
import { newId } from './api';
import * as A from './actions';
import { IconPlus, IconPhone, IconChat } from './icons';
import { fuzzyMatch } from './fuzzy';
import { productNameOf, Page, Pill, Button, Card, Section, Row, List, Empty, Search, Field, Input, TextArea, Pick, Segmented, Chips, Note, Sheet, useRun, rupees, day, ago, plural, isPlaceholder, telLink, whatsappLink, centreBalance, entryWord, statusWord, todayIndia } from './kit';
import { TAG_WORD } from './complaints';
import { StockHistory } from './stock';
import { profile } from '../../server/lib/companyProfileCore.mjs';
import { countComplaintStages, complaintStage, type StageCounts } from '../utils/complaintStage';

const ROLE_WORD: Record<string, string> = { ADMIN: 'Admin', REGISTRAR: 'Registrar', SERVICE_CENTRE: 'Service centre' };

export function MoreTab({ onSignOut, jobCounts }: { onSignOut: () => void; jobCounts: StageCounts }) {
  const { me, office, look, myCentre, data, savedAt, reload, loading, waiting, refused, photosWaiting, photosRefused, retry } = useService();
  const [leaving, setLeaving] = useState(false);
  const [busy, setBusy] = useState(false);
  const unsent = [waiting.length && plural(waiting.length, 'change'), refused.length && `${plural(refused.length, 'change')} not accepted`, photosWaiting && plural(photosWaiting, 'photo'), photosRefused.length && `${plural(photosRefused.length, 'photo')} not accepted (see the bar on top)`].filter(Boolean).join(', ');
  const nav = useNavigate();
  const tagsWaiting = data.tagRequests.filter((t) => t.status === 'SUBMITTED').length;
  const items: { title: string; sub: string; to: string; badge?: number; show: boolean }[] = [
    { title: 'Stock and spares', sub: 'Office stock, sending spares, requests and returns', to: '/s/stock', show: office },
    { title: 'Products', sub: 'What you service, with warranty months', to: '/s/more/products', show: office },
    { title: 'Spares', sub: 'Spare parts, prices and minimum stock', to: '/s/more/spares', show: office },
    { title: 'Warranty claim tags', sub: office ? 'Approve or refuse what centres ask for' : 'Tags you asked the office for', to: '/s/more/tags', badge: office ? tagsWaiting : undefined, show: true },
    { title: 'Warranty follow-up', sub: 'Customers whose warranty ends soon', to: '/s/more/warranty', show: true },
    { title: 'Reports and Excel', sub: 'Download complaints, accounts and stock', to: '/s/more/reports', show: true },
    { title: 'Stock history', sub: 'Every stock change, newest first', to: '/s/more/history', show: true },
  ];
  return (
    <Page title="More">
      <Card className="p-4">
        <div className="flex items-center gap-3">
          <div className="s-h grid h-12 w-12 place-items-center rounded-full bg-[var(--accent-soft)] text-[18px] text-[var(--accent-text)]">{(me.name || '?').slice(0, 1).toUpperCase()}</div>
          <div className="min-w-0 flex-1">
            <div className="break-words text-[16px] font-semibold">{me.name}</div>
            <div className="break-words text-[13px] text-[var(--text-3)]">{ROLE_WORD[me.role] || me.role}{myCentre ? ` · ${look.centre.get(myCentre)?.centreName || ''}` : ''} · {me.email}</div>
          </div>
        </div>
      </Card>
      <div className="mt-4">
        <List>
          {items.filter((i) => i.show).map((i) => <Row key={i.to} title={i.title} sub={i.sub} onClick={() => nav(i.to)} right={i.badge ? <Pill tone="bad">{i.badge}</Pill> : undefined} />)}
        </List>
      </div>
      <Section title="This app">
        <List>
          <Row title={loading ? 'Refreshing…' : 'Refresh now'} sub={`Last brought from the server ${ago(savedAt)}`} onClick={() => reload()} />
          <Row title="Sign out" sub={unsent ? `Not sent yet: ${unsent}` : 'Your work is all on the server'} onClick={() => setLeaving(true)} />
        </List>
      </Section>
      <Sheet open={leaving} onClose={() => setLeaving(false)} title="Sign out">
        {unsent
          ? <>
            <Note tone="warn">Not sent to the office yet: {unsent}. If you sign out now this work waits on this phone, and goes only when you sign in here again.</Note>
            <div className="mt-4"><Button busy={busy} onClick={() => { setBusy(true); void retry().finally(() => setBusy(false)); }}>{busy ? 'Sending…' : 'Send it now'}</Button></div>
            <div className="mt-2"><Button tone="danger" disabled={busy} onClick={onSignOut}>Sign out without sending</Button></div>
          </>
          : <>
            <p className="mb-4 text-[14.5px] text-[var(--text-2)]">Your work is all on the server.</p>
            <Button onClick={onSignOut}>Sign out</Button>
          </>}
      </Sheet>
      <p className="mt-6 text-center text-[12.5px] text-[var(--text-4)]">Avatar Service · live on the Avatar server · {office
        ? `${jobCounts.notSent} not sent · ${jobCounts.atCentre} at centres · ${jobCounts.toClose} to close`
        : `${plural(jobCounts.atCentre, 'job')} to do · ${jobCounts.toClose} done, waiting for the office to close`}</p>
    </Page>
  );
}


export function ProductsPage() {
  const { data, office } = useService();
  const [q, setQ] = useState('');
  const [edit, setEdit] = useState<Product | null | 'new'>(null);
  const rows = data.products.filter((p) => p.active).filter((p) => fuzzyMatch(q, p.productName, p.category, p.model)).sort((a, b) => a.productName.localeCompare(b.productName));
  return (
    <Page title="Products" back action={office ? <button type="button" onClick={() => setEdit('new')} aria-label="Add a product" className="mr-1 grid h-11 w-11 place-items-center rounded-full bg-[var(--accent)] text-[var(--on-accent)]"><IconPlus width={20} height={20} /></button> : undefined}>
      <Search value={q} onChange={setQ} placeholder="Find a product" />
      <div className="mb-2 mt-3 text-[13px] text-[var(--text-3)]">{plural(rows.length, 'product')}</div>
      {rows.length ? <List>{rows.slice(0, 400).map((p) => <Row key={p.id} title={p.productName} sub={[p.category, p.model].filter(Boolean).join(' · ')} right={p.warrantyPeriodMonths ? `${p.warrantyPeriodMonths} mo` : undefined} rightSub={p.warrantyPeriodMonths ? 'warranty' : undefined} onClick={office ? () => setEdit(p) : undefined} />)}</List> : <Empty title="No products" />}
      <ProductForm open={edit !== null} product={edit === 'new' ? undefined : edit || undefined} onClose={() => setEdit(null)} />
    </Page>
  );
}

function ProductForm({ open, product, onClose }: { open: boolean; product?: Product; onClose: () => void }) {
  const { data, me, act } = useService();
  const blank = { productName: '', category: '', model: '', months: '12', exclusions: '' };
  const [f, setF] = useState(blank);
  const r = useRun();
  React.useEffect(() => { if (open) setF(product ? { productName: product.productName, category: product.category, model: product.model, months: String(product.warrantyPeriodMonths), exclusions: product.warrantyExclusions } : blank); }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  const save = () => {
    if (!f.productName.trim()) { r.setError('Write the product’s name.'); return; }
    const row: Product = { id: product?.id || newId(), productName: f.productName.trim(), category: f.category.trim(), model: f.model.trim(), warrantyPeriodMonths: Math.max(0, Math.round(Number(f.months) || 0)), warrantyExclusions: f.exclusions.trim(), active: true, serviceable: true };
    r.run(() => act(A.saveProduct(data, me, row)), 'Product saved.', onClose);
  };
  return (
    <Sheet open={open} onClose={onClose} title={product ? 'Edit product' : 'Add a product'} footer={<div className="pb-1"><Button disabled={r.busy} onClick={save}>Save</Button></div>}>
      <Field label="Name"><Input value={f.productName} onChange={(e) => setF({ ...f, productName: e.target.value })} /></Field>
      <div className="grid grid-cols-2 gap-x-2.5">
        <Field label="Category"><Input value={f.category} onChange={(e) => setF({ ...f, category: e.target.value })} placeholder="Fan" /></Field>
        <Field label="Model"><Input value={f.model} onChange={(e) => setF({ ...f, model: e.target.value })} /></Field>
      </div>
      <Field label="Warranty (months)"><Input inputMode="numeric" value={f.months} onChange={(e) => setF({ ...f, months: e.target.value })} /></Field>
      <Field label="Not covered by warranty"><TextArea rows={2} value={f.exclusions} onChange={(e) => setF({ ...f, exclusions: e.target.value })} placeholder="e.g. Burnt by high voltage, broken body" /></Field>
      {r.error && <Note tone="bad">{r.error}</Note>}
      {product && <div className="mt-4"><Button tone="danger" disabled={r.busy} onClick={() => { if (window.confirm(`Remove ${product.productName}? Old complaints keep it.`)) r.run(() => act(A.removeProduct(data, me, product.id)), 'Product removed.', onClose); }}>Remove product</Button></div>}
    </Sheet>
  );
}


export function SparesPage() {
  const { data, office } = useService();
  const [q, setQ] = useState('');
  const [edit, setEdit] = useState<Spare | null | 'new'>(null);
  const rows = data.spares.filter((s) => s.active).filter((s) => fuzzyMatch(q, s.spareName, s.spareCode, s.category)).sort((a, b) => a.spareName.localeCompare(b.spareName));
  return (
    <Page title="Spares" back action={office ? <button type="button" onClick={() => setEdit('new')} aria-label="Add a spare" className="mr-1 grid h-11 w-11 place-items-center rounded-full bg-[var(--accent)] text-[var(--on-accent)]"><IconPlus width={20} height={20} /></button> : undefined}>
      <Search value={q} onChange={setQ} placeholder="Find a spare" />
      <div className="mb-2 mt-3 text-[13px] text-[var(--text-3)]">{plural(rows.length, 'spare')}</div>
      {rows.length ? <List>{rows.slice(0, 500).map((s) => <Row key={s.id} title={s.spareName} sub={[s.spareCode, s.category, s.minimumStockLevel ? `keep ${s.minimumStockLevel}` : ''].filter(Boolean).join(' · ')} right={s.unitValue ? rupees(s.unitValue) : undefined} rightSub={`${A.freshAt(data, s.id, null)} in office`} onClick={office ? () => setEdit(s) : undefined} />)}</List> : <Empty title="No spares" />}
      <SpareForm open={edit !== null} spare={edit === 'new' ? undefined : edit || undefined} onClose={() => setEdit(null)} />
    </Page>
  );
}

function SpareForm({ open, spare, onClose }: { open: boolean; spare?: Spare; onClose: () => void }) {
  const { data, me, act } = useService();
  const blank = { spareName: '', spareCode: '', category: '', product: null as number | null, value: '', min: '0', opening: '0' };
  const [f, setF] = useState(blank);
  const r = useRun();
  React.useEffect(() => { if (open) setF(spare ? { spareName: spare.spareName, spareCode: spare.spareCode, category: spare.category, product: spare.compatibleProductId, value: String(spare.unitValue || ''), min: String(spare.minimumStockLevel || 0), opening: '0' } : blank); }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  const save = () => {
    if (!f.spareName.trim()) { r.setError('Write the spare’s name.'); return; }
    const value = Number(f.value || 0), min = Math.round(Number(f.min || 0)), opening = Math.round(Number(f.opening || 0));
    if (![value, min, opening].every((n) => Number.isFinite(n) && n >= 0)) { r.setError('Price, minimum and opening stock should be numbers.'); return; }
    const row: Spare = { id: spare?.id || newId(), spareName: f.spareName.trim(), spareCode: f.spareCode.trim(), category: f.category.trim(), compatibleProductId: f.product, unitValue: value, minimumStockLevel: min, active: true };
    r.run(() => act(A.saveSpare(data, me, row, spare ? 0 : opening)), 'Spare saved.', onClose);
  };
  return (
    <Sheet open={open} onClose={onClose} title={spare ? 'Edit spare' : 'Add a spare'} footer={<div className="pb-1"><Button disabled={r.busy} onClick={save}>Save</Button></div>}>
      <Field label="Name"><Input value={f.spareName} onChange={(e) => setF({ ...f, spareName: e.target.value })} /></Field>
      <div className="grid grid-cols-2 gap-x-2.5">
        <Field label="Code"><Input value={f.spareCode} onChange={(e) => setF({ ...f, spareCode: e.target.value })} /></Field>
        <Field label="Category"><Input value={f.category} onChange={(e) => setF({ ...f, category: e.target.value })} /></Field>
      </div>
      <Field label="For which product"><Pick<number> label="Product" value={f.product} placeholder="Any product" onChange={(v) => setF({ ...f, product: v || null })} options={[{ value: 0, label: 'Any product' }, ...data.products.filter((p) => p.active).map((p) => ({ value: p.id, label: p.productName, sub: p.model }))]} /></Field>
      <div className="grid grid-cols-2 gap-x-2.5">
        <Field label="Price each (₹)"><Input inputMode="decimal" value={f.value} onChange={(e) => setF({ ...f, value: e.target.value })} /></Field>
        <Field label="Keep at least"><Input inputMode="numeric" value={f.min} onChange={(e) => setF({ ...f, min: e.target.value })} /></Field>
      </div>
      {!spare && <Field label="Opening stock in the office" hint="Leave 0 and count it later from Stock if you are not sure."><Input inputMode="numeric" value={f.opening} onChange={(e) => setF({ ...f, opening: e.target.value })} /></Field>}
      {r.error && <Note tone="bad">{r.error}</Note>}
      {spare && <div className="mt-4"><Button tone="danger" disabled={r.busy} onClick={() => { if (window.confirm(`Remove ${spare.spareName}? Its history stays.`)) r.run(() => act(A.removeSpare(data, me, spare.id)), 'Spare removed.', onClose); }}>Remove spare</Button></div>}
    </Sheet>
  );
}


export function TagsPage() {
  const { data, look, office } = useService();
  const nav = useNavigate();
  const [show, setShow] = useState<'waiting' | 'all'>('waiting');
  const rows = data.tagRequests.filter((t) => show === 'all' || t.status === 'SUBMITTED' || (!office && t.status === 'CORRECTION_REQUIRED')).sort((a, b) => b.updatedAt - a.updatedAt);
  return (
    <Page title="Warranty claim tags" back>
      <Chips value={show} onChange={setShow} options={[{ key: 'waiting', label: office ? 'To answer' : 'Waiting', count: data.tagRequests.filter((t) => t.status === 'SUBMITTED').length }, { key: 'all', label: 'All', count: data.tagRequests.length }]} />
      <div className="mt-3">
        {rows.length ? (
          <List>
            {rows.map((t) => {
              const c = look.complaint.get(t.complaintId);
              return <Row key={t.id} title={c ? `${c.complaintNumber} · ${c.customerName}` : 'Complaint'} sub={[t.reason, t.adminRemarks && `Office: ${t.adminRemarks}`, c?.assignedServiceCentreId ? look.centre.get(c.assignedServiceCentreId)?.centreName : ''].filter(Boolean).join(' · ')}
                right={<Pill tone={t.status === 'APPROVED' ? 'ok' : t.status === 'SUBMITTED' ? 'accent' : t.status === 'CORRECTION_REQUIRED' ? 'warn' : 'mute'}>{TAG_WORD[t.status] || t.status}</Pill>} onClick={c ? () => nav(`/s/c/${c.id}`) : undefined} />;
            })}
          </List>
        ) : <Empty title={show === 'waiting' ? 'Nothing waiting' : 'No claim tags yet'} sub="A claim tag is asked for from a complaint’s page." />}
      </div>
    </Page>
  );
}


type Part = 'soon' | 'later' | 'half' | 'ended';
export function WarrantyPage() {
  const { data, look } = useService();
  const [part, setPart] = useState<Part>('soon');
  const [q, setQ] = useState('');
  const now = Date.now();
  const items = useMemo(() => {
    const seen = new Set<string>();
    return data.complaints.filter((c) => !isPlaceholder(c.customerName) && c.purchaseDate > 0 && c.status !== 'Cancelled').flatMap((c) => {
      const months = look.product.get(c.productId)?.warrantyPeriodMonths;
      if (!months) return [];
      const k = `${c.customerMobile}|${c.productId}`;
      if (seen.has(k)) return [];
      seen.add(k);
      const ends = new Date(c.purchaseDate).setMonth(new Date(c.purchaseDate).getMonth() + months);
      return [{ c, ends, days: Math.floor((ends - now) / 864e5) }];
    });
  }, [data.complaints, look, now]);
  const test: Record<Part, (d: number) => boolean> = { soon: (d) => d >= 0 && d <= 30, later: (d) => d > 30 && d <= 90, half: (d) => d > 90 && d <= 180, ended: (d) => d < 0 };
  const shown = items.filter((i) => test[part](i.days)).filter((i) => fuzzyMatch(q, i.c.customerName, i.c.customerMobile, i.c.productModel, i.c.productName)).sort((a, b) => a.ends - b.ends);
  return (
    <Page title="Warranty follow-up" back>
      <Chips value={part} onChange={setPart} options={[{ key: 'soon', label: 'Ends in 30 days', count: items.filter((i) => test.soon(i.days)).length }, { key: 'later', label: '31–90 days', count: items.filter((i) => test.later(i.days)).length }, { key: 'half', label: '91–180 days', count: items.filter((i) => test.half(i.days)).length }, { key: 'ended', label: 'Ended', count: items.filter((i) => test.ended(i.days)).length }]} />
      <div className="mt-3"><Search value={q} onChange={setQ} placeholder="Name, phone, product" /></div>
      <div className="mt-3 space-y-2.5">
        {shown.length ? shown.slice(0, 200).map(({ c, ends, days }) => {
          const text = `${profile().company.legalName || profile().app.name} service: the warranty of your ${productNameOf(c, look.product)} ${days >= 0 ? `ends on ${day(ends)}. If anything is wrong with it, tell us before then.` : `ended on ${day(ends)}. We can still service it; call us any time.`}`;
          return (
            <Card key={c.id} className="p-4">
              <div className="font-semibold">{c.customerName}</div>
              <div className="text-[13px] text-[var(--text-3)]">{productNameOf(c, look.product)} · bought {day(c.purchaseDate)}</div>
              <div className={`mt-1 text-[13.5px] font-semibold ${days < 0 ? 'text-[var(--text-3)]' : days <= 30 ? 'text-[var(--warn)]' : 'text-[var(--text-2)]'}`}>{days >= 0 ? `Ends ${day(ends)} (${plural(days, 'day')} left)` : `Ended ${day(ends)}`}</div>
              {c.customerMobile && (
                <div className="mt-3 grid grid-cols-2 gap-2">
                  <a href={telLink(c.customerMobile)} className="s-press inline-flex min-h-[42px] items-center justify-center gap-2 rounded-[var(--r-md)] border border-[var(--border)] text-[14px] font-semibold text-[var(--accent-text)]"><IconPhone width={17} height={17} />Call</a>
                  <a href={whatsappLink(c.customerMobile, text)} target="_blank" rel="noreferrer" className="s-press inline-flex min-h-[42px] items-center justify-center gap-2 rounded-[var(--r-md)] border border-[var(--border)] text-[14px] font-semibold text-[var(--ok)]"><IconChat width={17} height={17} />WhatsApp</a>
                </div>
              )}
            </Card>
          );
        }) : <Empty title="No customers here" sub="Warranty is worked out from the purchase date written on each complaint." />}
      </div>
    </Page>
  );
}


const csv = (rows: (string | number | null | undefined)[][]) => rows.map((r) => r.map(csvCell).join(',')).join('\r\n');
function download(name: string, text: string) {
  const bridge = (window as unknown as { AvatarNative?: { shareFile?: (b64: string, name: string, mime: string, text: string) => void } }).AvatarNative;
  if (bridge?.shareFile) {
    const bytes = new TextEncoder().encode('﻿' + text);
    let bin = '';
    for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    bridge.shareFile(btoa(bin), name, 'text/csv', name);
    return;
  }
  const blob = new Blob(['﻿' + text], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 2000);
}
const stamp = todayIndia;

export function ReportsPage() {
  const { data, look, office, myCentre } = useService();
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const inRange = (ms: number) => (!from || ms >= new Date(`${from}T00:00:00`).getTime()) && (!to || ms <= new Date(`${to}T23:59:59`).getTime());
  const complaints = data.complaints.filter((c) => inRange(c.createdAt) && (office || c.assignedServiceCentreId === myCentre));
  const closed = complaints.filter((c) => c.status === 'Closed');
  const stage = countComplaintStages(complaints.map((c) => c.status));
  const byCentre = data.serviceCentres.filter((c) => office || c.id === myCentre).map((c) => ({ c, jobs: complaints.filter((j) => j.assignedServiceCentreId === c.id), balance: centreBalance(data.ledgerEntries, c) }));
  const days = closed.filter((c) => c.closedAt).map((c) => ((c.closedAt as number) - c.createdAt) / 864e5);
  const avg = days.length ? days.reduce((s, d) => s + d, 0) / days.length : 0;

  const complaintsCsv = () => download(`avatar-complaints-${stamp()}.csv`, csv([
    ['Number', 'Registered', 'Customer', 'Phone', 'Address', 'City', 'Product', 'Model', 'Serial', 'Bought on', 'Warranty', 'Problem', 'Priority', 'Status', 'Centre', 'Payout', 'Latest note', 'Closing words', 'Closed on'],
    ...complaints.map((c) => [c.complaintNumber, day(c.createdAt), c.customerName, c.customerMobile, c.address, c.city, productNameOf(c, look.product), c.productModel, c.serialNumber, day(c.purchaseDate), c.warrantyStatus, c.issueDescription, c.priority, statusWord(c), c.assignedServiceCentreId ? look.centre.get(c.assignedServiceCentreId)?.centreName : '', c.serviceFee, c.serviceRemarks, c.finalRemarks, day(c.closedAt)]),
  ]));
  const accountsCsv = () => download(`avatar-centre-accounts-${stamp()}.csv`, csv([
    ['Centre', 'Date', 'Type', 'What', 'Debit', 'Credit'],
    ...data.ledgerEntries.filter((e) => inRange(e.createdAt)).sort((a, b) => a.createdAt - b.createdAt).map((e) => [look.centre.get(e.serviceCentreId)?.centreName || '', day(e.createdAt), entryWord(e.sourceType), e.remarks, e.entryType === 'DEBIT' ? e.amount : '', e.entryType === 'CREDIT' ? e.amount : '']),
  ]));
  const sparesUsed = useMemo(() => {
    const m = new Map<number, { spareId: number; fresh: number; usedPart: number; jobs: Set<number>; value: number }>();
    for (const u of data.complaintSpareUsages) {
      if (!inRange(u.createdAt) || !(u.quantityUsed > 0)) continue;
      const c = look.complaint.get(u.complaintId);
      if (!c) continue;
      if (!office && c.assignedServiceCentreId !== myCentre) continue;
      const st = complaintStage(c.status);
      if (st !== 'toClose' && st !== 'closed') continue;
      const row = m.get(u.spareId) || { spareId: u.spareId, fresh: 0, usedPart: 0, jobs: new Set<number>(), value: 0 };
      if (u.bucket === 'used') row.usedPart += u.quantityUsed; else row.fresh += u.quantityUsed;
      row.jobs.add(u.complaintId);
      row.value += u.totalValue || (u.unitValue || look.spare.get(u.spareId)?.unitValue || 0) * u.quantityUsed;
      m.set(u.spareId, row);
    }
    return [...m.values()].map((r) => ({ ...r, total: r.fresh + r.usedPart })).sort((a, b) => b.total - a.total || b.jobs.size - a.jobs.size);
  }, [data.complaintSpareUsages, look, office, myCentre, from, to]); // eslint-disable-line react-hooks/exhaustive-deps
  const [allUsed, setAllUsed] = useState(false);
  const sparesUsedCsv = () => download(`avatar-spares-used-most-${stamp()}.csv`, csv([
    ['Spare', 'Code', 'Total used', 'New fitted', 'Used parts fitted', 'Jobs', 'Value'],
    ...sparesUsed.map((r) => { const sp = look.spare.get(r.spareId); return [sp?.spareName || '', sp?.spareCode || '', r.total, r.fresh, r.usedPart, r.jobs.size, Math.round(r.value)]; }),
  ]));
  const stockCsv = () => download(`avatar-spares-stock-${stamp()}.csv`, csv([
    ['Spare', 'Code', 'Where', 'New', 'Used', 'Price each', 'Value of new'],
    ...data.spareStocks.filter((s) => s.freshQty || s.usedQty).map((s) => {
      const sp = look.spare.get(s.spareId);
      return [sp?.spareName || '', sp?.spareCode || '', s.locationType === 'ADMIN' ? 'Office' : look.centre.get(s.serviceCentreId || 0)?.centreName || '', s.freshQty, s.usedQty, sp?.unitValue || 0, (sp?.unitValue || 0) * s.freshQty];
    }),
  ]));

  return (
    <Page title="Reports" back>
      <div className="grid grid-cols-2 gap-x-2.5">
        <Field label="From"><Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></Field>
        <Field label="To"><Input type="date" value={to} onChange={(e) => setTo(e.target.value)} /></Field>
      </div>
      { }
      <div className="grid grid-cols-2 gap-2">
        {[{ n: complaints.length, l: 'registered' }, { n: stage.notSent + stage.atCentre, l: office ? `to do (${stage.notSent} not sent)` : 'to do' }, { n: stage.toClose, l: 'done, waiting to close' }, { n: closed.length, l: 'closed' }].map((t) => (
          <Card key={t.l} className="px-3 py-3 text-center"><div className="s-num text-[22px] font-bold">{t.n}</div><div className="text-[12px] text-[var(--text-3)]">{t.l}</div></Card>
        ))}
      </div>
      <p className="mt-2 text-center text-[12.5px] text-[var(--text-3)]">{avg ? `${avg.toFixed(1)} days from complaint to closed, on average` : 'No closed job in these dates yet'}{stage.stopped ? ` · ${stage.stopped} rejected or deleted` : ''}</p>
      <Section title="By centre">
        <List>{byCentre.filter((x) => x.jobs.length || x.balance).map(({ c, jobs, balance }) => { const s = countComplaintStages(jobs.map((j) => j.status)); return <Row key={c.id} title={c.centreName} sub={`${s.toClose} to close · ${s.closed} closed of ${jobs.length - s.notSent} · ${Math.round(balance) === 0 ? 'settled' : balance > 0 ? `${office ? 'owes' : 'you owe'} ${rupees(balance)}` : `${office ? 'we owe' : 'office owes you'} ${rupees(-balance)}`}`} right={s.atCentre} rightSub="to do" />; })}</List>
      </Section>
      <Section title="Spares used most">
        {sparesUsed.length ? (
          <>
            <List>{sparesUsed.slice(0, allUsed ? 200 : 10).map((r) => { const sp = look.spare.get(r.spareId); return <Row key={r.spareId} title={sp?.spareName || 'Spare'} sub={`${plural(r.jobs.size, 'job')}${r.usedPart ? ` · ${r.fresh} new, ${r.usedPart} used parts` : ''}${r.value ? ` · ${rupees(Math.round(r.value))}` : ''}`} right={r.total} rightSub="fitted" />; })}</List>
            {sparesUsed.length > 10 && <div className="mt-2"><Button tone="quiet" onClick={() => setAllUsed(!allUsed)}>{allUsed ? 'Show the top 10' : `Show all ${sparesUsed.length}`}</Button></div>}
          </>
        ) : <Empty title="No spares used in these dates" sub="Spares show here once a job that used them is finished." />}
      </Section>
      <Section title="Download for Excel">
        <div className="space-y-2">
          <Button tone="quiet" onClick={complaintsCsv}>Complaints ({complaints.length})</Button>
          <Button tone="quiet" onClick={accountsCsv}>Centre accounts</Button>
          <Button tone="quiet" onClick={stockCsv}>Spares stock</Button>
          <Button tone="quiet" onClick={sparesUsedCsv}>Spares used most ({sparesUsed.length})</Button>
        </div>
        <p className="mt-2 text-[12.5px] text-[var(--text-3)]">The files open in Excel or Google Sheets. Dates above apply to complaints, accounts and spares used.</p>
      </Section>
    </Page>
  );
}

export function HistoryPage() {
  const { office, myCentre } = useService();
  return <Page title="Stock history" back><StockHistory centreId={office ? null : myCentre} /></Page>;
}

export { Segmented };
