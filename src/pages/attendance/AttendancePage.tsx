import { useApp } from '../../app/store';
import React, { useEffect, useMemo, useState } from 'react';
import { getToken } from '../../data/repositories/iamRepo';
import { cloudCsrfHeader } from '../../lib/cloudCsrfHeader';
import { inr, type Row } from '../expenses/api';
import { Hero, Fact, Card, Btn, Seg, Empty, Spinner, Pill, Note, Foot } from '../expenses/look';
import { Drawer, Dialog, Toasts, toast } from '../priceBook/ui';
import { useFirmButtons, useCompany, firmTag } from '../../app/company';
import { exportMultiSheetXlsx } from '../../utils/xlsxExport';
import SalesTours from './SalesTours';

async function call(path: string, init?: RequestInit) {
  const token = getToken();
  const res = await fetch(`/api${path}`, { ...init, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}), ...cloudCsrfHeader() } });
  const body = await res.json().catch(() => ({}));
  if (!res.ok || body.ok === false) throw new Error(body.error || (res.status === 403 ? 'Only the office (Admin or Accountant) can open Attendance.' : 'Request failed'));
  return body;
}
const post = (path: string, body: unknown) => call(path, { method: 'POST', body: JSON.stringify(body) });

type Tab = 'day' | 'month' | 'tours' | 'staff' | 'rules';
type Kind = 'all' | 'office' | 'sales' | 'dispatch';
const KIND_LABEL: Record<string, string> = { office: 'Office / accounts', sales: 'Sales staff', dispatch: 'Dispatch / godown' };
const MARKS: { code: string; short: string; label: string; tone: string }[] = [
  { code: 'P', short: 'P', label: 'Present', tone: 'var(--ok)' },
  { code: 'T', short: 'Tour', label: 'On tour / field', tone: 'var(--accent-text)' },
  { code: 'H', short: '½', label: 'Half day', tone: 'var(--warn)' },
  { code: 'L', short: 'Leave', label: 'Leave', tone: 'var(--warn)' },
  { code: 'A', short: 'A', label: 'Absent', tone: 'var(--bad)' },
  { code: 'WO', short: 'Off', label: 'Weekly off', tone: 'var(--text-3)' },
];
const markTone = (c: string) => MARKS.find((m) => m.code === c)?.tone || (c === 'HO' ? 'var(--text-3)' : c === '?' ? 'var(--bad)' : 'var(--text-3)');
const todayIso = () => new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10);
const monthName = (m: string) => new Date(`${m}-01T00:00:00Z`).toLocaleDateString('en-IN', { month: 'long', year: 'numeric', timeZone: 'UTC' });
const dayName = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'short', timeZone: 'UTC' });
const shiftMonth = (m: string, n: number) => { const [y, mo] = m.split('-').map(Number); const d = new Date(Date.UTC(y, mo - 1 + n, 1)); return d.toISOString().slice(0, 7); };
const shiftDay = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 864e5).toISOString().slice(0, 10);

