import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useService } from './store';
import type { ServiceData, Spare, Shipment, TransferLog, Change, Stock } from './api';
import * as A from './actions';
import { IconPlus, IconTruck } from './icons';
import { Page, Pill, Button, Card, Section, Row, List, Empty, Chips, Search, Field, Input, TextArea, Pick, Segmented, Stepper, Note, Sheet, useRun, rupees, day, dayTime, plural, LinkText, Qty, usedWords } from './kit';
import { fuzzyMatch } from './fuzzy';
import { REQUEST_WORD } from './complaints';

export function lowStock(d: ServiceData) {
  return d.spares.filter((s) => s.active && s.minimumStockLevel > 0 && A.freshAt(d, s.id, null) < s.minimumStockLevel);
}


interface OfficePayload { label: string; stock: { spareId: number; locationType: 'ADMIN' | 'SERVICE_CENTRE'; serviceCentreId: number | null; stockType: string; delta: number }[]; upserts: Record<string, unknown[]>; deletes: Record<string, unknown>; usageReplacements: unknown[] }
const officePayload = (c: Change) => c.payload as unknown as OfficePayload;

function stockAfter(d: ServiceData, list: Change[]): ServiceData {
  let rows: Stock[] = d.spareStocks;
  for (const c of list) {
    for (const m of officePayload(c).stock || []) {
      const at = (s: Stock) => s.spareId === m.spareId && s.locationType === m.locationType && (m.locationType === 'ADMIN' || s.serviceCentreId === m.serviceCentreId);
      if (!rows.some(at)) rows = [...rows, { spareId: m.spareId, locationType: m.locationType, serviceCentreId: m.serviceCentreId, freshQty: 0, usedQty: 0 }];
      const floor = (n: number) => (m.locationType === 'SERVICE_CENTRE' ? n : Math.max(0, n));
      rows = rows.map((s) => (at(s) ? (m.stockType === 'USED' ? { ...s, usedQty: floor(s.usedQty + m.delta) } : { ...s, freshQty: floor(s.freshQty + m.delta) }) : s));
    }
  }
  return { ...d, spareStocks: rows };
}

function joinOffice(list: Change[], label: string): Change[] {
  if (list.length <= 1) return list;
  const upserts: Record<string, unknown[]> = {};
  for (const c of list) for (const [k, rows] of Object.entries(officePayload(c).upserts || {})) upserts[k] = [...(upserts[k] || []), ...(rows || [])];
  const first = officePayload(list[0]);
  return [{ ...list[0], label, payload: { ...first, label, stock: list.flatMap((c) => officePayload(c).stock || []), upserts, usageReplacements: list.flatMap((c) => officePayload(c).usageReplacements || []) } }];
}


export function SpareLines({ centreId, lines, onChange, fromStock = false, fromOffice = false }: {
  centreId: number | null; lines: { spareId: number; quantity: number }[]; onChange: (l: { spareId: number; quantity: number }[]) => void; fromStock?: boolean; fromOffice?: boolean;
}) {
  const { data } = useService();
  const have = (id: number) => (fromOffice ? A.freshAt(data, id, null) : A.freshAt(data, id, centreId));
  const options = data.spares.filter((s) => s.active && !lines.some((l) => l.spareId === s.id))
    .map((s) => ({ value: s.id, label: s.spareName, sub: [s.spareCode, (fromStock || fromOffice) ? `${have(s.id)} in stock` : ''].filter(Boolean).join(' · '), n: have(s.id) }))
    .sort((a, b) => ((fromStock || fromOffice) ? b.n - a.n : 0) || a.label.localeCompare(b.label));
  return (
    <div>
      {lines.length > 0 && (
        <List>
          {lines.map((l, i) => {
            const s = data.spares.find((x) => x.id === l.spareId);
            const n = have(l.spareId);
            return (
              <div key={l.spareId} className="flex items-center gap-3 px-3.5 py-2.5">
                <div className="min-w-0 flex-1">
                  <div className="break-words text-[14.5px] font-semibold">{s?.spareName || 'Spare'}</div>
                  {(fromStock || fromOffice) && <div className={`text-[12.5px] ${n < l.quantity ? 'font-semibold text-[var(--bad)]' : 'text-[var(--text-3)]'}`}>{n} in stock</div>}
                </div>
                <Stepper value={l.quantity} min={0} onChange={(q) => onChange(q === 0 ? lines.filter((_, j) => j !== i) : lines.map((x, j) => (j === i ? { ...x, quantity: q } : x)))} />
              </div>
            );
          })}
        </List>
      )}
      <div className={lines.length ? 'mt-2' : ''}>
        <Pick<number> label="Add a spare" value={null} placeholder="+ Add a spare" onChange={(v) => onChange([...lines, { spareId: v, quantity: 1 }])} options={options} empty="No spares in the list." />
      </div>
    </div>
  );
}


