import React, { useEffect, useMemo, useState } from 'react';
import { inr, type Row } from '../expenses/api';
import { Card, Btn, Empty, Spinner, Pill, Note, Seg } from '../expenses/look';
import { Drawer, toast } from '../priceBook/ui';
import { exportMultiSheetXlsx } from '../../utils/xlsxExport';

type Call = (path: string, init?: RequestInit) => Promise<any>;
const todayIso = () => new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10);
const monthName = (m: string) => new Date(`${m}-01T00:00:00Z`).toLocaleDateString('en-IN', { month: 'long', year: 'numeric', timeZone: 'UTC' });
const shiftMonth = (m: string, n: number) => { const [y, mo] = m.split('-').map(Number); return new Date(Date.UTC(y, mo - 1 + n, 1)).toISOString().slice(0, 7); };
const SOURCE: Record<string, string> = { office: 'Office', visits: 'From shop visits', holiday: 'Holiday', 'weekly off': 'Weekly off', sheet: 'From the old sheet' };

export default function SalesTours({ call, goStaff }: { call: Call; goStaff: () => void }) {
  const post = (path: string, body: unknown) => call(path, { method: 'POST', body: JSON.stringify(body) });
  const [month, setMonth] = useState(todayIso().slice(0, 7));
  const [data, setData] = useState<Row | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [who, setWho] = useState<number | null>(null);
  const [edits, setEdits] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [fares, setFares] = useState<Row[] | null>(null);

  const load = async () => {
    setBusy(true); setError('');
    try { const d = await call(`/attendance/tours?month=${month}`); setData(d); setEdits({}); if (d.people.length && !d.people.some((p: Row) => p.staff.id === who)) setWho(d.people[0].staff.id); }
    catch (e: any) { setError(e.message); }
    finally { setBusy(false); }
  };
  useEffect(() => { load(); }, [month]); // eslint-disable-line react-hooks/exhaustive-deps

  const people: Row[] = data?.people || [];
  const person = people.find((p) => p.staff.id === who) || null;
  const seePay = !!data?.seePay;
  const dirty = Object.keys(edits).length;

  const save = async () => {
    if (!person) return;
    setSaving(true);
    try {
      const r = await post('/attendance/tours', { tours: Object.entries(edits).map(([date, town]) => ({ staffId: person.staff.id, date, town })) });
      toast(`Saved ${r.saved} day${r.saved === 1 ? '' : 's'}${r.removed ? `, ${r.removed} back to shop visits` : ''}.`);
      await load();
    } catch (e: any) { toast(e.message, 'bad'); }
    finally { setSaving(false); }
  };
  const excel = () => data?.workbook && exportMultiSheetXlsx(`Salesman tour expense ${month}`, data.workbook);
  const openFares = async () => {
    if (!person) return;
    try { const r = await call(`/attendance/fares?staffId=${person.staff.id}`); setFares(r.fares.length ? r.fares : [{ town: '', ta: '', da: '', hotel: '' }]); }
    catch (e: any) { toast(e.message, 'bad'); }
  };
  const saveFares = async () => {
    if (!person || !fares) return;
    try { const r = await post('/attendance/fares', { staffId: person.staff.id, fares }); toast(`Saved ${r.saved} town${r.saved === 1 ? '' : 's'} for ${person.staff.name}.`); setFares(null); load(); }
    catch (e: any) { toast(e.message, 'bad'); }
  };

  const listId = person ? `towns-${person.staff.id}` : 'towns';
  const rows: Row[] = person?.rows || [];
  const t = person?.totals;
  const warn = useMemo(() => people.filter((p) => p.totals.unpriced || p.totals.blankDays), [people]);

  if (!data && busy) return <Spinner />;
  return (
    <>
      <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
        <Btn small onClick={() => setMonth(shiftMonth(month, -1))}>‹</Btn>
        <input type="month" className="pb-input" style={{ width: 160 }} value={month} onChange={(e) => e.target.value && setMonth(e.target.value)} />
        <Btn small onClick={() => setMonth(shiftMonth(month, 1))} disabled={month >= todayIso().slice(0, 7)}>›</Btn>
        {busy && <span className="pb-spin" />}
        <div style={{ flex: 1 }} />
        {seePay ? <Btn tone="primary" onClick={excel} disabled={!people.length}>Download tour Excel</Btn>
          : <Pill tone="mute" title="The owner can allow the office to see pay on the Pay rules tab.">Rupees: owner only</Pill>}
      </div>
      {error && <Note tone="bad">{error}</Note>}
      {data && !people.length && <Empty title="No salesmen on the staff list" sub="Add them on the Staff tab with staff type Sales, and link each one to his app login so his shop visits fill his days." action={<Btn tone="primary" onClick={goStaff}>Open Staff</Btn>} />}
      {warn.length > 0 && <Note tone="warn"><b>Days to fill:</b> {warn.map((p) => `${p.staff.name} (${[p.totals.blankDays ? `${p.totals.blankDays} blank` : '', p.totals.unpriced ? `${p.totals.unpriced} town${p.totals.unpriced === 1 ? '' : 's'} not on his fare list` : ''].filter(Boolean).join(', ')})`).join(' · ')}</Note>}

      {people.length > 0 && (
        <Seg<string> value={String(who ?? '')} onChange={(k) => { if (dirty && !window.confirm('Leave without saving the days you changed?')) return; setEdits({}); setWho(Number(k)); }}
          options={people.map((p) => ({ key: String(p.staff.id), label: `${p.staff.name}${seePay && p.totals.total ? ` · ${inr(p.totals.total)}` : ''}` }))} />
      )}

      {person && (
        <Card
          title={`${person.staff.name}: ${monthName(month)}`}
          sub={`${t.tourDays} tour · ${t.localDays} local · ${t.officeDays} office · ${t.offDays} off · ${t.absentDays} absent${t.fromVisits ? ` · ${t.fromVisits} day${t.fromVisits === 1 ? '' : 's'} read from his shop visits` : ''}${person.staff.userId ? '' : ' · no app login linked, so days are filled by the office'}`}
          right={<div style={{ display: 'flex', gap: 8 }}>
            {seePay && <Btn small onClick={openFares}>Fare list ({person.fareCount})</Btn>}
            <Btn small tone="primary" onClick={save} disabled={!dirty || saving}>{saving ? 'Saving…' : dirty ? `Save ${dirty} day${dirty === 1 ? '' : 's'}` : 'Saved'}</Btn>
          </div>}
        >
          <datalist id={listId}>{['LOCAL', 'OFFICE', 'OFF.', 'A', ...person.towns].map((x: string) => <option key={x} value={x} />)}</datalist>
          <div style={{ overflowX: 'auto' }}>
            <table className="pb-table">
              <thead><tr><th>Date</th><th>Day</th><th style={{ minWidth: 220 }}>Tour (town)</th><th>Where it came from</th>{seePay && <><th>T.A.</th><th>Hotel</th><th>D.A.</th><th>Total</th></>}</tr></thead>
              <tbody>
                {rows.map((r) => {
                  const val = edits[r.date] ?? (r.source === 'office' || r.source === 'sheet' ? r.town : '');
                  return (
                    <tr key={r.date} style={{ opacity: r.future ? 0.5 : 1 }}>
                      <td className="pb-num">{r.day}</td>
                      <td>{r.dow}</td>
                      <td>
                        <input className="pb-input" list={listId} style={{ width: '100%' }} value={val} placeholder={r.town || (r.future ? '' : 'Not filled')}
                          disabled={r.future} onChange={(e) => setEdits((x) => ({ ...x, [r.date]: e.target.value }))} />
                        {r.otherTowns?.length > 0 && <div className="dim" style={{ fontSize: 'var(--t-tiny)' }}>Also shops in {r.otherTowns.join(', ')}</div>}
                      </td>
                      <td className="dim" style={{ fontSize: 'var(--t-small)' }}>
                        {SOURCE[r.source] || ''}{r.source === 'visits' ? ` (${r.visitShops} shop${r.visitShops === 1 ? '' : 's'})` : ''}
                        {r.unpriced && <> <Pill tone="warn">Not on fare list</Pill></>}
                      </td>
                      {seePay && <>
                        <td className="pb-num">{r.ta ? inr(r.ta) : '—'}</td><td className="pb-num">{r.hotel ? inr(r.hotel) : '—'}</td>
                        <td className="pb-num">{r.da ? inr(r.da) : '—'}</td><td className="pb-num"><b>{r.total ? inr(r.total) : '—'}</b></td>
                      </>}
                    </tr>
                  );
                })}
                {seePay && <tr><td colSpan={4}><b>TOTAL</b></td><td className="pb-num"><b>{inr(t.ta)}</b></td><td className="pb-num"><b>{inr(t.hotel)}</b></td><td className="pb-num"><b>{inr(t.da)}</b></td><td className="pb-num"><b>{inr(t.total)}</b></td></tr>}
              </tbody>
            </table>
          </div>
          <p className="dim" style={{ fontSize: 'var(--t-small)', marginTop: 8 }}>A blank box takes the town from his shop visits and orders that day. Type a town to set it; clear it to go back to the visits. Money comes from his fare list.</p>
        </Card>
      )}

      {fares && (
      <Drawer onClose={() => setFares(null)} title={person ? `Fare list: ${person.staff.name}` : 'Fare list'}>
        {(
          <div style={{ display: 'grid', gap: 10 }}>
            <p className="dim" style={{ fontSize: 'var(--t-small)' }}>One row a town, as the expense sheet writes it. T.A. = travel, D.A. = daily allowance (outstation), Hotel = a night's stay.</p>
            <table className="pb-table">
              <thead><tr><th>Town</th><th>T.A.</th><th>D.A.</th><th>Hotel</th><th /></tr></thead>
              <tbody>
                {fares.map((f, i) => (
                  <tr key={i}>
                    <td><input className="pb-input" value={f.town} onChange={(e) => setFares(fares.map((x, j) => (j === i ? { ...x, town: e.target.value } : x)))} /></td>
                    {(['ta', 'da', 'hotel'] as const).map((k) => (
                      <td key={k}><input className="pb-input pb-num" style={{ width: 80 }} inputMode="decimal" value={f[k] ?? ''} onChange={(e) => setFares(fares.map((x, j) => (j === i ? { ...x, [k]: e.target.value } : x)))} /></td>
                    ))}
                    <td><Btn small onClick={() => setFares(fares.filter((_, j) => j !== i))}>Remove</Btn></td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div style={{ display: 'flex', gap: 8 }}>
              <Btn small onClick={() => setFares([...fares, { town: '', ta: '', da: '', hotel: '' }])}>Add a town</Btn>
              <div style={{ flex: 1 }} />
              <Btn tone="primary" onClick={saveFares}>Save fare list</Btn>
            </div>
          </div>
        )}
      </Drawer>
      )}
    </>
  );
}