export default function AttendancePage() {
  const [tab, setTab] = useState<Tab>('day');
  const [date, setDate] = useState(todayIso());
  const [month, setMonth] = useState(todayIso().slice(0, 7));
  const viewMonth = tab === 'day' ? date.slice(0, 7) : month;
  const [data, setData] = useState<Row | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [kind, setKind] = useState<Kind>('all');

  const load = async (m = viewMonth) => {
    setBusy(true); setError('');
    try { setData(await call(`/attendance/month?month=${m}`)); }
    catch (e: any) { setError(e.message); }
    finally { setBusy(false); }
  };
  useEffect(() => { load(viewMonth); }, [viewMonth]); // eslint-disable-line react-hooks/exhaustive-deps

  const people: Row[] = data?.people || [];
  const shown = people.filter((p) => kind === 'all' || p.staff.kind === kind);
  const counts = useMemo(() => ({ office: people.filter((p) => p.staff.kind === 'office').length, sales: people.filter((p) => p.staff.kind === 'sales').length, dispatch: people.filter((p) => p.staff.kind === 'dispatch').length }), [people]);

  const facts = data ? (
    <>
      <Fact value={people.filter((p) => p.staff.active).length} label="Staff" />
      {data.seePay && data.totals && <Fact value={inr(data.totals.totalExpense)} label={`${monthName(viewMonth)} so far`} />}
      {!data.rulesConfirmed && <Fact value="Assumed" label="Pay rules" tone="warn" title="The owner has not confirmed the pay rules yet (Rules tab)." />}
    </>
  ) : null;

  return (
    <div className="pb" style={{ display: 'grid', gap: 16, gridTemplateColumns: 'minmax(0, 1fr)' }}>
      <Toasts />
      <Hero<Tab>
        eyebrow="Expenses & Service Cost"
        title="Staff Attendance"
        sub="Mark office, sales and dispatch staff each day. The month turns into salary payable, tour DA and an Excel by expense head."
        facts={facts}
        tabs={[{ key: 'day', label: 'Mark a day' }, { key: 'month', label: 'Month & Excel' }, { key: 'tours', label: 'Salesman tours' }, { key: 'staff', label: 'Staff', count: people.length }, { key: 'rules', label: 'Pay rules' }]}
        tab={tab} onTab={setTab}
      />
      {error && <Note tone="bad">{error}</Note>}
      {(tab === 'day' || tab === 'month') && people.length > 1 && (
        <Seg<Kind> value={kind} onChange={setKind} options={[{ key: 'all', label: `Everyone (${people.length})` }, { key: 'office', label: `Office (${counts.office})` }, { key: 'sales', label: `Sales (${counts.sales})` }, { key: 'dispatch', label: `Dispatch (${counts.dispatch})` }]} />
      )}
      {!data && busy && <Spinner />}
      {data && tab === 'day' && <DayTab date={date} setDate={setDate} data={data} people={shown} reload={() => load()} goStaff={() => setTab('staff')} />}
      {data && tab === 'month' && <MonthTab month={month} setMonth={setMonth} data={data} people={shown} reload={() => load()} busy={busy} />}
      {tab === 'tours' && <SalesTours call={call} goStaff={() => setTab('staff')} />}
      {data && tab === 'staff' && <StaffTab seePay={!!data.seePay} reload={() => load()} />}
      {data && tab === 'rules' && <RulesTab month={viewMonth} data={data} reload={() => load()} />}
    </div>
  );
}