export function AskSparesSheet({ open, centreId, complaintId = null, onClose }: { open: boolean; centreId: number | null; complaintId?: number | null; onClose: () => void }) {
  const { data, act, office } = useService();
  const [centre, setCentre] = useState<number | null>(centreId);
  const [spare, setSpare] = useState<number | null>(null);
  const [qty, setQty] = useState(1);
  const [urgency, setUrgency] = useState('Normal');
  const [reason, setReason] = useState('');
  const r = useRun();
  useEffect(() => { r.setError(''); }, [open, centre, spare, qty]); // eslint-disable-line react-hooks/exhaustive-deps
  const save = () => {
    if (!centre) { r.setError('Choose the centre.'); return; }
    if (!spare) { r.setError('Choose the spare.'); return; }
    r.run(() => act(A.askSpares(centre, spare, qty, urgency, complaintId, reason.trim())), 'Asked. The office will send them.', () => { setSpare(null); setQty(1); setReason(''); onClose(); });
  };
  return (
    <Sheet open={open} onClose={onClose} title="Ask for spares" footer={<div className="pb-1"><Button disabled={r.busy} onClick={save}>Send request</Button></div>}>
      {office && !centreId && <Field label="For which centre"><Pick<number> label="Centre" value={centre} onChange={setCentre} options={data.serviceCentres.filter((c) => c.active).map((c) => ({ value: c.id, label: c.centreName, sub: c.city }))} /></Field>}
      <Field label="Spare"><Pick<number> label="Spare" value={spare} onChange={setSpare} options={data.spares.filter((s) => s.active).map((s) => ({ value: s.id, label: s.spareName, sub: s.spareCode }))} /></Field>
      <Field label="How many"><Stepper value={qty} min={1} onChange={setQty} /></Field>
      <Field label="How soon"><Segmented value={urgency} onChange={setUrgency} options={[{ key: 'Normal', label: 'Normal' }, { key: 'Urgent', label: 'Urgent' }]} /></Field>
      <Field label="Note (optional)"><Input value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
      {r.error && <Note tone="bad">{r.error}</Note>}
    </Sheet>
  );
}


function SendSparesSheet({ open, onClose, centreId = null }: { open: boolean; onClose: () => void; centreId?: number | null }) {
  const { data, me, act } = useService();
  const [centre, setCentre] = useState<number | null>(centreId);
  const [lines, setLines] = useState<{ spareId: number; quantity: number }[]>([]);
  const [how, setHow] = useState({ transport: '', phone: '', bill: '', remarks: '' });
  const r = useRun();
  useEffect(() => { r.setError(''); }, [open, centre, lines]); // eslint-disable-line react-hooks/exhaustive-deps
  const save = () => {
    if (!centre) { r.setError('Choose the centre.'); return; }
    const real = lines.filter((l) => l.quantity > 0);
    if (!real.length) { r.setError('Add the spares you are sending.'); return; }
    const short = real.find((l) => A.freshAt(data, l.spareId, null) < l.quantity);
    if (short) { r.setError(`The office has only ${A.freshAt(data, short.spareId, null)} of ${data.spares.find((s) => s.id === short.spareId)?.spareName}.`); return; }
    r.run(() => act(A.sendSpares(data, me, centre, real, how)), 'Sent. The centre confirms when they arrive.', () => { setLines([]); setHow({ transport: '', phone: '', bill: '', remarks: '' }); onClose(); });
  };
  return (
    <Sheet open={open} onClose={onClose} title="Send spares to a centre" footer={<div className="pb-1"><Button disabled={r.busy} onClick={save}>Send</Button></div>}>
      <Field label="Centre"><Pick<number> label="Centre" value={centre} onChange={setCentre} options={data.serviceCentres.filter((c) => c.active).map((c) => ({ value: c.id, label: c.centreName, sub: c.city }))} /></Field>
      <div className="mb-1.5 text-[13.5px] font-semibold text-[var(--text-2)]">Spares</div>
      <SpareLines centreId={null} lines={lines} onChange={setLines} fromOffice />
      <div className="mt-4 grid grid-cols-2 gap-x-2.5">
        <Field label="Transport"><Input value={how.transport} onChange={(e) => setHow({ ...how, transport: e.target.value })} placeholder="By hand" /></Field>
        <Field label="Their phone"><Input inputMode="tel" value={how.phone} onChange={(e) => setHow({ ...how, phone: e.target.value })} /></Field>
      </div>
      <Field label="Bill / docket number"><Input value={how.bill} onChange={(e) => setHow({ ...how, bill: e.target.value })} /></Field>
      <Field label="Note"><Input value={how.remarks} onChange={(e) => setHow({ ...how, remarks: e.target.value })} /></Field>
      {r.error && <Note tone="bad">{r.error}</Note>}
    </Sheet>
  );
}


function CountSheet({ open, onClose, spare, centreId }: { open: boolean; onClose: () => void; spare: Spare | null; centreId: number | null }) {
  const { data, me, act, look } = useService();
  const [fresh, setFresh] = useState<number | null>(null);
  const [used, setUsed] = useState<number | null>(null);
  const [reason, setReason] = useState('');
  const r = useRun();
  if (!spare) return null;
  const f0 = A.freshAt(data, spare.id, centreId), u0 = A.usedAt(data, spare.id, centreId);
  const f = fresh ?? f0, u = used ?? u0;
  const close = () => { setFresh(null); setUsed(null); setReason(''); onClose(); };
  const save = () => {
    if (f === f0 && u === u0) { close(); return; }
    if (!reason.trim()) { r.setError('Write why the count changed.'); return; }
    r.run(() => act(A.countStock(data, me, spare, centreId, f, u, reason.trim())), 'Stock count saved.', close);
  };
  return (
    <Sheet open={open} onClose={close} title={`Count: ${spare.spareName}`} footer={<div className="pb-1"><Button disabled={r.busy} onClick={save}>Save count</Button></div>}>
      <p className="mb-4 text-[13.5px] text-[var(--text-3)]">At {centreId ? look.centre.get(centreId)?.centreName : 'the office'}. Type what is on the shelf now.</p>
      <div className="mb-4 flex items-center justify-between"><div><div className="font-semibold">New (fresh)</div><div className="text-[12.5px] text-[var(--text-3)]">The list says {f0}</div></div><Stepper value={f} onChange={setFresh} /></div>
      <div className="mb-4 flex items-center justify-between"><div><div className="font-semibold">Used (faulty)</div><div className="text-[12.5px] text-[var(--text-3)]">The list says {u0}</div></div><Stepper value={u} onChange={setUsed} /></div>
      <Field label="Why did it change?"><Input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Counted on the shelf" /></Field>
      {r.error && <Note tone="bad">{r.error}</Note>}
    </Sheet>
  );
}

