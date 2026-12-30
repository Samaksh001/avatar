import React, { useEffect, useRef, useState } from 'react';
import { Card, Btn, Seg, Empty, Spinner, Pill, Note } from '../expenses/look';
import { Drawer, toast } from '../priceBook/ui';
import { call, post, type Me, type Row, GroupPicker, GroupTag, Field, MonthPicker, dmy, inr, addDays, bigInput, groupName, regionName } from './meetKit';
import { enqueue, flush, readQueue, discard, updateBody, QUEUE_EVENT, type QueuedLead } from './leadQueue';

const scroll: React.CSSProperties = { overflowX: 'auto' };
const small: React.CSSProperties = { fontSize: 12, color: 'var(--text-3)' };
const tel = (p: string) => <a href={`tel:+91${p}`} style={{ color: 'var(--accent-text)', fontWeight: 600, whiteSpace: 'nowrap' }}>{p.replace(/(\d{5})(\d{5})/, '$1 $2')}</a>;
const tenDigits = (raw: string) => String(raw || '').replace(/\D/g, '').replace(/^(91|0)(?=\d{10}$)/, '');
const okMobile = (d: string) => /^[6-9]\d{9}$/.test(d);

export function currentPlan(plans: Row[], today: string): Row | null {
  const live = plans.filter((p) => p.status !== 'cancelled');
  const end = (p: Row) => addDays(p.meetDate, p.visitDays || 0);
  return live.find((p) => p.meetDate <= today && end(p) >= today)
    || live.filter((p) => p.meetDate > today).sort((a, b) => a.meetDate.localeCompare(b.meetDate))[0]
    || live.filter((p) => p.meetDate < today).sort((a, b) => b.meetDate.localeCompare(a.meetDate))[0]
    || null;
}
const planLabel = (p: Row, staffName?: string) => `${dmy(p.meetDate)} · ${p.city}${staffName ? ` · ${staffName}` : ''}${p.status === 'cancelled' ? ' (cancelled)' : ''}`;
const isHeld = (p: Row) => p.status === 'done' || (p.attended || 0) > 0 || (p.siteCount || 0) > 0;

function usePlans(me: Me) {
  const [plans, setPlans] = useState<Row[]>(me.myPlans || []);
  const [staff, setStaff] = useState<Row[]>(me.staff ? [me.staff] : []);
  const reload = () => {
    const from = addDays(me.today, -40), to = addDays(me.today, 40);
    call(`/meet/plans?from=${from}&to=${to}`).then((r) => setPlans(r.plans)).catch(() => {});
  };
  useEffect(() => {
    reload();
    if (me.admin) call('/meet/staff').then((r) => setStaff(r.staff)).catch(() => {});
  }, [me.admin, me.today]); // eslint-disable-line react-hooks/exhaustive-deps
  return { plans, staff, reload, staffName: (id: number) => staff.find((s) => s.id === id)?.name || '' };
}