function DayTab({ date, setDate, data, people, reload, goStaff }: { date: string; setDate: (d: string) => void; data: Row; people: Row[]; reload: () => void; goStaff: () => void }) {
  const [edits, setEdits] = useState<Record<number, Row>>({});
  const [saving, setSaving] = useState(false);
  useEffect(() => { setEdits({}); }, [date, data]);
  const holiday = (data.holidays || []).find((h: Row) => h.date === date);
  const isOff = (data.rules?.weeklyOff || [0]).includes(new Date(`${date}T00:00:00Z`).getUTCDay());
  const current = (p: Row) => {
    const e = edits[p.staff.id];
    const m = p.marks.find((x: Row) => x.date === date) || null;
    return { status: e?.status ?? m?.status ?? '', inTime: e?.inTime ?? m?.inTime ?? '', outTime: e?.outTime ?? m?.outTime ?? '', note: e?.note ?? m?.note ?? '', saved: m };
  };
  const set = (p: Row, patch: Row) => setEdits((x) => ({ ...x, [p.staff.id]: { ...current(p), ...x[p.staff.id], ...patch } }));
  const active = people.filter((p) => {
    const s = p.staff;
    return (s.active || p.marks.some((m: Row) => m.date === date)) && (!s.joinDate || s.joinDate <= date) && (!s.leaveDate || s.leaveDate >= date);
  });
  const dirty = Object.keys(edits).length;
  const unmarked = active.filter((p) => !current(p).status).length;
  const save = async () => {
    setSaving(true);
    try {
      const marks = Object.entries(edits).map(([id, e]) => ({ staffId: Number(id), date, status: e.status, inTime: e.inTime, outTime: e.outTime, note: e.note }));
      const r = await post('/attendance/marks', { marks });
      toast(`Saved ${r.saved} mark${r.saved === 1 ? '' : 's'}${r.cleared ? `, cleared ${r.cleared}` : ''}.`);
      reload();
    } catch (e: any) { toast(e.message, 'bad'); }
    finally { setSaving(false); }
  };
  if (!data.people.length) return <Empty title="No staff on the list yet" sub="Add them once from the Tally salary ledgers: names, company and salary come filled in." action={<Btn tone="primary" onClick={goStaff}>Add staff</Btn>} />;
  return (
    <Card
      title={dayName(date)}
      sub={holiday ? `Holiday: ${holiday.name}` : isOff ? 'Weekly off. Mark only those who worked.' : unmarked ? `${unmarked} not marked yet` : 'Everyone marked'}
      right={(
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
          <Btn small onClick={() => setDate(shiftDay(date, -1))}>‹ Day before</Btn>
          <input type="date" className="pb-input" style={{ width: 150 }} value={date} max={todayIso()} onChange={(e) => e.target.value && setDate(e.target.value)} />
          <Btn small onClick={() => setDate(shiftDay(date, 1))} disabled={date >= todayIso()}>Next day ›</Btn>
        </div>
      )}
    >
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', padding: '0 16px 10px' }}>
        <Btn small onClick={() => active.forEach((p) => { if (!current(p).status) set(p, { status: 'P' }); })} disabled={!unmarked}>Mark the rest present</Btn>
        <Btn small onClick={() => active.forEach((p) => { if (!current(p).status && p.staff.kind === 'sales') set(p, { status: 'T' }); })}>Sales staff not marked → on tour</Btn>
        <div style={{ flex: 1 }} />
        <Btn tone="primary" onClick={save} disabled={!dirty || saving}>{saving ? 'Saving…' : dirty ? `Save ${dirty} change${dirty === 1 ? '' : 's'}` : 'Saved'}</Btn>
      </div>
      <div style={{ overflowX: 'auto' }}>
        <table className="pb-table">
          <thead><tr><th>Name</th><th>Mark</th><th>In</th><th>Out</th><th>Note</th></tr></thead>
          <tbody>
            {active.map((p) => {
              const c = current(p);
              const changed = !!edits[p.staff.id];
              return (
                <tr key={p.staff.id} style={changed ? { background: 'var(--accent-soft, rgba(0,0,0,0.03))' } : undefined}>
                  <td style={{ minWidth: 140 }}><b>{p.staff.name}</b><div className="dim" style={{ fontSize: 'var(--t-tiny)' }}>{KIND_LABEL[p.staff.kind]}{p.staff.company ? ` · ${p.staff.company}` : ''}</div></td>
                  <td>
                    <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
                      {MARKS.map((m) => (
                        <button key={m.code} type="button" title={m.label} onClick={() => set(p, { status: c.status === m.code ? '' : m.code })}
                          className="pb-btn pb-btn-sm"
                          style={{ minWidth: 40, fontWeight: 700, borderColor: c.status === m.code ? m.tone : undefined, background: c.status === m.code ? m.tone : undefined, color: c.status === m.code ? '#fff' : undefined }}>
                          {m.short}
                        </button>
                      ))}
                    </div>
                  </td>
                  <td><input type="time" className="pb-input" style={{ width: 104 }} value={c.inTime} onChange={(e) => set(p, { inTime: e.target.value, status: c.status || 'P' })} /></td>
                  <td><input type="time" className="pb-input" style={{ width: 104 }} value={c.outTime} onChange={(e) => set(p, { outTime: e.target.value })} /></td>
                  <td><input className="pb-input" style={{ width: 160 }} value={c.note} placeholder={p.staff.kind === 'sales' ? 'e.g. Alwar route' : ''} onChange={(e) => set(p, { note: e.target.value })} /></td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <Foot>P present · Tour = out on field / tour (earns the tour DA) · ½ half day · Leave · A absent · Off weekly off. Tap a mark again to clear it. In-time is optional; it gives late marks when the rules set an office start time.</Foot>
    </Card>
  );
}

function MonthTab({ month, setMonth, data, people, reload, busy }: { month: string; setMonth: (m: string) => void; data: Row; people: Row[]; reload: () => void; busy: boolean }) {
  const [cell, setCell] = useState<{ p: Row; date: string } | null>(null);
  const days: string[] = people[0]?.summary.days.map((d: Row) => d.date) || [];
  const seePay = !!data.seePay;
  const unmarkedTotal = people.reduce((n, p) => n + (p.summary.counts.unmarked || 0), 0);
  const excel = () => {
    if (!data.workbook) return;
    const kindFilter = new Set(people.map((p) => p.staff.name));
    const sheets = data.workbook.map((s: Row) => ({
      ...s,
      title: `Avatar — Attendance & staff expenses — ${monthName(month)}${data.rulesConfirmed ? '' : ' (pay rules assumed, not yet confirmed)'}`,
      rows: s.name === 'Salary & expenses' || s.name === 'Day grid' ? s.rows.filter((r: Row) => r.__bold || kindFilter.has(r.name)) : s.rows,
    }));
    exportMultiSheetXlsx(`Attendance expenses ${month}`, sheets);
  };
  const setMark = async (status: string) => {
    if (!cell) return;
    try { await post('/attendance/marks', { marks: [{ staffId: cell.p.staff.id, date: cell.date, status }] }); setCell(null); reload(); }
    catch (e: any) { toast(e.message, 'bad'); }
  };
  return (
    <>
      <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
        <Btn small onClick={() => setMonth(shiftMonth(month, -1))}>‹</Btn>
        <input type="month" className="pb-input" style={{ width: 160 }} value={month} onChange={(e) => e.target.value && setMonth(e.target.value)} />
        <Btn small onClick={() => setMonth(shiftMonth(month, 1))} disabled={month >= todayIso().slice(0, 7)}>›</Btn>
        {busy && <span className="pb-spin" />}
        <div style={{ flex: 1 }} />
        {seePay ? <Btn tone="primary" onClick={excel} disabled={!people.length}>Download Excel (expenses)</Btn>
          : <Pill tone="mute" title="The owner can allow the office to see pay on the Pay rules tab.">Pay figures: owner only</Pill>}
      </div>
      {!data.rulesConfirmed && <Note tone="warn"><b>Pay rules are assumed</b> until the owner confirms them on the Pay rules tab: Sundays paid, per-day pay = monthly ÷ days in the month, no paid leave, days nobody marked counted as present.</Note>}
      {unmarkedTotal > 0 && <Note tone="warn"><b>{unmarkedTotal} working day{unmarkedTotal === 1 ? '' : 's'} not marked</b> this month (red ?). They count as {data.rules?.unmarkedAs === 'absent' ? 'absent' : 'present'} until marked. Tap a ? to mark it.</Note>}
      {seePay && data.totals && (
        <div style={{ display: 'grid', gap: 12, gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))' }}>
          {[['Salary payable', data.totals.salaryPayable], ['Deductions', data.totals.deduction], ['Tour DA', data.totals.da], ['Conveyance', data.totals.conveyance], ['Total expense', data.totals.totalExpense]].map(([l, v]) => (
            <div key={l as string} className="pb-card" style={{ padding: '12px 16px' }}><div className="pb-eyebrow">{l}</div><div className="pb-num" style={{ fontSize: 22, fontWeight: 800 }}>{inr(v)}</div></div>
          ))}
        </div>
      )}
      <Card title={`${monthName(month)}: summary`} sub={seePay ? 'Days marked turn into pay with the rules. The Excel has the same figures, the expense heads and the day grid.' : 'Days per person. Pay figures are for the owner.'}>
        <div style={{ overflowX: 'auto' }}>
          <table className="pb-table">
            <thead><tr>
              <th>Name</th><th>Present</th><th>Tour</th><th>½</th><th>Leave</th><th>Absent</th><th>Off</th><th>Not marked</th><th>Paid days</th>
              {seePay && <><th>Monthly</th><th>Deduction</th><th>Salary payable</th><th>Tour DA</th><th>Total</th></>}
            </tr></thead>
            <tbody>
              {people.map((p) => { const s = p.summary; return (
                <tr key={p.staff.id}>
                  <td style={{ minWidth: 150 }}><b>{p.staff.name}</b><div className="dim" style={{ fontSize: 'var(--t-tiny)' }}>{KIND_LABEL[p.staff.kind]}{p.staff.company ? ` · ${p.staff.company}` : ''}</div></td>
                  <td className="pb-num">{s.counts.P}</td><td className="pb-num">{s.counts.T}</td><td className="pb-num">{s.counts.H}</td><td className="pb-num">{s.counts.L}</td>
                  <td className="pb-num" style={{ color: s.counts.A ? 'var(--bad)' : undefined }}>{s.counts.A}</td>
                  <td className="pb-num">{s.counts.WO + s.counts.HO}</td>
                  <td className="pb-num" style={{ color: s.counts.unmarked ? 'var(--bad)' : undefined }}>{s.counts.unmarked}</td>
                  <td className="pb-num"><b>{s.paidDays}</b>/{s.countedDays}</td>
                  {seePay && <>
                    <td className="pb-num">{p.staff.monthlySalary ? inr(p.staff.monthlySalary) : <Pill tone="warn">Not set</Pill>}</td>
                    <td className="pb-num" style={{ color: s.deduction ? 'var(--bad)' : undefined }}>{s.deduction ? `−${inr(s.deduction)}` : '—'}</td>
                    <td className="pb-num"><b>{inr(s.salaryPayable)}</b></td>
                    <td className="pb-num">{s.da ? inr(s.da) : '—'}</td>
                    <td className="pb-num"><b>{inr(s.totalExpense)}</b></td>
                  </>}
                </tr>
              ); })}
            </tbody>
          </table>
        </div>
      </Card>
      <Card title="Day grid" sub="Tap a day to change it. Grey = filled in by itself (Sunday or holiday).">
        <div style={{ overflowX: 'auto' }}>
          <table className="pb-table" style={{ fontSize: 'var(--t-tiny)' }}>
            <thead><tr><th>Name</th>{days.map((d) => <th key={d} style={{ padding: '4px 2px', textAlign: 'center' }}>{Number(d.slice(8))}<div className="dim">{'SMTWTFS'[new Date(`${d}T00:00:00Z`).getUTCDay()]}</div></th>)}</tr></thead>
            <tbody>
              {people.map((p) => (
                <tr key={p.staff.id}>
                  <td style={{ whiteSpace: 'nowrap' }}>{p.staff.name}</td>
                  {p.summary.days.map((d: Row) => (
                    <td key={d.date} style={{ padding: 0, textAlign: 'center' }}>
                      {d.code === '-' || d.code === '' ? <span className="dim">{d.code === '-' ? '–' : ''}</span> : (
                        <button type="button" onClick={() => setCell({ p, date: d.date })} title={`${p.staff.name}, ${dayName(d.date)}`}
                          style={{ border: 0, background: 'transparent', cursor: 'pointer', padding: '4px 3px', fontWeight: d.auto ? 400 : 700, color: markTone(d.code), opacity: d.auto && d.code !== '?' ? 0.6 : 1, minWidth: 24 }}>
                          {d.code === 'H' ? '½' : d.code}
                        </button>
                      )}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
      {cell && (
        <Dialog title={`${cell.p.staff.name} — ${dayName(cell.date)}`} onClose={() => setCell(null)}>
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            {MARKS.map((m) => <Btn key={m.code} onClick={() => setMark(m.code)}>{m.label}</Btn>)}
            <Btn tone="ghost" onClick={() => setMark('')}>Clear</Btn>
          </div>
        </Dialog>
      )}
    </>
  );
}

const BLANK: Row = { name: '', kind: 'office', company: '', monthlySalary: '', daPerTourDay: '', conveyancePerDay: '', salaryLedger: '', tourLedger: '', joinDate: '', leaveDate: '', mobile: '', note: '', active: true };

function StaffTab({ seePay, reload }: { seePay: boolean; reload: () => void }) {
  const [list, setList] = useState<Row[] | null>(null);
  const firms = useFirmButtons().filter((f) => f.key !== 'all');
  const every = useCompany((s) => s.firms);
  const chosen = useApp((s) => s.firm);
  // The company chosen at the top; with All Firms chosen it starts empty and asks. One company needs no choice.
  const startFirm = firms.length ? firms.find((f) => f.key === firmTag(chosen))?.key || '' : every.find((f) => !f.hidden)?.key || '';
  const [edit, setEdit] = useState<Row | null>(null);
  const [fromTally, setFromTally] = useState(false);
  const [showOld, setShowOld] = useState(false);
  const load = async () => { try { setList((await call('/attendance/staff')).staff); } catch (e: any) { toast(e.message, 'bad'); } };
  useEffect(() => { load(); }, []);
  const save = async () => {
    if (edit && !edit.id && firms.length && !edit.company) { toast('Pick the company first.', 'bad'); return; }
    try { await post('/attendance/staff', edit); toast(`${edit?.name} saved.`); setEdit(null); load(); reload(); }
    catch (e: any) { toast(e.message, 'bad'); }
  };
  if (!list) return <Spinner />;
  const rows = list.filter((s) => showOld || s.active);
  return (
    <>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <Btn tone="primary" onClick={() => setFromTally(true)}>Add from Tally salary ledgers</Btn>
        <Btn onClick={() => setEdit({ ...BLANK, company: startFirm })}>Add one person</Btn>
        <div style={{ flex: 1 }} />
        {list.some((s) => !s.active) && <Btn small tone="ghost" onClick={() => setShowOld(!showOld)}>{showOld ? 'Hide' : 'Show'} people who left</Btn>}
      </div>
      {!rows.length ? <Empty title="No staff yet" sub="Add from Tally: every ledger under Sales / Accounts / Dispatch Staff Salary, with the salary paid in a usual month." />
        : (
          <Card title="Staff list" sub={seePay ? 'Salary and DA are what the Excel uses. Tap a row to change it.' : 'Tap a row to change name, type or dates. Pay is set by the owner.'}>
            <div style={{ overflowX: 'auto' }}>
              <table className="pb-table">
                <thead><tr><th>Name</th><th>Type</th><th>Company</th>{seePay && <><th>Monthly salary</th><th>DA / tour day</th></>}<th>Tally salary ledger</th><th>Tour ledger</th><th /></tr></thead>
                <tbody>
                  {rows.map((s) => (
                    <tr key={s.id} onClick={() => setEdit({ ...s })} style={{ cursor: 'pointer', opacity: s.active ? 1 : 0.5 }}>
                      <td><b>{s.name}</b>{!s.active && <> <Pill tone="mute">Left</Pill></>}</td>
                      <td>{KIND_LABEL[s.kind]}</td><td>{s.company}</td>
                      {seePay && <><td className="pb-num">{s.monthlySalary ? inr(s.monthlySalary) : <Pill tone="warn">Not set</Pill>}</td><td className="pb-num">{s.daPerTourDay ? inr(s.daPerTourDay) : s.kind === 'sales' ? <Pill tone="warn">Not set</Pill> : '—'}</td></>}
                      <td className="dim">{s.salaryLedger || '—'}</td><td className="dim">{s.tourLedger || '—'}</td>
                      <td><Btn small>Edit</Btn></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        )}
      {edit && (
        <Drawer title={edit.id ? `Edit ${edit.name}` : 'Add a person'} onClose={() => setEdit(null)} footer={<><Btn onClick={() => setEdit(null)}>Cancel</Btn><Btn tone="primary" onClick={save}>Save</Btn></>}>
          <div style={{ display: 'grid', gap: 10 }}>
            <Field label="Name"><input className="pb-input" value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} /></Field>
            <Field label="Staff type"><Seg value={edit.kind} onChange={(k) => setEdit({ ...edit, kind: k })} options={[{ key: 'office', label: 'Office' }, { key: 'sales', label: 'Sales' }, { key: 'dispatch', label: 'Dispatch' }]} /></Field>
            {firms.length > 0 && <Field label="Company"><Seg value={edit.company || ''} onChange={(c) => setEdit({ ...edit, company: c })} options={firms} /></Field>}
            {seePay && <>
              <Field label="Monthly salary (₹)"><input className="pb-input" inputMode="decimal" value={edit.monthlySalary} onChange={(e) => setEdit({ ...edit, monthlySalary: e.target.value })} /></Field>
              <Field label="DA per tour / field day (₹)" hint="Paid for each day marked Tour."><input className="pb-input" inputMode="decimal" value={edit.daPerTourDay} onChange={(e) => setEdit({ ...edit, daPerTourDay: e.target.value })} /></Field>
              <Field label="Local conveyance per present day (₹)" hint="Leave 0 if none."><input className="pb-input" inputMode="decimal" value={edit.conveyancePerDay} onChange={(e) => setEdit({ ...edit, conveyancePerDay: e.target.value })} /></Field>
            </>}
            <Field label="Tally salary ledger"><input className="pb-input" value={edit.salaryLedger} onChange={(e) => setEdit({ ...edit, salaryLedger: e.target.value })} /></Field>
            <Field label="Tally tour ledger"><input className="pb-input" value={edit.tourLedger} onChange={(e) => setEdit({ ...edit, tourLedger: e.target.value })} /></Field>
            <Field label="Joined on" hint="Days before it are not paid."><input type="date" className="pb-input" value={edit.joinDate} onChange={(e) => setEdit({ ...edit, joinDate: e.target.value })} /></Field>
            <Field label="Left on" hint="Days after it are not paid."><input type="date" className="pb-input" value={edit.leaveDate} onChange={(e) => setEdit({ ...edit, leaveDate: e.target.value })} /></Field>
            <Field label="Mobile"><input className="pb-input" value={edit.mobile} onChange={(e) => setEdit({ ...edit, mobile: e.target.value })} /></Field>
            <label style={{ display: 'flex', gap: 8, alignItems: 'center' }}><input type="checkbox" checked={edit.active !== false} onChange={(e) => setEdit({ ...edit, active: e.target.checked })} /> Still working here</label>
          </div>
        </Drawer>
      )}
      {fromTally && <FromTally seePay={seePay} onClose={() => setFromTally(false)} onDone={() => { setFromTally(false); load(); reload(); }} />}
    </>
  );
}

function Field({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return <label style={{ display: 'grid', gap: 4 }}><span style={{ fontSize: 'var(--t-small)', fontWeight: 600 }}>{label}</span>{children}{hint && <span className="dim" style={{ fontSize: 'var(--t-tiny)' }}>{hint}</span>}</label>;
}

function FromTally({ seePay, onClose, onDone }: { seePay: boolean; onClose: () => void; onDone: () => void }) {
  const [res, setRes] = useState<Row | null>(null);
  const [pick, setPick] = useState<Record<string, boolean>>({});
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    call('/attendance/from-tally').then((r) => {
      setRes(r);
      const p: Record<string, boolean> = {};
      for (const x of r.people) if (!x.onList && x.paidRecently) p[x.salaryLedger + x.company] = true;
      setPick(p);
    }).catch((e) => { toast(e.message, 'bad'); onClose(); });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const add = async () => {
    setBusy(true);
    try {
      const people = res!.people.filter((x: Row) => pick[x.salaryLedger + x.company]).map((x: Row) => ({
        name: x.name, kind: x.kind, company: x.company, salaryLedger: x.salaryLedger, tourLedger: x.tourLedger,
        monthlySalary: x.monthlySalary, daPerTourDay: 0,
      }));
      const r = await post('/attendance/staff/add-many', { people });
      toast(`Added ${r.added.length}${r.skipped.length ? `; ${r.skipped.length} already on the list` : ''}. Set the DA per tour day for sales staff.`);
      onDone();
    } catch (e: any) { toast(e.message, 'bad'); }
    finally { setBusy(false); }
  };
  const n = Object.values(pick).filter(Boolean).length;
  return (
    <Drawer title="Add staff from Tally" sub={res ? `From ${res.books.join(' + ')}: ledgers under Sales / Accounts / Dispatch Staff Salary` : 'Reading the books…'} width={760} onClose={onClose}
      footer={<><Btn onClick={onClose}>Cancel</Btn><Btn tone="primary" onClick={add} disabled={!n || busy}>{busy ? 'Adding…' : `Add ${n}`}</Btn></>}>
      {!res ? <Spinner label="Reading the salary ledgers…" /> : !res.books.length ? <Empty title="No current Tally books on this server" sub="The list fills from the synced Tally books. Add people one by one meanwhile." /> : (
        <>
          <p className="dim" style={{ fontSize: 'var(--t-small)', marginTop: 0 }}>Ticked: paid in the last 3 months and not on the list yet. {seePay && 'Suggested salary = a usual month paid to the ledger (small advances left out). Check it before you rely on the Excel.'}</p>
          <table className="pb-table">
            <thead><tr><th /><th>Name</th><th>Type</th><th>Co.</th>{seePay && <><th>Paid {res.people[0]?.months?.map((m: string) => m.slice(5)).join(' / ')}</th><th>Suggested salary</th><th>Tour paid / month</th></>}</tr></thead>
            <tbody>
              {res.people.map((x: Row) => {
                const k = x.salaryLedger + x.company;
                return (
                  <tr key={k} style={{ opacity: x.onList ? 0.45 : 1 }}>
                    <td><input type="checkbox" disabled={x.onList} checked={!!pick[k]} onChange={(e) => setPick({ ...pick, [k]: e.target.checked })} /></td>
                    <td><b>{x.name}</b><div className="dim" style={{ fontSize: 'var(--t-tiny)' }}>{x.salaryLedger}{x.onList ? ' · on the list' : ''}</div></td>
                    <td>{KIND_LABEL[x.kind]?.split(' ')[0]}</td><td>{x.company}</td>
                    {seePay && <>
                      <td className="pb-num dim" style={{ whiteSpace: 'nowrap' }}>{x.salaryPaid.map((v: number) => (v ? Math.round(v / 100) / 10 + 'k' : '–')).join(' / ')}</td>
                      <td className="pb-num"><b>{x.monthlySalary ? inr(x.monthlySalary) : '—'}</b></td>
                      <td className="pb-num">{x.tourMonthly ? inr(x.tourMonthly) : '—'}<div className="dim" style={{ fontSize: 'var(--t-tiny)' }}>{x.tourLedger}</div></td>
                    </>}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </>
      )}
    </Drawer>
  );
}

function RulesTab({ month, data, reload }: { month: string; data: Row; reload: () => void }) {
  const [r, setR] = useState<Row>({ ...data.rules });
  const [hol, setHol] = useState({ date: '', name: '' });
  const isAdmin = !!data.isAdmin;
  useEffect(() => { setR({ ...data.rules }); }, [data.rules]);
  const save = async (confirmed?: boolean) => {
    try { await post('/attendance/rules', { ...r, ...(confirmed !== undefined ? { confirmed } : {}) }); toast('Rules saved.'); reload(); }
    catch (e: any) { toast(e.message, 'bad'); }
  };
  const addHoliday = async (remove = false, date = hol.date) => {
    try { await post('/attendance/holiday', { date, name: hol.name, remove }); setHol({ date: '', name: '' }); reload(); }
    catch (e: any) { toast(e.message, 'bad'); }
  };
  return (
    <>
      <Card title="How days turn into pay" sub={data.rulesConfirmed ? 'Confirmed by the owner.' : 'Assumed — the owner has not confirmed these yet.'} pad
        right={data.rulesConfirmed ? <Pill tone="ok">Confirmed</Pill> : <Pill tone="warn">Assumed</Pill>}>
        <div style={{ display: 'grid', gap: 12, maxWidth: 620 }}>
          <Field label="Per-day pay" hint="Used for deductions (absent, unpaid leave, half days).">
            <Seg value={String(r.dayBasis)} onChange={(v) => setR({ ...r, dayBasis: v })} options={[{ key: 'calendar', label: 'Monthly ÷ days in month' }, { key: '26', label: 'Monthly ÷ 26' }, { key: '30', label: 'Monthly ÷ 30' }]} />
          </Field>
          <Field label="Sundays (weekly off)"><Seg value={r.sundayPaid ? 'yes' : 'no'} onChange={(v) => setR({ ...r, sundayPaid: v === 'yes' })} options={[{ key: 'yes', label: 'Paid' }, { key: 'no', label: 'Not paid' }]} /></Field>
          <Field label="A working day nobody marked"><Seg value={r.unmarkedAs} onChange={(v) => setR({ ...r, unmarkedAs: v })} options={[{ key: 'present', label: 'Count as present' }, { key: 'absent', label: 'Count as absent' }]} /></Field>
          <Field label="Paid leave days a month" hint="Leave beyond this is cut like an absence."><input className="pb-input" style={{ width: 90 }} inputMode="decimal" value={r.paidLeavePerMonth} onChange={(e) => setR({ ...r, paidLeavePerMonth: e.target.value })} /></Field>
          <Field label="A half day counts as" hint="0.5 = half a day's pay."><input className="pb-input" style={{ width: 90 }} inputMode="decimal" value={r.halfDayValue} onChange={(e) => setR({ ...r, halfDayValue: e.target.value })} /></Field>
          <Field label="Office start time (late marks)" hint="Leave empty for no late marks."><input type="time" className="pb-input" style={{ width: 120 }} value={r.officeStart} onChange={(e) => setR({ ...r, officeStart: e.target.value })} /></Field>
          <Field label="Late marks that cut half a day" hint="0 = late marks never cut pay."><input className="pb-input" style={{ width: 90 }} inputMode="numeric" value={r.lateMarksPerHalfDay} onChange={(e) => setR({ ...r, lateMarksPerHalfDay: e.target.value })} /></Field>
          {isAdmin && <label style={{ display: 'flex', gap: 8, alignItems: 'center' }}><input type="checkbox" checked={!!r.accountantsSeePay} onChange={(e) => setR({ ...r, accountantsSeePay: e.target.checked })} /> Office (Accountant logins) can see salaries and download the expense Excel</label>}
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <Btn tone="primary" onClick={() => save()}>Save rules</Btn>
            {!data.rulesConfirmed && <Btn onClick={() => save(true)}>Save and mark confirmed</Btn>}
          </div>
          <span className="dim" style={{ fontSize: 'var(--t-tiny)' }}>Only the owner (Admin) can change the rules.</span>
        </div>
      </Card>
      <Card title={`Holidays in ${monthName(month)}`} sub="A holiday is a paid day off for everyone; it fills itself in." pad>
        <div style={{ display: 'grid', gap: 8, maxWidth: 520 }}>
          {(data.holidays || []).map((h: Row) => (
            <div key={h.date} style={{ display: 'flex', gap: 8, alignItems: 'center' }}><b>{dayName(h.date)}</b><span>{h.name}</span><div style={{ flex: 1 }} /><Btn small tone="ghost" onClick={() => addHoliday(true, h.date)}>Remove</Btn></div>
          ))}
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <input type="date" className="pb-input" style={{ width: 150 }} value={hol.date} onChange={(e) => setHol({ ...hol, date: e.target.value })} />
            <input className="pb-input" style={{ width: 180 }} placeholder="e.g. Holi" value={hol.name} onChange={(e) => setHol({ ...hol, name: e.target.value })} />
            <Btn onClick={() => addHoliday()} disabled={!hol.date}>Add holiday</Btn>
          </div>
        </div>
      </Card>
    </>
  );
}