function TakeBackSheet({ open, onClose, spare, centreId }: { open: boolean; onClose: () => void; spare: Spare | null; centreId: number | null }) {
  const { data, me, act } = useService();
  const [qty, setQty] = useState(1);
  const [note, setNote] = useState('');
  const [credit, setCredit] = useState<'yes' | 'no'>('yes');
  const r = useRun();
  if (!spare || !centreId) return null;
  const have = A.usedAt(data, spare.id, centreId);
  return (
    <Sheet open={open} onClose={onClose} title="Take back used spares" footer={<div className="pb-1"><Button disabled={r.busy} onClick={() => r.run(() => act(A.takeBack(data, me, centreId, spare, qty, note, credit === 'yes')), 'Taken back into the office.', onClose)}>Take back</Button></div>}>
      <p className="mb-4 text-[13.5px] text-[var(--text-3)]">{spare.spareName}: the centre has {have} used.</p>
      <Field label="How many"><Stepper value={qty} min={1} onChange={setQty} /></Field>
      <Field label={`Give the centre credit (${rupees(spare.unitValue * qty)})?`}><Segmented value={credit} onChange={setCredit} options={[{ key: 'yes', label: 'Yes' }, { key: 'no', label: 'No' }]} /></Field>
      <Field label="Note"><Input value={note} onChange={(e) => setNote(e.target.value)} /></Field>
      {r.error && <Note tone="bad">{r.error}</Note>}
    </Sheet>
  );
}

function SpareSheet({ spare, place, onClose, onCount, onSend, onTakeBack }: { spare: Spare | null; place: number | null; onClose: () => void; onCount: () => void; onSend: () => void; onTakeBack: () => void }) {
  const { data, look, office } = useService();
  if (!spare) return null;
  const rows = data.spareStocks.filter((s) => s.spareId === spare.id && (s.freshQty || s.usedQty));
  const history = data.stockAdjustmentLogs.filter((l) => l.spareId === spare.id && (place == null ? l.locationType === 'ADMIN' : l.serviceCentreId === place)).sort((a, b) => b.createdAt - a.createdAt).slice(0, 15);
  return (
    <Sheet open onClose={onClose} title={spare.spareName}>
      <div className="mb-3 text-[13px] text-[var(--text-3)]">{[spare.spareCode, spare.unitValue ? `${rupees(spare.unitValue)} each` : '', spare.minimumStockLevel ? `keep at least ${spare.minimumStockLevel}` : ''].filter(Boolean).join(' · ')}</div>
      <List>
        {rows.length ? rows.map((s) => <Row key={`${s.locationType}${s.serviceCentreId}`} title={s.locationType === 'ADMIN' ? 'Office' : look.centre.get(s.serviceCentreId || 0)?.centreName || 'Centre'} right={<Qty n={s.freshQty} />} rightSub={usedWords(s.usedQty)} />) : <Row title="None anywhere" />}
      </List>
      {office && (
        <div className="mt-3 grid grid-cols-2 gap-2">
          <Button small tone="quiet" onClick={onCount}>Count here</Button>
          {place == null ? <Button small onClick={onSend}>Send to a centre</Button> : <Button small onClick={onTakeBack}>Take back used</Button>}
        </div>
      )}
      {history.length > 0 && (
        <>
          <div className="s-eyebrow mb-2 mt-5">Recent changes here</div>
          <List>{history.map((h) => <Row key={h.id} title={h.reason} sub={`${dayTime(h.createdAt)} · ${h.stockType === 'USED' ? 'used' : 'new'}`} right={`${h.adjustmentQty > 0 ? '+' : ''}${h.adjustmentQty}`} rightSub={`now ${h.newQty}`} />)}</List>
        </>
      )}
    </Sheet>
  );
}


type StockShow = 'stock' | 'requests' | 'way' | 'returns' | 'history';
export function StockTab() {
  const { data } = useService();
  const [params, setParams] = useSearchParams();
  const show = (params.get('show') as StockShow) || 'stock';
  const [sending, setSending] = useState(params.get('send') === '1');
  const set = (v: StockShow) => setParams({ show: v }, { replace: true });
  const requests = data.spareRequests.filter((r) => r.status === 'REQUESTED');
  const way = data.stockShipments.filter((s) => s.status === 'SENT').length + data.spareRequests.filter((r) => r.status === 'DISPATCHED').length;
  const returns = data.spareTransferLogs.filter((l) => l.transferType === 'CENTRE_USED_RETURN' && l.status === 'PENDING');
  return (
    <Page title="Stock" action={<button type="button" onClick={() => setSending(true)} className="mr-1 inline-flex min-h-[40px] items-center gap-1.5 rounded-full bg-[var(--accent)] px-3.5 text-[14px] font-semibold text-[var(--on-accent)]"><IconTruck width={17} height={17} />Send</button>}>
      <Chips<StockShow> value={show} onChange={set} options={[
        { key: 'stock', label: 'Stock' },
        { key: 'requests', label: 'Requests', count: requests.length },
        { key: 'way', label: 'On the way', count: way },
        { key: 'returns', label: 'Returns', count: returns.length },
        { key: 'history', label: 'History' },
      ]} />
      <div className="mt-3">
        {show === 'stock' && <StockList initialLow={params.get('low') === '1'} />}
        {show === 'requests' && <RequestsList />}
        {show === 'way' && <OnTheWay />}
        {show === 'returns' && <ReturnsList />}
        {show === 'history' && <StockHistory />}
      </div>
      <SendSparesSheet open={sending} onClose={() => setSending(false)} />
    </Page>
  );
}