export function PlanTab({ me }: { me: Me }) {
  const [month, setMonth] = useState(me.today.slice(0, 7));
  const [data, setData] = useState<Row | null>(null);
  const [staff, setStaff] = useState<Row[]>(me.staff ? [me.staff] : []);
  const [edit, setEdit] = useState<Row | null>(null);
  const [who, setWho] = useState<Row | null>(null);
  const [busy, setBusy] = useState(false);
  const load = async () => {
    setBusy(true);
    try { setData(await call(`/meet/plans?month=${month}`)); } catch (e: any) { toast(e.message, 'bad'); } finally { setBusy(false); }
  };
  useEffect(() => { load(); }, [month]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (me.admin) call('/meet/staff').then((r) => setStaff(r.staff.filter((s: Row) => s.kind === 'meet'))).catch(() => {}); }, [me.admin]);
  const name = (id: number) => staff.find((s) => s.id === id)?.name || '';
  const save = async () => {
    if (!edit) return;
    try { await post('/meet/plans', edit); toast('Saved.'); setEdit(null); load(); } catch (e: any) { toast(e.message, 'bad'); }
  };
  const setStatus = async (p: Row, status: string) => {
    try { await post(`/meet/plans/${p.id}/status`, { status }); load(); } catch (e: any) { toast(e.message, 'bad'); }
  };
  const showWho = async (p: Row) => {
    setWho({ plan: p, list: null });
    try { const r = await call(`/meet/plans/${p.id}/electricians`); setWho({ plan: r.plan, list: r.electricians }); } catch (e: any) { toast(e.message, 'bad'); setWho(null); }
  };
  const st = me.settings;
  const max = st.maxVisitDays;
  const s = data?.summary;
  const plans: Row[] = (data?.plans || []).filter((p: Row) => p.meetDate.slice(0, 7) === month);
  const blank = { staffId: me.admin ? (staff[0]?.id || '') : me.staff?.id, city: '', district: '', venue: '', meetDate: me.today, visitDays: st.defaultVisitDays, spend: st.meetCost, note: '' };
  return (
    <div style={{ display: 'grid', gap: 16 }}>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center', justifyContent: 'space-between' }}>
        <MonthPicker month={month} setMonth={setMonth} />
        <Btn tone="primary" onClick={() => setEdit(blank)} disabled={me.admin && !staff.length}>Add a meet</Btn>
      </div>
      {me.admin && !staff.length && <Note tone="warn">Add the meet staff on the Team page first.</Note>}
      {s && (
        <Card title={`Plan vs done: ${s.done} of ${s.planned} meets held`} sub={`Target ${s.target} meets a month for the team. Each meet about ${inr(st.meetCost)} for ${st.minElectricians}-${st.maxElectricians} electricians.${s.belowMin ? ` ${s.belowMin} held with fewer than ${st.minElectricians}.` : ''}`}>
          <div style={scroll}>
            <table className="pb-table">
              <thead><tr><th>Person</th><th>Group</th><th className="pb-num">Planned</th><th className="pb-num">Held</th>{me.admin && <th className="pb-num">Target</th>}<th className="pb-num">Electricians</th><th className="pb-num">Sites</th><th className="pb-num">Spent</th><th className="pb-num">Below {st.minElectricians}</th></tr></thead>
              <tbody>{s.people.map((p: Row) => <tr key={p.staffId}><td>{p.name}</td><td><GroupTag me={me} k={p.group} /></td><td className="pb-num">{p.planned}</td><td className="pb-num">{p.done}</td>{me.admin && <td className="pb-num">{p.target}</td>}<td className="pb-num">{p.electricians}</td><td className="pb-num">{p.sites}</td><td className="pb-num">{inr(p.spend)}</td><td className="pb-num" style={p.belowMin ? { color: 'var(--warn)', fontWeight: 700 } : undefined}>{p.belowMin}</td></tr>)}</tbody>
            </table>
          </div>
        </Card>
      )}
      {busy && !data && <Spinner />}
      {data && !plans.length && <Empty title="No meets planned this month" sub="Add each city with its meet date. Visit days follow in the same city." />}
      {!!plans.length && (
        <Card title="Meets">
          <div style={scroll}>
            <table className="pb-table">
              <thead><tr><th>Meet date</th>{me.admin && <th>Person</th>}<th>City</th><th>Visit days</th><th>Status</th><th className="pb-num">Spent</th><th className="pb-num">Electricians</th><th className="pb-num">App downloads</th><th className="pb-num">Sites</th><th className="pb-num">Sites visited</th><th /></tr></thead>
              <tbody>
                {plans.map((p) => {
                  const low = p.status !== 'cancelled' && isHeld(p) && p.attended < st.minElectricians;
                  return (
                    <tr key={p.id} style={p.status === 'cancelled' ? { opacity: 0.5 } : undefined}>
                      <td>{dmy(p.meetDate)}</td>
                      {me.admin && <td>{name(p.staffId)}</td>}
                      <td><b>{p.city}</b>{p.venue ? <div style={small}>{p.venue}</div> : null}</td>
                      <td>{p.visitDays ? `${dmy(addDays(p.meetDate, 1))}${p.visitDays > 1 ? ` to ${dmy(addDays(p.meetDate, p.visitDays))}` : ''}` : 'none'}</td>
                      <td>{p.status === 'cancelled' ? <Pill tone="mute">Cancelled</Pill> : isHeld(p) ? <Pill tone="ok">Held</Pill> : <Pill tone="info">Planned</Pill>}</td>
                      <td className="pb-num">{inr(p.spend ?? st.meetCost)}</td>
                      <td className="pb-num">{p.attended ? <button type="button" className="pb-btn pb-btn-quiet pb-btn-sm" onClick={() => showWho(p)}>{p.attended}</button> : 0}{low && <div><Pill tone="warn">Below {st.minElectricians}</Pill></div>}</td>
                      <td className="pb-num">{p.downloads}</td>
                      <td className="pb-num">{p.siteCount}</td>
                      <td className="pb-num">{p.visitedCount}</td>
                      <td style={{ whiteSpace: 'nowrap' }}>
                        <Btn small onClick={() => setEdit({ ...p, spend: p.spend ?? st.meetCost })}>Edit</Btn>{' '}
                        {p.status === 'planned' && !isHeld(p) && <Btn small onClick={() => setStatus(p, 'done')}>Mark held</Btn>}{' '}
                        {p.status !== 'cancelled' ? <Btn small tone="ghost" onClick={() => setStatus(p, 'cancelled')}>Cancel</Btn> : <Btn small tone="ghost" onClick={() => setStatus(p, 'planned')}>Restore</Btn>}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Card>
      )}
      {edit && (
        <Drawer title={edit.id ? 'Change the meet' : 'Add a meet'} sub="Meet on day 1, site visits after it in the same city." onClose={() => setEdit(null)} footer={<><Btn onClick={() => setEdit(null)}>Close</Btn><Btn tone="primary" onClick={save}>Save</Btn></>}>
          <div style={{ display: 'grid', gap: 12 }}>
            {me.admin && (
              <Field label="Person">
                <select className="pb-input" value={edit.staffId} onChange={(e) => setEdit({ ...edit, staffId: Number(e.target.value) })}>
                  {staff.map((s) => <option key={s.id} value={s.id}>{s.name} ({groupName(me, s.grp)}, {regionName(me, s.region)})</option>)}
                </select>
              </Field>
            )}
            <Field label="City"><input className="pb-input" value={edit.city} onChange={(e) => setEdit({ ...edit, city: e.target.value })} placeholder="Jaipur" /></Field>
            <Field label="District (optional)"><input className="pb-input" value={edit.district} onChange={(e) => setEdit({ ...edit, district: e.target.value })} /></Field>
            <Field label="Venue (optional)"><input className="pb-input" value={edit.venue} onChange={(e) => setEdit({ ...edit, venue: e.target.value })} placeholder="Hotel / dealer shop" /></Field>
            <Field label="Meet date"><input type="date" className="pb-input" value={edit.meetDate} onChange={(e) => setEdit({ ...edit, meetDate: e.target.value })} /></Field>
            <Field label="Money spent on the meet (Rs)" hint={`Usually ${inr(st.meetCost)} for ${st.minElectricians}-${st.maxElectricians} electricians. Change it if this meet cost more or less.`}>
              <input className="pb-input" type="number" inputMode="numeric" min={0} value={edit.spend ?? ''} onChange={(e) => setEdit({ ...edit, spend: e.target.value })} />
            </Field>
            <Field label="Visit days after the meet" hint={`At most ${max}. The next city can start the day after.`}>
              <Seg value={String(edit.visitDays)} onChange={(v) => setEdit({ ...edit, visitDays: Number(v) })} options={Array.from({ length: max + 1 }, (_, i) => ({ key: String(i), label: i === 0 ? 'None' : i === 1 ? '1 (day 2)' : '2 (day 2 + 3)' }))} />
            </Field>
            <Field label="Note"><input className="pb-input" value={edit.note} onChange={(e) => setEdit({ ...edit, note: e.target.value })} /></Field>
          </div>
        </Drawer>
      )}
      {who && (
        <Drawer title={`Electricians at ${who.plan.city}`} sub={`${dmy(who.plan.meetDate)} · ${who.plan.attended} came · ${who.plan.downloads} downloaded the app · ${who.plan.siteCount} sites`} onClose={() => setWho(null)} footer={<Btn onClick={() => setWho(null)}>Close</Btn>}>
          {!who.list ? <Spinner /> : (
            <table className="pb-table">
              <thead><tr><th>Name</th><th>Phone</th><th>App</th><th className="pb-num">Sites here</th></tr></thead>
              <tbody>{who.list.map((e: Row) => <tr key={e.id}><td>{e.name}<div style={small}>{e.town}</div></td><td>{tel(e.phone)}</td><td>{e.appHere || e.appDownloaded ? <Pill tone="ok">Yes</Pill> : '-'}</td><td className="pb-num">{e.siteCount}</td></tr>)}</tbody>
            </table>
          )}
        </Drawer>
      )}
    </div>
  );
}

type SiteRow = { key: number; siteName: string; ownerPhone: string; address: string; town: string; stage: string; groups: string[]; note: string };
let siteSeq = 1;
const blankSite = (groups: string[]): SiteRow => ({ key: siteSeq++, siteName: '', ownerPhone: '', address: '', town: '', stage: '', groups, note: '' });
/** A form that was being typed when the page closed. Kept per login on this device, for one day. */
type Draft = { f: Row; sites: SiteRow[]; step: 1 | 2; planId: number | ''; at: number };
const draftKey = (me: Me) => `avatar.meet.draft.v1:${me.staff?.id || 'admin'}`;
const readDraft = (me: Me): Draft | null => {
  try {
    const d = JSON.parse(localStorage.getItem(draftKey(me)) || 'null');
    return d && d.f && Array.isArray(d.sites) && d.sites.length && Date.now() - d.at < 86_400_000 ? d : null;
  } catch { return null; }
};
const saveDraft = (me: Me, d: Draft | null) => { try { if (d) localStorage.setItem(draftKey(me), JSON.stringify(d)); else localStorage.removeItem(draftKey(me)); } catch { /* storage full: the form still works */ } };
const siteFilled = (s: SiteRow) => !!(s.siteName.trim() || s.address.trim() || s.ownerPhone.trim());

export function RegisterTab({ me }: { me: Me }) {
  const { plans, staff, staffName } = usePlans(me);
  const [planId, setPlanId] = useState<number | ''>('');
  // A cancelled meet takes no electricians.
  const choices = plans.filter((p) => p.status !== 'cancelled' && (me.admin || p.staffId === me.staff?.id));
  useEffect(() => { if (!planId) { const p = currentPlan(choices, me.today); if (p) setPlanId(p.id); } }, [plans]); // eslint-disable-line react-hooks/exhaustive-deps
  const plan = plans.find((p) => p.id === planId) || null;
  const myGroup = me.staff?.grp || (plan ? staff.find((s) => s.id === plan.staffId)?.grp : null);
  const startGroups = () => (myGroup ? [myGroup] : [] as string[]);
  const emptyElec = () => ({ phone: '', name: '', town: '', appDownloaded: false, note: '' });
  const [step, setStep] = useState<1 | 2>(1);
  const [f, setF] = useState<Row>(emptyElec);
  const [sites, setSites] = useState<SiteRow[]>(() => [blankSite(startGroups())]);
  const [dup, setDup] = useState<Row | null>(null);
  const [draft, setDraft] = useState<Draft | null>(() => readDraft(me));
  const typed = !!(String(f.phone).trim() || String(f.name).trim() || sites.some(siteFilled));
  const hadTyped = useRef(false);
  useEffect(() => {
    if (typed) { hadTyped.current = true; setDraft(null); saveDraft(me, { f, sites, step, planId, at: Date.now() }); }
    else if (hadTyped.current) saveDraft(me, null);
  }, [f, sites, step, planId, typed]); // eslint-disable-line react-hooks/exhaustive-deps
  const goOn = () => {
    if (!draft) return;
    setF(draft.f); setSites(draft.sites.map((s) => ({ ...s, key: siteSeq++ }))); setStep(draft.step); if (draft.planId) setPlanId(draft.planId);
  };
  const [queue, setQueue] = useState<QueuedLead[]>(readQueue());
  const [recent, setRecent] = useState<Row[]>([]);
  const [online, setOnline] = useState(navigator.onLine);
  const phoneRef = useRef<HTMLInputElement>(null);
  const siteRef = useRef<HTMLInputElement>(null);

  const send = async () => {
    const done = await flush();
    setQueue(readQueue());
    if (done.length) {
      setRecent((r) => [...done.map((d) => ({ ...d.electrician, _status: d.status, _typed: d.body, _added: d.added, _skipped: d.skipped })), ...r].slice(0, 40));
      const dups = done.filter((d) => d.status === 'duplicate');
      if (dups.length) toast(`${dups.map((d) => d.body.name).join(', ')}: already registered (by ${dups.map((d) => d.electrician.staffName || 'someone').join(', ')}). The new sites were added to the same electrician.`, 'info');
    }
  };
  useEffect(() => {
    const on = () => { setOnline(true); send(); };
    const off = () => setOnline(false);
    const q = () => setQueue(readQueue());
    window.addEventListener('online', on); window.addEventListener('offline', off); window.addEventListener(QUEUE_EVENT, q);
    const timer = window.setInterval(() => { if (readQueue().some((x) => !x.error)) send(); }, 20000);
    send();
    return () => { window.removeEventListener('online', on); window.removeEventListener('offline', off); window.removeEventListener(QUEUE_EVENT, q); window.clearInterval(timer); };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const digits = tenDigits(f.phone);
  useEffect(() => {
    setDup(null);
    if (!okMobile(digits) || !navigator.onLine) return;
    let live = true;
    call(`/meet/electricians/check?phone=${digits}`).then((r) => {
      if (!live || !r.exists) return;
      setDup(r.electrician);
      setF((x: Row) => ({ ...x, name: x.name || r.electrician.name, town: x.town || r.electrician.town || '', appDownloaded: x.appDownloaded || r.electrician.appDownloaded }));
    }).catch(() => {});
    return () => { live = false; };
  }, [digits]);

  const okElec = okMobile(digits) && String(f.name).trim() && (plan || !me.admin);
  const filled = sites.filter(siteFilled);
  const badOwner = filled.find((s) => s.ownerPhone.trim() && !okMobile(tenDigits(s.ownerPhone)));
  const nameless = filled.find((s) => !s.siteName.trim());
  const setSite = (key: number, patch: Partial<SiteRow>) => setSites((list) => list.map((s) => (s.key === key ? { ...s, ...patch } : s)));
  const addSiteRow = () => { setSites((list) => [...list, blankSite(startGroups())]); setTimeout(() => siteRef.current?.focus(), 0); };
  const toStep2 = () => { if (okElec) { setStep(2); setTimeout(() => siteRef.current?.focus(), 0); } };
  const save = () => {
    if (!okElec || badOwner || nameless) return;
    enqueue({
      ...f, phone: digits, planId: plan?.id || null, staffId: plan?.staffId || me.staff?.id || null, town: f.town || plan?.city || '',
      siteList: filled.map(({ key, ...s }) => ({ ...s, ownerPhone: s.ownerPhone.trim() ? tenDigits(s.ownerPhone) : '' })),
    });
    setQueue(readQueue());
    toast(navigator.onLine ? 'Saving…' : 'Kept on this device. It goes when the network is back.', 'info');
    setF(emptyElec()); setSites([blankSite(startGroups())]); setDup(null); setStep(1);
    setTimeout(() => phoneRef.current?.focus(), 0);
    send();
  };
  const waiting = queue.filter((q) => !q.error);
  const refused = queue.filter((q) => q.error);
  const att = plan?.attended || 0;
  return (
    <div style={{ display: 'grid', gap: 16, maxWidth: 780 }}>
      <Card pad title={step === 1 ? 'Step 1 · The electrician' : `Step 2 · ${f.name || 'His'} sites`} sub={step === 1 ? 'Phone first. Works on weak network: the form waits on this device and is sent by itself.' : 'Each site he is working on. The site is what we visit tomorrow and what the office follows up.'}>
        <div style={{ display: 'grid', gap: 14 }}>
          {draft && !typed && (
            <Note>
              You were filling a form for <b>{draft.f.name || draft.f.phone || 'an electrician'}</b>. It is not saved yet.
              <span style={{ display: 'flex', gap: 8, marginTop: 8, flexWrap: 'wrap' }}>
                <Btn tone="primary" onClick={goOn}>Continue it</Btn>
                <Btn onClick={() => { saveDraft(me, null); setDraft(null); }}>Drop it</Btn>
              </span>
            </Note>
          )}
          {step === 1 && (
            <>
              <Field label="Meet" hint={plan ? `${att} electrician${att === 1 ? '' : 's'} registered here so far (aim ${me.settings.minElectricians}-${me.settings.maxElectricians}).` : undefined}>
                <select className="pb-input" style={bigInput} value={planId} onChange={(e) => setPlanId(e.target.value ? Number(e.target.value) : '')}>
                  <option value="">{choices.length ? 'Pick the meet' : 'No meet planned (add one on Meet plan)'}</option>
                  {choices.map((p) => <option key={p.id} value={p.id}>{planLabel(p, me.admin ? staffName(p.staffId) : '')}</option>)}
                </select>
              </Field>
              <Field label="Electrician's mobile" hint={digits && !okMobile(digits) ? '10 digits, starting 6, 7, 8 or 9.' : undefined}>
                <input ref={phoneRef} className="pb-input" style={{ ...bigInput, fontSize: 22, letterSpacing: 1 }} type="tel" inputMode="numeric" autoComplete="off" maxLength={14}
                  value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} placeholder="98765 43210" autoFocus />
              </Field>
              {dup && <Note tone="warn">Already registered: {dup.name}, by {dup.registeredBy || 'someone'} on {dmy(dup.registeredAt)}{dup.city ? ` (${dup.city})` : ''}, {dup.siteCount} site{dup.siteCount === 1 ? '' : 's'}. Saving adds only his new sites to the same electrician.</Note>}
              <Field label="Name"><input className="pb-input" style={bigInput} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} autoComplete="off" /></Field>
              <Field label="Town"><input className="pb-input" style={bigInput} value={f.town} onChange={(e) => setF({ ...f, town: e.target.value })} placeholder={plan?.city || ''} /></Field>
              <label style={{ display: 'flex', gap: 12, alignItems: 'center', minHeight: 52, padding: '0 14px', borderRadius: 12, border: `2px solid ${f.appDownloaded ? 'var(--ok, #2f8a63)' : 'var(--border)'}`, cursor: 'pointer', fontSize: 17, fontWeight: 600 }}>
                <input type="checkbox" style={{ width: 24, height: 24 }} checked={!!f.appDownloaded} onChange={(e) => setF({ ...f, appDownloaded: e.target.checked })} />
                Downloaded our app (Loyalty)
              </label>
              <div style={{ display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap' }}>
                <button type="button" className="pb-btn pb-btn-primary" style={{ minHeight: 52, fontSize: 18, padding: '0 28px' }} disabled={!okElec} onClick={toStep2}>Next: his sites</button>
                <Btn disabled={!okElec} onClick={save}>Save without sites</Btn>
              </div>
            </>
          )}
          {step === 2 && (
            <>
              <div style={{ fontSize: 14, color: 'var(--text-2)' }}><b>{f.name}</b> · {digits}{f.appDownloaded ? ' · app downloaded' : ''} <button type="button" className="pb-btn pb-btn-quiet pb-btn-sm" onClick={() => setStep(1)}>Change</button></div>
              {sites.map((s, i) => (
                <div key={s.key} style={{ display: 'grid', gap: 10, padding: 12, border: '1px solid var(--border)', borderRadius: 12 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <b>Site {i + 1}</b>
                    {sites.length > 1 && <Btn small tone="ghost" onClick={() => setSites((list) => list.filter((x) => x.key !== s.key))}>Remove</Btn>}
                  </div>
                  <div style={{ display: 'grid', gap: 10, gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))' }}>
                    <Field label="Site / owner name"><input ref={i === sites.length - 1 ? siteRef : undefined} className="pb-input" style={bigInput} value={s.siteName} onChange={(e) => setSite(s.key, { siteName: e.target.value })} placeholder="Gupta ji house" autoComplete="off" /></Field>
                    <Field label="Owner's phone (optional)" hint={s.ownerPhone.trim() && !okMobile(tenDigits(s.ownerPhone)) ? '10 digits, or leave blank.' : undefined}><input className="pb-input" style={bigInput} type="tel" inputMode="numeric" maxLength={14} value={s.ownerPhone} onChange={(e) => setSite(s.key, { ownerPhone: e.target.value })} autoComplete="off" /></Field>
                    <Field label="Address / area"><input className="pb-input" style={bigInput} value={s.address} onChange={(e) => setSite(s.key, { address: e.target.value })} placeholder="Civil Lines, near school" /></Field>
                    <Field label="Town"><input className="pb-input" style={bigInput} value={s.town} onChange={(e) => setSite(s.key, { town: e.target.value })} placeholder={f.town || plan?.city || ''} /></Field>
                  </div>
                  <Field label="Stage (optional)">
                    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                      {Object.entries(me.stages || {}).map(([k, label]) => <button key={k} type="button" className={`pb-btn ${s.stage === k ? 'pb-btn-primary' : 'pb-btn-quiet'}`} style={{ minHeight: 42 }} onClick={() => setSite(s.key, { stage: s.stage === k ? '' : k })}>{label}</button>)}
                    </div>
                  </Field>
                  <Field label="Interested in"><GroupPicker me={me} value={s.groups} onChange={(groups) => setSite(s.key, { groups })} big /></Field>
                </div>
              ))}
              {nameless && <Note tone="warn">Write a name for every site (the owner's name is fine), or remove the empty one.</Note>}
              <div style={{ display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap' }}>
                <Btn onClick={addSiteRow}>+ Another site</Btn>
                <button type="button" className="pb-btn pb-btn-primary" style={{ minHeight: 52, fontSize: 18, padding: '0 28px' }} disabled={!okElec || !!badOwner || !!nameless} onClick={save}>
                  Save {filled.length ? `${filled.length} site${filled.length === 1 ? '' : 's'}` : ''} · next electrician
                </button>
              </div>
            </>
          )}
          <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
            {!online && <Pill tone="warn">No network</Pill>}
            {!!waiting.length && <Pill tone="warn">{waiting.length} waiting to send</Pill>}
            {!!waiting.length && online && <Btn small onClick={send}>Send now</Btn>}
          </div>
        </div>
      </Card>
      {!!refused.length && (
        <Card title="Not accepted - fix or drop" sub="The server refused these forms. Correct the phone or name and send again.">
          <div style={{ display: 'grid', gap: 8, padding: 12 }}>
            {refused.map((q) => (
              <div key={q.clientId} style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                <input className="pb-input" style={{ width: 160 }} defaultValue={q.body.phone} onBlur={(e) => updateBody(q.clientId, { phone: e.target.value })} />
                <input className="pb-input" style={{ width: 180 }} defaultValue={q.body.name} onBlur={(e) => updateBody(q.clientId, { name: e.target.value })} />
                <span style={small}>{(q.body.siteList || []).length} site(s)</span>
                <span style={{ color: 'var(--bad)', fontSize: 13 }}>{q.error}</span>
                <Btn small onClick={() => { updateBody(q.clientId, {}); send(); }}>Send again</Btn>
                <Btn small tone="ghost" onClick={() => { discard(q.clientId); setQueue(readQueue()); }}>Drop</Btn>
              </div>
            ))}
          </div>
        </Card>
      )}
      {!!(waiting.length || recent.length) && (
        <Card title="On this device">
          <div style={scroll}>
            <table className="pb-table">
              <tbody>
                {waiting.map((q) => <tr key={q.clientId}><td>{q.body.name}</td><td>{q.body.phone}</td><td>{(q.body.siteList || []).length} site(s)</td><td><Pill tone="warn">Waiting to send</Pill></td></tr>)}
                {recent.map((l, i) => (
                  <tr key={`${l.id}-${i}`}>
                    <td>{l._typed?.name || l.name}</td><td>{l.phone || l._typed?.phone}</td>
                    <td>{l._added} site{l._added === 1 ? '' : 's'} added{l._skipped ? `, ${l._skipped} already there` : ''}</td>
                    <td>{l._status === 'duplicate' ? <Pill tone="info">Known electrician ({l.staffName || 'someone'})</Pill> : <Pill tone="ok">Saved</Pill>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}
    </div>
  );
}

export function VisitsTab({ me }: { me: Me }) {
  const { plans, staffName } = usePlans(me);
  const [planId, setPlanId] = useState<number | ''>('');
  const [sites, setSites] = useState<Row[] | null>(null);
  const [notes, setNotes] = useState<Record<number, string>>({});
  const choices = me.admin ? plans : plans.filter((p) => p.staffId === me.staff?.id);
  useEffect(() => { if (!planId) { const p = currentPlan(choices, me.today); if (p) setPlanId(p.id); } }, [plans]); // eslint-disable-line react-hooks/exhaustive-deps
  const load = async () => {
    if (!planId) { setSites(null); return; }
    try { setSites((await call(`/meet/sites?planId=${planId}`)).sites); } catch (e: any) { toast(e.message, 'bad'); }
  };
  useEffect(() => { load(); }, [planId]); // eslint-disable-line react-hooks/exhaustive-deps
  const mark = async (l: Row, outcome: string) => {
    try {
      const r = await post(`/meet/sites/${l.id}/visit`, { outcome, note: notes[l.id] ?? l.visitNote });
      setSites((x) => (x || []).map((y) => (y.id === l.id ? r.site : y)));
    } catch (e: any) { toast(e.message, 'bad'); }
  };
  const plan = plans.find((p) => p.id === planId);
  const urls = me.settings.viewerUrls || {};
  const pending = (sites || []).filter((l) => l.visitStatus === 'pending').length;
  return (
    <div style={{ display: 'grid', gap: 16 }}>
      <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
        <select className="pb-input" style={{ ...bigInput, maxWidth: 420 }} value={planId} onChange={(e) => setPlanId(e.target.value ? Number(e.target.value) : '')}>
          <option value="">Pick the meet</option>
          {choices.map((p) => <option key={p.id} value={p.id}>{planLabel(p, me.admin ? staffName(p.staffId) : '')}</option>)}
        </select>
        {sites && <Pill tone={pending ? 'warn' : 'ok'}>{pending ? `${pending} site${pending === 1 ? '' : 's'} still to visit` : 'All sites visited'}</Pill>}
      </div>
      <Card pad title="Show products" sub="Opens our product pages with the 3D models, for the group you are showing.">
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          {me.groups.map((g) => <a key={g.key} className="pb-btn pb-btn-quiet" href={urls[g.key]} target="_blank" rel="noopener noreferrer" style={g.key === me.staff?.grp ? { fontWeight: 700, borderColor: 'var(--accent)' } : undefined}>{g.label}</a>)}
        </div>
      </Card>
      {!planId && <Empty title="Pick a meet" sub="The visit list is the sites the electricians gave at that meet." />}
      {sites && !sites.length && <Empty title="No sites registered at this meet yet" />}
      {!!sites?.length && (
        <div style={{ display: 'grid', gap: 10 }}>
          {sites.map((l) => (
            <Card key={l.id} pad>
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' }}>
                <div>
                  <div style={{ fontSize: 17, fontWeight: 700 }}>{l.siteName}</div>
                  <div style={{ fontSize: 14, color: 'var(--text-2)' }}>{[l.address, l.town].filter(Boolean).join(', ') || plan?.city}{l.stage ? ` · ${me.stages?.[l.stage] || l.stage}` : ''}{l.ownerPhone ? <> · owner {tel(l.ownerPhone)}</> : null}</div>
                  <div style={{ fontSize: 13, color: 'var(--text-3)' }}>Electrician: {l.electricianName} {tel(l.electricianPhone)}</div>
                  <div style={{ marginTop: 4 }}>{l.groups.map((g: string) => <GroupTag key={g} me={me} k={g} />)}</div>
                </div>
                <div style={{ textAlign: 'right' }}>
                  <Pill tone={l.visitStatus === 'pending' ? 'warn' : l.visitStatus === 'interested' ? 'ok' : 'mute'}>{me.visitOutcomes[l.visitStatus]}</Pill>
                  {l.callStatus !== 'new' && <div style={{ ...small, marginTop: 4 }}>Office: {me.callOutcomes[l.callStatus]}</div>}
                </div>
              </div>
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 10 }}>
                {Object.entries(me.visitOutcomes).filter(([k]) => k !== 'pending').map(([k, label]) => (
                  <button key={k} type="button" className={`pb-btn ${l.visitStatus === k ? 'pb-btn-primary' : 'pb-btn-quiet'}`} style={{ minHeight: 42 }} onClick={() => mark(l, k)}>{label}</button>
                ))}
                {l.groups.filter((g: string) => urls[g]).map((g: string) => <a key={g} className="pb-btn pb-btn-ghost" style={{ minHeight: 42, display: 'inline-flex', alignItems: 'center' }} href={urls[g]} target="_blank" rel="noopener noreferrer">Show {groupName(me, g)} ↗</a>)}
              </div>
              <input className="pb-input" style={{ marginTop: 8 }} placeholder="Note (what the site needs, who to talk to, when)" value={notes[l.id] ?? l.visitNote} onChange={(e) => setNotes({ ...notes, [l.id]: e.target.value })} onBlur={() => { if ((notes[l.id] ?? l.visitNote) !== l.visitNote && l.visitStatus !== 'pending') mark(l, l.visitStatus); }} />
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}

type Bucket = 'due' | 'new' | 'later' | 'finished';
export function CallingTab({ me, onCounts }: { me: Me; onCounts?: (overdue: number) => void }) {
  const [data, setData] = useState<Row | null>(null);
  const [bucket, setBucket] = useState<Bucket>('due');
  const [open, setOpen] = useState<number | null>(null);
  const [find, setFind] = useState('');
  const load = async () => {
    try { const r = await call(`/meet/queue${bucket === 'finished' ? '?closed=1' : ''}`); setData(r); onCounts?.(r.counts.overdue); } catch (e: any) { toast(e.message, 'bad'); }
  };
  useEffect(() => { load(); }, [bucket]); // eslint-disable-line react-hooks/exhaustive-deps
  const c = data?.counts || {};
  const inBucket = (l: Row) => (bucket === 'due' ? l.bucket === 'overdue' || l.bucket === 'today' : bucket === 'new' ? l.bucket === 'new' : bucket === 'later' ? l.bucket === 'later' : l.bucket === 'done' || l.bucket === 'closed');
  const q = find.trim().toLowerCase();
  const rows: Row[] = (data?.sites || []).filter(inBucket).filter((l: Row) => !q || `${l.siteName} ${l.address} ${l.town} ${l.electricianName} ${l.electricianPhone} ${l.ownerPhone} ${l.staffName}`.toLowerCase().includes(q));
  return (
    <div style={{ display: 'grid', gap: 16 }}>
      {!!c.overdue && <Note tone="bad">{c.overdue} follow-up call{c.overdue === 1 ? ' is' : 's are'} overdue. They are at the top of "Call today".</Note>}
      <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
        <Seg<Bucket> value={bucket} onChange={setBucket} options={[
          { key: 'due', label: `Call today (${(c.overdue || 0) + (c.today || 0)})` },
          { key: 'new', label: `New sites (${c.new || 0})` },
          { key: 'later', label: `Later (${c.later || 0})` },
          { key: 'finished', label: 'Took products / closed' },
        ]} />
        <input className="pb-input" style={{ maxWidth: 260 }} placeholder="Find site, electrician, phone, town" value={find} onChange={(e) => setFind(e.target.value)} />
      </div>
      {!data && <Spinner />}
      {data && !rows.length && <Empty title="Nothing here" sub={bucket === 'due' ? 'No calls due today.' : undefined} />}
      {!!rows.length && (
        <Card>
          <div style={scroll}>
            <table className="pb-table">
              <thead><tr><th>Site</th><th>Electrician</th><th>Owner</th><th>Interested in</th><th>Visit</th><th>Last call</th><th>Follow-up</th><th>Registered</th></tr></thead>
              <tbody>
                {rows.map((l) => (
                  <tr key={l.id} onClick={() => setOpen(l.id)} style={{ cursor: 'pointer' }}>
                    <td><b>{l.siteName}</b><div style={small}>{[l.address, l.town].filter(Boolean).join(', ')}{l.stage ? ` · ${me.stages?.[l.stage] || l.stage}` : ''}</div></td>
                    <td onClick={(e) => e.stopPropagation()}>{l.electricianName}<div>{tel(l.electricianPhone)}</div></td>
                    <td onClick={(e) => e.stopPropagation()}>{l.ownerPhone ? tel(l.ownerPhone) : '-'}</td>
                    <td>{l.groups.map((g: string) => <GroupTag key={g} me={me} k={g} />)}</td>
                    <td>{l.visitStatus === 'pending' ? '-' : me.visitOutcomes[l.visitStatus]}</td>
                    <td>{l.callCount ? `${me.callOutcomes[l.callStatus]} (${l.callCount})` : <Pill tone="info">New</Pill>}</td>
                    <td>{l.followUp ? <span style={{ color: l.bucket === 'overdue' ? 'var(--bad)' : undefined, fontWeight: l.bucket === 'overdue' ? 700 : undefined }}>{dmy(l.followUp)}</span> : '-'}</td>
                    <td>{dmy(l.registeredAt)}<div style={small}>{l.staffName}{l.meetCity ? `, ${l.meetCity}` : ''}</div></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}
      {open && <SiteDrawer me={me} id={open} onClose={() => setOpen(null)} onChanged={load} />}
    </div>
  );
}

function SiteDrawer({ me, id, onClose, onChanged }: { me: Me; id: number; onClose: () => void; onChanged: () => void }) {
  const [d, setD] = useState<Row | null>(null);
  const [outcome, setOutcome] = useState('');
  const [note, setNote] = useState('');
  const [followUp, setFollowUp] = useState('');
  const blankSale = () => ({ groups: [] as string[], note: '', saleDate: me.today });
  const [sale, setSale] = useState<Row>(blankSale);
  const [saving, setSaving] = useState(false);
  const load = async () => { try { setD(await call(`/meet/sites/${id}`)); } catch (e: any) { toast(e.message, 'bad'); } };
  useEffect(() => { load(); }, [id]); // eslint-disable-line react-hooks/exhaustive-deps
  const per = Number(me.settings.commissionPerGroup) || 0;
  const taken = new Set<string>((d?.sales || []).flatMap((s: Row) => s.groups));
  const saveCall = async () => {
    if (!outcome) return;
    if (outcome === 'converted' && !sale.groups.length) { toast('Tick the groups the site took.', 'bad'); return; }
    setSaving(true);
    try {
      await post(`/meet/sites/${id}/call`, { outcome, note, followUp: followUp || undefined, ...(outcome === 'converted' ? sale : {}) });
      toast('Saved.'); setOutcome(''); setNote(''); setFollowUp(''); setSale(blankSale());
      await load(); onChanged();
    } catch (e: any) { toast(e.message, 'bad'); } finally { setSaving(false); }
  };
  const addMore = async () => {
    if (!sale.groups.length) { toast('Tick the groups the site took.', 'bad'); return; }
    try { await post(`/meet/sites/${id}/sale`, sale); toast('Groups added.'); setSale(blankSale()); await load(); onChanged(); } catch (e: any) { toast(e.message, 'bad'); }
  };
  const removeSale = async (s: Row) => {
    if (!window.confirm(`Remove ${s.groups.length} group${s.groups.length === 1 ? '' : 's'} marked on ${dmy(s.saleDate)}? Its commission goes too.`)) return;
    try { await post(`/meet/sales/${s.id}/delete`, {}); await load(); onChanged(); } catch (e: any) { toast(e.message, 'bad'); }
  };
  const l = d?.site;
  const saleForm = (
    <div style={{ display: 'grid', gap: 10, padding: 12, border: '1px solid var(--border)', borderRadius: 10 }}>
      <Field label="Groups this site took" hint={`${inr(per)} a group${sale.groups.length ? ` = ${inr(per * sale.groups.length)}` : ''}. A group counts once per site.${taken.size ? ` Already marked: ${[...taken].map((g) => groupName(me, g)).join(', ')}.` : ''}`}>
        <GroupPicker me={{ ...me, groups: me.groups.filter((g) => !taken.has(g.key)) }} value={sale.groups} onChange={(groups) => setSale({ ...sale, groups })} />
      </Field>
      <div style={{ display: 'grid', gap: 10, gridTemplateColumns: '1fr 1fr' }}>
        <Field label="Date"><input type="date" className="pb-input" value={sale.saleDate} max={me.today} onChange={(e) => setSale({ ...sale, saleDate: e.target.value })} /></Field>
        <Field label="Note (optional)"><input className="pb-input" value={sale.note} onChange={(e) => setSale({ ...sale, note: e.target.value })} placeholder="Owner confirmed on call" /></Field>
      </div>
    </div>
  );
  return (
    <Drawer title={l ? l.siteName : 'Site'} sub={l ? [l.address, l.town].filter(Boolean).join(', ') : ''} onClose={onClose} width={580}
      footer={<><Btn onClick={onClose}>Close</Btn><Btn tone="primary" disabled={!outcome || saving} onClick={saveCall}>Save call</Btn></>}>
      {!d ? <Spinner /> : (
        <div style={{ display: 'grid', gap: 14 }}>
          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
            <a className="pb-btn pb-btn-primary" href={`tel:+91${l.electricianPhone}`}>Call {l.electricianName}</a>
            {l.ownerPhone && <a className="pb-btn pb-btn-quiet" href={`tel:+91${l.ownerPhone}`}>Call site owner</a>}
            {l.groups.map((g: string) => <GroupTag key={g} me={me} k={g} />)}
          </div>
          <div style={{ fontSize: 13, color: 'var(--text-2)', display: 'grid', gap: 2 }}>
            <span>Electrician: {l.electricianName} · {l.electricianPhone}{l.appDownloaded ? ' · has our app' : ''}</span>
            {l.ownerPhone && <span>Site owner: {l.ownerPhone}</span>}
            <span>Registered {dmy(l.registeredAt)} by {l.staffName || l.registeredBy}{l.meetCity ? ` at the ${l.meetCity} meet` : ''}{l.stage ? ` · ${me.stages?.[l.stage] || l.stage}` : ''}</span>
            <span>Visit: {me.visitOutcomes[l.visitStatus]}{l.visitNote ? ` - ${l.visitNote}` : ''}</span>
            {l.note && <span>Note: {l.note}</span>}
            {!!d.otherSites?.length && <span>His other sites: {d.otherSites.map((s: Row) => s.siteName).join(', ')}</span>}
          </div>
          <Field label="How did the call go?">
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              {Object.entries(me.callOutcomes).filter(([k]) => k !== 'new').map(([k, label]) => (
                <button key={k} type="button" className={`pb-btn ${outcome === k ? 'pb-btn-primary' : 'pb-btn-quiet'}`} onClick={() => setOutcome(k)}>{label}</button>
              ))}
            </div>
          </Field>
          {outcome === 'converted' && saleForm}
          <Field label="Note"><input className="pb-input" value={note} onChange={(e) => setNote(e.target.value)} /></Field>
          {outcome && !['converted', 'not_interested', 'wrong_number'].includes(outcome) && (
            <Field label="Next call on" hint={`Blank = ${outcome === 'no_answer' ? 'tomorrow' : `in ${me.settings.followUpDays} days`}.`}><input type="date" className="pb-input" value={followUp} min={me.today} onChange={(e) => setFollowUp(e.target.value)} /></Field>
          )}
          <Card title={`Groups taken (${taken.size} of 5)`} sub={d.sales.length ? `Commission ${inr(d.sales.reduce((t: number, s: Row) => t + s.groups.length * s.perGroup, 0))}` : 'None marked yet.'}>
            <div style={{ padding: 12, display: 'grid', gap: 8 }}>
              {d.sales.map((s: Row) => (
                <div key={s.id} style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                  <span style={{ color: 'var(--text-3)' }}>{dmy(s.saleDate)}</span>
                  {s.groups.map((g: string) => <GroupTag key={g} me={me} k={g} />)}
                  <span>{inr(s.groups.length * s.perGroup)}</span>
                  {s.note && <span style={small}>{s.note}</span>}
                  <span style={small}>by {s.markedBy}</span>
                  {me.admin && <Btn small tone="ghost" onClick={() => removeSale(s)}>Remove</Btn>}
                </div>
              ))}
              {l.callStatus === 'converted' && outcome !== 'converted' && taken.size < 5 && (
                <details><summary style={{ cursor: 'pointer', fontWeight: 600 }}>The site took more groups</summary><div style={{ marginTop: 8, display: 'grid', gap: 8 }}>{saleForm}<Btn tone="primary" onClick={addMore}>Add groups</Btn></div></details>
              )}
            </div>
          </Card>
          {!!d.calls.length && (
            <Card title="Calls so far">
              <div style={{ padding: 12, display: 'grid', gap: 6, fontSize: 13 }}>
                {d.calls.map((c: Row) => <div key={c.id}><b>{me.callOutcomes[c.outcome]}</b> · {new Date(c.at).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })} · {c.by}{c.note ? ` - ${c.note}` : ''}{c.followUp ? ` · next ${dmy(c.followUp)}` : ''}</div>)}
              </div>
            </Card>
          )}
        </div>
      )}
    </Drawer>
  );
}