function StockList({ initialLow }: { initialLow: boolean }) {
  const { data } = useService();
  const nav = useNavigate();
  const [place, setPlace] = useState<number>(0); 
  const [q, setQ] = useState('');
  const [low, setLow] = useState(initialLow);
  const [open, setOpen] = useState<Spare | null>(null);
  const [sheet, setSheet] = useState<'count' | 'send' | 'take' | null>(null);
  const centre = place > 0 ? place : null;
  const rows = useMemo(() => {
    return data.spares.filter((s) => s.active).map((s) => {
      let fresh = 0, used = 0;
      if (place === 0) { fresh = A.freshAt(data, s.id, null); used = A.usedAt(data, s.id, null); }
      else if (place === -1) { for (const st of data.spareStocks) if (st.spareId === s.id && st.locationType === 'SERVICE_CENTRE') { fresh += st.freshQty; used += st.usedQty; } }
      else { fresh = A.freshAt(data, s.id, place); used = A.usedAt(data, s.id, place); }
      return { s, fresh, used };
    }).filter(({ s }) => fuzzyMatch(q, s.spareName, s.spareCode, s.category))
      .filter(({ s, fresh }) => !low || (place === 0 && s.minimumStockLevel > 0 && fresh < s.minimumStockLevel))
      .filter(({ fresh, used }) => place === 0 || fresh || used)
      .sort((a, b) => a.s.spareName.localeCompare(b.s.spareName));
  }, [data, place, q, low]);
  const value = rows.reduce((sum, r) => sum + r.fresh * r.s.unitValue, 0);
  return (
    <div>
      <Pick<number> label="Whose stock" value={place} onChange={setPlace}
        options={[{ value: 0, label: 'Office stock' }, { value: -1, label: 'All centres together' }, ...data.serviceCentres.filter((c) => c.active).map((c) => ({ value: c.id, label: c.centreName, sub: c.city }))]} />
      <div className="mt-2.5"><Search value={q} onChange={setQ} placeholder="Find a spare" /></div>
      {place === 0 && <label className="mt-2.5 flex min-h-[40px] items-center gap-2.5 text-[14px] font-medium"><input type="checkbox" checked={low} onChange={(e) => setLow(e.target.checked)} className="h-5 w-5 accent-[var(--accent)]" />Only spares running low</label>}
      <div className="mb-2 mt-2 flex justify-between text-[13px] text-[var(--text-3)]"><span>{plural(rows.length, 'spare')}</span>{value > 0 && <span>Worth {rupees(value)}</span>}</div>
      {rows.length ? (
        <List>
          {rows.slice(0, 400).map(({ s, fresh, used }) => {
            const short = place === 0 && s.minimumStockLevel > 0 && fresh < s.minimumStockLevel;
            return <Row key={s.id} title={s.spareName} sub={[s.spareCode, short ? `low: keep ${s.minimumStockLevel}` : ''].filter(Boolean).join(' · ')} right={<span className={short || fresh < 0 ? 'font-bold text-[var(--bad)]' : ''}>{fresh}</span>} rightSub={usedWords(used)} onClick={() => setOpen(s)} />;
          })}
        </List>
      ) : <Empty title={q ? 'No spare matches' : place === 0 ? 'No spares yet' : 'Nothing in stock here'} sub={place === 0 && !q ? 'Add spares in More → Spares.' : undefined} action={place === 0 && !q ? <Button tone="quiet" onClick={() => nav('/s/more/spares')}>Add spares</Button> : undefined} />}
      <SpareSheet spare={sheet ? null : open} place={centre} onClose={() => setOpen(null)} onCount={() => setSheet('count')} onSend={() => setSheet('send')} onTakeBack={() => setSheet('take')} />
      <CountSheet open={sheet === 'count'} spare={open} centreId={centre} onClose={() => { setSheet(null); setOpen(null); }} />
      <TakeBackSheet open={sheet === 'take'} spare={open} centreId={centre} onClose={() => { setSheet(null); setOpen(null); }} />
      <SendSparesSheet open={sheet === 'send'} onClose={() => { setSheet(null); setOpen(null); }} />
    </div>
  );
}

function RequestsList() {
  const { data, look, act } = useService();
  const [answer, setAnswer] = useState<{ id: number; approve: boolean } | null>(null);
  const [remarks, setRemarks] = useState('');
  const [ref, setRef] = useState('');
  const [asking, setAsking] = useState(false);
  const r = useRun();
  const waiting = data.spareRequests.filter((x) => x.status === 'REQUESTED').sort((a, b) => Number(b.urgency === 'Urgent') - Number(a.urgency === 'Urgent') || a.createdAt - b.createdAt);
  const done = data.spareRequests.filter((x) => x.status !== 'REQUESTED').sort((a, b) => b.updatedAt - a.updatedAt).slice(0, 40);
  const req = answer ? data.spareRequests.find((x) => x.id === answer.id) : null;
  const remove = (id: number) => {
    const x = data.spareRequests.find((y) => y.id === id);
    if (!x || !['REQUESTED', 'APPROVED'].includes(x.status)) return;
    if (!window.confirm(`Delete this request (${look.spare.get(x.spareId)?.spareName || 'spare'} × ${x.quantityRequested} for ${look.centre.get(x.serviceCentreId)?.centreName || 'the centre'})? Nothing has been sent yet, so no stock changes.`)) return;
    r.run(() => act(A.cancelRequest(id)), 'Request deleted.');
  };
  return (
    <div>
      <Button tone="quiet" onClick={() => setAsking(true)}><IconPlus width={17} height={17} /> Request for a centre</Button>
      {r.error && !answer && <div className="mt-2"><Note tone="bad">{r.error}</Note></div>}
      <Section title="Waiting for you">
        {waiting.length ? (
          <div className="space-y-2.5">
            {waiting.map((x) => {
              const have = A.freshAt(data, x.spareId, null);
              return (
                <Card key={x.id} className="p-4">
                  <div className="flex items-start gap-2">
                    <div className="min-w-0 flex-1">
                      <div className="font-semibold">{look.spare.get(x.spareId)?.spareName || 'Spare'} × {x.quantityRequested}</div>
                      <div className="text-[13px] text-[var(--text-3)]">{look.centre.get(x.serviceCentreId)?.centreName} · {day(x.createdAt)}{x.relatedComplaintId ? ` · for ${look.complaint.get(x.relatedComplaintId)?.complaintNumber || 'a job'}` : ''}</div>
                      {x.reason && <div className="mt-1 text-[13.5px]">{x.reason}</div>}
                      <div className={`mt-1 text-[12.5px] ${have < x.quantityRequested ? 'font-semibold text-[var(--bad)]' : 'text-[var(--text-3)]'}`}>Office has {have}</div>
                    </div>
                    {x.urgency === 'Urgent' && <Pill tone="warn">Urgent</Pill>}
                    <button type="button" disabled={r.busy} onClick={() => remove(x.id)} className="min-h-[32px] px-1 text-[13px] font-semibold text-[var(--bad)]">Delete</button>
                  </div>
                  <div className="mt-3 grid grid-cols-2 gap-2">
                    <Button small tone="quiet" onClick={() => setAnswer({ id: x.id, approve: false })}>Refuse</Button>
                    <Button small disabled={have < x.quantityRequested} onClick={() => setAnswer({ id: x.id, approve: true })}>Approve &amp; send</Button>
                  </div>
                </Card>
              );
            })}
          </div>
        ) : <Empty title="No requests waiting" />}
      </Section>
      {done.length > 0 && (
        <Section title="Answered">
          <List>{done.map((x) => <Row key={x.id} title={`${look.spare.get(x.spareId)?.spareName || 'Spare'} × ${x.quantityRequested}`} sub={`${look.centre.get(x.serviceCentreId)?.centreName || ''} · ${day(x.updatedAt)}${x.adminRemarks ? ` · ${x.adminRemarks}` : ''}`}
            right={x.status === 'APPROVED'
              ? <button type="button" disabled={r.busy} onClick={() => remove(x.id)} className="min-h-[36px] text-[13.5px] font-semibold text-[var(--bad)]">Delete</button>
              : <Pill tone={x.status === 'FULFILLED' ? 'ok' : x.status === 'DISPATCHED' ? 'info' : 'mute'}>{REQUEST_WORD[x.status] || x.status}</Pill>} />)}</List>
        </Section>
      )}
      <Sheet open={!!answer} onClose={() => setAnswer(null)} title={answer?.approve ? 'Approve and send' : 'Refuse request'} footer={<div className="pb-1"><Button tone={answer?.approve ? 'primary' : 'danger'} disabled={r.busy} onClick={() => answer && r.run(() => act(A.decideRequest(answer.id, answer.approve, remarks.trim(), ref.trim())), answer.approve ? 'Approved and sent.' : 'Refused.', () => { setAnswer(null); setRemarks(''); setRef(''); })}>{answer?.approve ? 'Send the spares' : 'Refuse'}</Button></div>}>
        {req && <p className="mb-3 text-[14px]">{look.spare.get(req.spareId)?.spareName} × {req.quantityRequested} for {look.centre.get(req.serviceCentreId)?.centreName}</p>}
        {answer?.approve && <Field label="Bill / docket number" hint="The spares leave the office stock now; the centre adds them when they arrive."><Input value={ref} onChange={(e) => setRef(e.target.value)} /></Field>}
        <Field label="Note to the centre"><Input value={remarks} onChange={(e) => setRemarks(e.target.value)} /></Field>
        {r.error && <Note tone="bad">{r.error}</Note>}
      </Sheet>
      <AskSparesSheet open={asking} centreId={null} onClose={() => setAsking(false)} />
    </div>
  );
}

function OnTheWay({ centreId = null }: { centreId?: number | null }) {
  const { data, look, me, act, office } = useService();
  const r = useRun();
  const shipments = data.stockShipments.filter((s) => s.status === 'SENT' && (centreId == null || s.receiverServiceCentreId === centreId));
  const requests = data.spareRequests.filter((x) => x.status === 'DISPATCHED' && (centreId == null || x.serviceCentreId === centreId));
  const parcels = useMemo(() => {
    const m = new Map<string, Shipment[]>();
    for (const s of shipments) { const k = `${s.receiverServiceCentreId}|${s.billNumber}`; m.set(k, [...(m.get(k) || []), s]); }
    return [...m.values()].sort((a, b) => b[0].sentAt - a[0].sentAt);
  }, [shipments]);
  if (!parcels.length && !requests.length) return <Empty title="Nothing on the way" sub={office ? 'Spares you send show here until the centre gets them.' : 'When the office sends you spares they show here.'} />;
  return (
    <div className="space-y-2.5">
      {r.error && <Note tone="bad">{r.error}</Note>}
      {parcels.map((p) => (
        <Card key={p[0].id} className="p-4">
          <div className="flex items-start justify-between gap-2">
            <div>
              <div className="font-semibold">{office ? look.centre.get(p[0].receiverServiceCentreId)?.centreName : `From the office`}</div>
              <div className="text-[13px] text-[var(--text-3)]">Sent {day(p[0].sentAt)} · {p[0].transportName}{p[0].transportPhone && p[0].transportPhone !== 'ADMIN' ? ` (${p[0].transportPhone})` : ''} · bill {p[0].billNumber}</div>
            </div>
            <Pill tone="info">On the way</Pill>
          </div>
          <ul className="mt-2 space-y-0.5 text-[14px]">{p.map((s) => <li key={s.id} className="flex justify-between"><span>{look.spare.get(s.spareId)?.spareName || 'Spare'}</span><span className="s-num font-semibold">× {s.quantity}</span></li>)}</ul>
          {p[0].remarks && <div className="mt-1 text-[13px] text-[var(--text-3)]">{p[0].remarks}</div>}
          <div className="mt-3"><Button small tone={office ? 'quiet' : 'ok'} disabled={r.busy} onClick={() => r.run(() => act(A.receiveShipments(data, me, p)), 'Added to the centre’s stock.')}>{office ? 'Mark as received' : 'I received them'}</Button></div>
        </Card>
      ))}
      {requests.map((x) => (
        <Card key={x.id} className="p-4">
          <div className="flex items-start justify-between gap-2">
            <div>
              <div className="font-semibold">{look.spare.get(x.spareId)?.spareName || 'Spare'} × {x.quantityRequested}</div>
              <div className="text-[13px] text-[var(--text-3)]">{office ? `${look.centre.get(x.serviceCentreId)?.centreName} · ` : ''}your request of {day(x.createdAt)}{x.adminRemarks ? ` · ${x.adminRemarks}` : ''}</div>
            </div>
            <Pill tone="info">On the way</Pill>
          </div>
          <div className="mt-3">{office
            ? <Button small tone="quiet" disabled={r.busy} onClick={() => { if (window.confirm(`Mark ${look.spare.get(x.spareId)?.spareName || 'these spares'} × ${x.quantityRequested} as received at ${look.centre.get(x.serviceCentreId)?.centreName || 'the centre'}? They join the centre’s stock and the centre is charged for them.`)) r.run(() => act(A.receiveRequest(x.id)), 'Added to the centre’s stock.'); }}>Mark received for the centre</Button>
            : <Button small tone="ok" disabled={r.busy} onClick={() => r.run(() => act(A.receiveRequest(x.id)), 'Added to your stock.')}>I received them</Button>}</div>
        </Card>
      ))}
    </div>
  );
}

function ReturnsList() {
  const { data, look, me, act } = useService();
  const [deciding, setDeciding] = useState<{ log: TransferLog; accept: boolean } | null>(null);
  const [credit, setCredit] = useState('');
  const [why, setWhy] = useState('');
  const r = useRun();
  const waiting = data.spareTransferLogs.filter((l) => l.transferType === 'CENTRE_USED_RETURN' && l.status === 'PENDING').sort((a, b) => a.createdAt - b.createdAt);
  const done = data.spareTransferLogs.filter((l) => l.transferType === 'CENTRE_USED_RETURN' && l.status !== 'PENDING').sort((a, b) => (b.approvedAt || b.createdAt) - (a.approvedAt || a.createdAt)).slice(0, 40);
  const open = (log: TransferLog, accept: boolean) => { setDeciding({ log, accept }); setCredit(String(Math.round(log.totalValue || 0))); setWhy(''); };
  const [all, setAll] = useState(false);
  const [allCredit, setAllCredit] = useState<'yes' | 'no'>('yes');
  const allValue = waiting.reduce((s, l) => s + Math.round(l.totalValue || 0), 0);
  const acceptAll = () => {
    const list: Change[] = [];
    let d = data;
    for (const l of waiting) {
      const c = A.acceptReturn(d, me, l, allCredit === 'yes' ? Math.round(l.totalValue || 0) : 0);
      list.push(...c);
      d = stockAfter(d, c);
    }
    r.run(() => act(joinOffice(list, `Accept ${plural(waiting.length, 'returned spare')}`)), `Accepted ${plural(waiting.length, 'return')} into the office.`, () => setAll(false));
  };
  return (
    <div>
      {waiting.length > 1 && <div className="mb-3"><Button onClick={() => { setAllCredit('yes'); r.setError(''); setAll(true); }}>Accept all {waiting.length}</Button></div>}
      {waiting.length ? (
        <div className="space-y-2.5">
          {waiting.map((l) => (
            <Card key={l.id} className="p-4">
              <div className="font-semibold">{look.spare.get(l.spareId)?.spareName || 'Spare'} × {l.quantity}</div>
              <div className="text-[13px] text-[var(--text-3)]">{look.centre.get(l.fromServiceCentreId || 0)?.centreName} · sent {day(l.createdAt)}{l.referenceNumber ? ` · docket ${l.referenceNumber}` : ''}</div>
              {l.remarks && <div className="mt-1 text-[13.5px]">{l.remarks}</div>}
              <div className="mt-3 grid grid-cols-2 gap-2">
                <Button small tone="quiet" onClick={() => open(l, false)}>Refuse</Button>
                <Button small onClick={() => open(l, true)}>Accept</Button>
              </div>
            </Card>
          ))}
        </div>
      ) : <Empty title="No returns to check" sub="Used spares a centre sends back show here." />}
      {done.length > 0 && (
        <Section title="Checked">
          <List>{done.map((l) => <Row key={l.id} title={`${look.spare.get(l.spareId)?.spareName || 'Spare'} × ${l.quantity}`} sub={`${look.centre.get(l.fromServiceCentreId || 0)?.centreName || ''} · ${day(l.approvedAt || l.createdAt)}`} right={<Pill tone={l.status === 'APPROVED' ? 'ok' : 'mute'}>{l.status === 'APPROVED' ? 'Accepted' : 'Refused'}</Pill>} />)}</List>
        </Section>
      )}
      <Sheet open={!!deciding} onClose={() => setDeciding(null)} title={deciding?.accept ? 'Accept the returned spares' : 'Refuse the return'}
        footer={<div className="pb-1"><Button tone={deciding?.accept ? 'primary' : 'danger'} disabled={r.busy} onClick={() => {
          if (!deciding) return;
          if (deciding.accept) {
            const amount = Number(credit || 0);
            if (!Number.isFinite(amount) || amount < 0) { r.setError('The credit should be a number.'); return; }
            r.run(() => act(A.acceptReturn(data, me, deciding.log, amount)), 'Accepted into the office.', () => setDeciding(null));
          } else {
            if (!why.trim()) { r.setError('Write why.'); return; }
            r.run(() => act(A.refuseReturn(data, me, deciding.log, why.trim())), 'Refused. The spares are back on the centre’s list.', () => setDeciding(null));
          }
        }}>{deciding?.accept ? 'Accept' : 'Refuse'}</Button></div>}>
        {deciding?.accept
          ? <Field label="Credit to the centre (₹)" hint="0 for no credit."><Input inputMode="decimal" value={credit} onChange={(e) => setCredit(e.target.value)} /></Field>
          : <Field label="Why?" hint="The spares go back on the centre’s used stock."><TextArea value={why} onChange={(e) => setWhy(e.target.value)} /></Field>}
        {r.error && <Note tone="bad">{r.error}</Note>}
      </Sheet>
      <Sheet open={all} onClose={() => setAll(false)} title={`Accept all ${waiting.length} returns`} footer={<div className="pb-1"><Button disabled={r.busy || !waiting.length} onClick={acceptAll}>Accept all</Button></div>}>
        <p className="mb-3 text-[13.5px] text-[var(--text-3)]">All of these go into the office’s used stock. To give a different credit, or refuse one, close this and do it one by one.</p>
        <List>{waiting.map((l) => <Row key={l.id} title={`${look.spare.get(l.spareId)?.spareName || 'Spare'} × ${l.quantity}`} sub={look.centre.get(l.fromServiceCentreId || 0)?.centreName} right={rupees(Math.round(l.totalValue || 0))} />)}</List>
        <div className="mt-4"><Field label={`Give each centre credit at full value (${rupees(allValue)} in all)?`}><Segmented value={allCredit} onChange={setAllCredit} options={[{ key: 'yes', label: 'Yes' }, { key: 'no', label: 'No credit' }]} /></Field></div>
        {r.error && <Note tone="bad">{r.error}</Note>}
      </Sheet>
    </div>
  );
}

function StockHistory({ centreId = null }: { centreId?: number | null }) {
  const { data, look, office } = useService();
  const [q, setQ] = useState('');
  const [n, setN] = useState(80);
  const rows = data.stockAdjustmentLogs
    .filter((l) => (centreId == null ? true : l.serviceCentreId === centreId))
    .filter((l) => fuzzyMatch(q, look.spare.get(l.spareId)?.spareName, l.reason, l.locationType === 'ADMIN' ? 'office' : look.centre.get(l.serviceCentreId || 0)?.centreName))
    .sort((a, b) => b.createdAt - a.createdAt);
  return (
    <div>
      <Search value={q} onChange={setQ} placeholder="Spare, centre or reason" />
      <div className="mt-3">
        {rows.length ? (
          <List>{rows.slice(0, n).map((l) => <Row key={l.id} title={look.spare.get(l.spareId)?.spareName || 'Spare'} sub={`${office ? `${l.locationType === 'ADMIN' ? 'Office' : look.centre.get(l.serviceCentreId || 0)?.centreName || 'Centre'} · ` : ''}${l.reason} · ${dayTime(l.createdAt)}`} right={<span className={l.adjustmentQty < 0 ? 'text-[var(--bad)]' : 'text-[var(--ok)]'}>{l.adjustmentQty > 0 ? '+' : ''}{l.adjustmentQty}</span>} rightSub={`${l.stockType === 'USED' ? 'used' : 'new'}, now ${l.newQty}`} />)}</List>
        ) : <Empty title="No stock changes yet" />}
        {rows.length > n && <div className="mt-2"><Button tone="quiet" onClick={() => setN(n + 80)}>Show more</Button></div>}
      </div>
    </div>
  );
}


export function CentreSparesTab() {
  const { data, look, myCentre, act } = useService();
  const [asking, setAsking] = useState(false);
  const [returning, setReturning] = useState(false);
  const [show, setShow] = useState<'mine' | 'requests' | 'history'>('mine');
  const [q, setQ] = useState('');
  const r = useRun();
  const stock = data.spareStocks.filter((s) => s.locationType === 'SERVICE_CENTRE' && s.serviceCentreId === myCentre && (s.freshQty || s.usedQty))
    .map((s) => ({ s, spare: look.spare.get(s.spareId) }))
    .filter(({ spare }) => fuzzyMatch(q, spare?.spareName, spare?.spareCode))
    .sort((a, b) => (a.spare?.spareName || '').localeCompare(b.spare?.spareName || ''));
  const requests = data.spareRequests.filter((x) => x.serviceCentreId === myCentre).sort((a, b) => b.createdAt - a.createdAt);
  const returns = data.spareTransferLogs.filter((l) => l.transferType === 'CENTRE_USED_RETURN' && l.fromServiceCentreId === myCentre).sort((a, b) => b.createdAt - a.createdAt);
  return (
    <Page title="Spares">
      <div className="grid grid-cols-2 gap-2.5">
        <Button onClick={() => setAsking(true)}><IconPlus width={17} height={17} /> Ask for spares</Button>
        <Button tone="quiet" onClick={() => setReturning(true)}>Send used back</Button>
      </div>
      <Section title="On the way to you"><OnTheWay centreId={myCentre} /></Section>
      <div className="mt-5"><Chips value={show} onChange={setShow} options={[{ key: 'mine', label: 'My spares', count: stock.length }, { key: 'requests', label: 'My requests', count: requests.filter((x) => x.status === 'REQUESTED').length }, { key: 'history', label: 'History' }]} /></div>
      <div className="mt-3">
        {show === 'mine' && (
          <>
            <Search value={q} onChange={setQ} placeholder="Find a spare" />
            <div className="mt-3">{stock.length ? <List>{stock.map(({ s, spare }) => <Row key={s.spareId} title={spare?.spareName || 'Spare'} sub={spare?.spareCode} right={<Qty n={s.freshQty} />} rightSub={usedWords(s.usedQty)} />)}</List> : <Empty title="No spares here yet" sub="Ask the office for the spares you need." />}</div>
          </>
        )}
        {show === 'requests' && (requests.length ? (
          <>
            {r.error && <div className="mb-2"><Note tone="bad">{r.error}</Note></div>}
            <List>
              {requests.map((x) => (
                <Row key={x.id} title={`${look.spare.get(x.spareId)?.spareName || 'Spare'} × ${x.quantityRequested}`} sub={`${day(x.createdAt)}${x.adminRemarks ? ` · Office: ${x.adminRemarks}` : x.reason ? ` · ${x.reason}` : ''}`}
                  right={x.status === 'REQUESTED'
                    ? <button type="button" disabled={r.busy} onClick={() => { if (window.confirm('Delete this request?')) r.run(() => act(A.cancelRequest(x.id)), 'Request deleted.'); }} className="min-h-[36px] text-[13.5px] font-semibold text-[var(--bad)]">Delete</button>
                    : <Pill tone={x.status === 'FULFILLED' ? 'ok' : x.status === 'DISPATCHED' ? 'info' : 'mute'}>{REQUEST_WORD[x.status] || x.status}</Pill>} />
              ))}
            </List>
          </>
        ) : <Empty title="No requests yet" />)}
        {show === 'history' && (
          <>
            {returns.length > 0 && <div className="mb-4"><div className="s-eyebrow mb-2">Used spares sent back</div><List>{returns.map((l) => <Row key={l.id} title={`${look.spare.get(l.spareId)?.spareName || 'Spare'} × ${l.quantity}`} sub={`${day(l.createdAt)}${l.referenceNumber ? ` · ${l.referenceNumber}` : ''}`} right={<Pill tone={l.status === 'APPROVED' ? 'ok' : l.status === 'REJECTED' ? 'mute' : 'info'}>{l.status === 'APPROVED' ? 'Accepted' : l.status === 'REJECTED' ? 'Refused' : 'With the office'}</Pill>} />)}</List></div>}
            <StockHistory centreId={myCentre} />
          </>
        )}
      </div>
      <AskSparesSheet open={asking} centreId={myCentre} onClose={() => setAsking(false)} />
      <ReturnUsedSheet open={returning} onClose={() => setReturning(false)} />
    </Page>
  );
}

function ReturnUsedSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { data, me, myCentre, act, look } = useService();
  const [lines, setLines] = useState<{ spareId: number; quantity: number }[]>([]);
  const [courier, setCourier] = useState('');
  const [remarks, setRemarks] = useState('');
  const r = useRun();
  const have = (id: number) => A.usedAt(data, id, myCentre);
  const options = data.spareStocks.filter((s) => s.locationType === 'SERVICE_CENTRE' && s.serviceCentreId === myCentre && s.usedQty > 0 && !lines.some((l) => l.spareId === s.spareId))
    .map((s) => ({ value: s.spareId, label: look.spare.get(s.spareId)?.spareName || 'Spare', sub: `${s.usedQty} used` }))
    .sort((a, b) => a.label.localeCompare(b.label));
  const addAll = () => setLines(data.spareStocks.filter((s) => s.locationType === 'SERVICE_CENTRE' && s.serviceCentreId === myCentre && s.usedQty > 0).map((s) => ({ spareId: s.spareId, quantity: s.usedQty })));
  const save = () => {
    const real = lines.filter((l) => l.quantity > 0);
    if (!myCentre || !real.length) { r.setError('Add the used spares you are sending.'); return; }
    const over = real.find((l) => l.quantity > have(l.spareId));
    if (over) { r.setError(`You have only ${have(over.spareId)} used ${look.spare.get(over.spareId)?.spareName || 'of that spare'}.`); return; }
    const list = real.flatMap((l) => { const s = look.spare.get(l.spareId); return s ? A.returnUsed(data, me, myCentre, s, l.quantity, courier, remarks) : []; });
    const count = real.reduce((n, l) => n + l.quantity, 0);
    r.run(() => act(joinOffice(list, 'Send used spares back')), `${plural(count, 'used spare')} sent back. The office checks them.`, () => { setLines([]); setCourier(''); setRemarks(''); onClose(); });
  };
  return (
    <Sheet open={open} onClose={onClose} title="Send used spares back" footer={<div className="pb-1"><Button disabled={r.busy} onClick={save}>Send back{lines.length > 1 ? ` (${lines.length} spares)` : ''}</Button></div>}>
      <div className="mb-1.5 flex items-center justify-between">
        <span className="text-[13.5px] font-semibold text-[var(--text-2)]">Used spares</span>
        {options.length > 0 && <button type="button" onClick={addAll} className="min-h-[36px] text-[13.5px] font-semibold text-[var(--accent-text)]">Add all used</button>}
      </div>
      {lines.length > 0 && (
        <List>
          {lines.map((l, i) => (
            <div key={l.spareId} className="flex items-center gap-3 px-3.5 py-2.5">
              <div className="min-w-0 flex-1">
                <div className="break-words text-[14.5px] font-semibold">{look.spare.get(l.spareId)?.spareName || 'Spare'}</div>
                <div className="text-[12.5px] text-[var(--text-3)]">{have(l.spareId)} used on your list</div>
              </div>
              <Stepper value={l.quantity} min={0} max={have(l.spareId)} onChange={(q) => setLines(q === 0 ? lines.filter((_, j) => j !== i) : lines.map((x, j) => (j === i ? { ...x, quantity: q } : x)))} />
            </div>
          ))}
        </List>
      )}
      <div className={`mb-4 ${lines.length ? 'mt-2' : ''}`}><Pick<number> label="Add a used spare" value={null} placeholder="+ Add a used spare" onChange={(v) => setLines([...lines, { spareId: v, quantity: 1 }])} options={options} empty={lines.length ? 'All your used spares are added.' : 'You have no used spares on your list.'} /></div>
      <Field label="Courier / docket"><Input value={courier} onChange={(e) => setCourier(e.target.value)} /></Field>
      <Field label="Note"><TextArea value={remarks} onChange={(e) => setRemarks(e.target.value)} /></Field>
      {r.error && <Note tone="bad">{r.error}</Note>}
    </Sheet>
  );
}

export { SendSparesSheet, OnTheWay, StockHistory, LinkText };
