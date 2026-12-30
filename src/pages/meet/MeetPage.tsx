import React, { useEffect, useState } from 'react';
import { roleText } from '../../../server/lib/companyProfileCore.mjs';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import { Hero, Fact, Card, Btn, Seg, Empty, Spinner, Pill, Note } from '../expenses/look';
import { Drawer, Toasts, toast } from '../priceBook/ui';
import { exportMultiSheetXlsx } from '../../utils/xlsxExport';
import { call, post, type Me, type Row, GroupTag, Field, MonthPicker, inr, monthName, shiftMonth, groupName, regionName, dmy } from './meetKit';
import { PlanTab, RegisterTab, VisitsTab, CallingTab } from './MeetField';

type Tab = 'dashboard' | 'plan' | 'register' | 'visits' | 'calling' | 'commission' | 'team' | 'settings';
const TABS: Tab[] = ['dashboard', 'plan', 'register', 'visits', 'calling', 'commission', 'team', 'settings'];
const scroll: React.CSSProperties = { overflowX: 'auto' };
const num1 = (n: any) => (n == null ? '-' : Number(n).toLocaleString('en-IN', { maximumFractionDigits: 1 }));

export default function MeetPage() {
  const [me, setMe] = useState<Me | null>(null);
  const [error, setError] = useState('');
  const [own, setOwn] = useState<Tab | null>(null);
  const [overdue, setOverdue] = useState(0);
  const params = useParams();
  const location = useLocation();
  const navigate = useNavigate();
  const onComputer = location.pathname.startsWith('/meet');
  const fromUrl = onComputer && TABS.includes(params.tab as Tab) ? (params.tab as Tab) : null;
  const loadMe = async () => {
    try { const r: Me = await call('/meet/me'); setMe(r); setOverdue(r.overdue || 0); } catch (e: any) { setError(e.message); }
  };
  useEffect(() => { loadMe(); }, []);

  if (error) return <div className="pb" style={{ padding: 16 }}><Note tone="bad">{error}</Note></div>;
  if (!me) return <div className="pb" style={{ padding: 16 }}><Spinner /></div>;
  const tabs: { key: Tab; label: React.ReactNode; count?: number }[] = [];
  if (me.admin) tabs.push({ key: 'dashboard', label: 'Dashboard' });
  if (me.admin || me.staff) tabs.push({ key: 'plan', label: me.admin ? 'Meet plan' : 'My meets' }, { key: 'register', label: 'Register at meet' }, { key: 'visits', label: 'Site visits' });
  if (me.admin || me.caller) tabs.push({ key: 'calling', label: 'Calling', count: overdue || undefined });
  if (me.admin) tabs.push({ key: 'commission', label: 'Commission' }, { key: 'team', label: 'Team' }, { key: 'settings', label: 'Settings' });
  const first = tabs.find((t) => t.key === (me.admin ? 'dashboard' : me.staff ? 'register' : 'calling'))?.key || tabs[0]?.key || null;
  const asked = fromUrl || own;
  const tab: Tab | null = asked && tabs.some((t) => t.key === asked) ? asked : first;
  const blocked = !!asked && asked !== tab;
  const go = (t: Tab) => (onComputer ? navigate(`/meet/${t}`) : setOwn(t));

  const sub = me.admin
    ? 'Meets city by city, the electricians who came, the sites they gave, next-day visits, the office follow-up and the commission.'
    : me.staff ? `${me.staff.name} · ${groupName(me, me.staff.grp)} · ${regionName(me, me.staff.region)}. Register each electrician and his sites at the meet, then visit the sites the next day.`
    : me.caller ? 'Follow up the sites from the meets. Overdue calls come first.' : '';
  return (
    <div className="pb pb-meet" style={{ display: 'grid', gap: 16, gridTemplateColumns: 'minmax(0, 1fr)' }}>
      <Toasts />
      <Hero<Tab> eyebrow="Electrician Meet" title={((label) => (label && tab && ['dashboard', 'team', 'settings'].includes(tab) ? `Meet ${label.toLowerCase()}` : label))(tabs.find((t) => t.key === tab && onComputer)?.label as string) || 'Electrician Meet'} sub={sub} tabs={tabs.length > 1 ? tabs : undefined} tab={tab || undefined} onTab={go}
        facts={me.admin || me.caller ? <Fact value={overdue} label="Overdue calls" tone={overdue ? 'bad' : 'ok'} /> : undefined} />
      {!tabs.length && <Empty title="You are not on the meet team" sub="The owner links your login on the Team page (meet staff or office caller)." />}
      {blocked && <Note tone="warn">That part of Electrician Meet is not open to your login. Showing what you can use.</Note>}
      {tab === 'dashboard' && me.admin && <Dashboard me={me} />}
      {tab === 'plan' && <PlanTab me={me} />}
      {tab === 'register' && <RegisterTab me={me} />}
      {tab === 'visits' && <VisitsTab me={me} />}
      {tab === 'calling' && <CallingTab me={me} onCounts={setOverdue} />}
      {tab === 'commission' && me.admin && <Commission me={me} />}
      {tab === 'team' && me.admin && <Team me={me} />}
      {tab === 'settings' && me.admin && <Settings me={me} onSaved={loadMe} />}
    </div>
  );
}

type View = 'person' | 'city' | 'month';
function Dashboard({ me }: { me: Me }) {
  const [from, setFrom] = useState(me.today.slice(0, 7));
  const [to, setTo] = useState(me.today.slice(0, 7));
  const [view, setView] = useState<View>('person');
  const [d, setD] = useState<Row | null>(null);
  useEffect(() => {
    setD(null);
    call(`/meet/dashboard?from=${from}&to=${to}`).then(setD).catch((e) => toast(e.message, 'bad'));
  }, [from, to]);
  const quick = (n: number) => { setFrom(shiftMonth(me.today.slice(0, 7), -(n - 1))); setTo(me.today.slice(0, 7)); };
  const t = d?.totals;
  const st = d?.settings || me.settings;
  const rows: Row[] = d ? (view === 'person' ? d.byPerson : view === 'city' ? d.byCity : d.byMonth) : [];
  const months = d ? Math.max(1, (Number(to.slice(0, 4)) - Number(from.slice(0, 4))) * 12 + Number(to.slice(5, 7)) - Number(from.slice(5, 7)) + 1) : 1;
  const target = st.meetsPerMonthTarget * months;
  return (
    <div style={{ display: 'grid', gap: 16 }}>
      <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
        <Seg<string> value={from === to && to === me.today.slice(0, 7) ? '1' : ''} onChange={(v) => quick(Number(v))} options={[{ key: '1', label: 'This month' }, { key: '3', label: '3 months' }, { key: '6', label: '6 months' }, { key: '12', label: '12 months' }]} />
        <input type="month" className="pb-input" style={{ width: 150 }} value={from} onChange={(e) => e.target.value && setFrom(e.target.value)} />
        <span style={{ color: 'var(--text-3)' }}>to</span>
        <input type="month" className="pb-input" style={{ width: 150 }} value={to} onChange={(e) => e.target.value && setTo(e.target.value)} />
      </div>
      {!d && <Spinner />}
      {d && t && (
        <>
          <Card pad title="Meets and money">
            <div className="pb-facts" style={{ display: 'flex', flexWrap: 'wrap', gap: 18 }}>
              <Fact value={`${t.meetsDone} / ${t.meetsPlanned}`} label={`Meets held / planned (target ${target})`} tone={t.meetsDone >= target ? 'ok' : undefined} />
              <Fact value={inr(t.spend)} label="Spent on meets" />
              <Fact value={t.electricians} label="Electricians came" />
              <Fact value={num1(t.electriciansPerMeet)} label={`Electricians a meet (aim ${st.minElectricians}-${st.maxElectricians})`} tone={t.electriciansPerMeet != null && t.electriciansPerMeet < st.minElectricians ? 'bad' : undefined} />
              <Fact value={t.appDownloads} label="Downloaded our app" />
              <Fact value={inr(t.costPerElectrician)} label="Cost per electrician" />
            </div>
          </Card>
          <Card pad title="Sites (the leads)">
            <div className="pb-facts" style={{ display: 'flex', flexWrap: 'wrap', gap: 18 }}>
              <Fact value={t.sites} label="Sites registered" />
              <Fact value={num1(t.sitesPerMeet)} label="Sites a meet" />
              <Fact value={inr(t.costPerSite)} label="Cost per site" />
              <Fact value={t.visited} label="Sites visited" />
              <Fact value={t.called} label="Sites called" />
              <Fact value={t.converted} label="Sites took products" tone={t.converted ? 'ok' : undefined} />
              <Fact value={inr(t.costPerConverted)} label="Cost per site that took products" />
              <Fact value={t.groups} label="Groups taken" />
              <Fact value={inr(t.commission)} label="Commission" />
            </div>
          </Card>
          {!!d.lowMeets?.length && (
            <Note tone="warn">
              {d.lowMeets.length} meet{d.lowMeets.length === 1 ? '' : 's'} with fewer than {st.minElectricians} electricians: {d.lowMeets.map((m: Row) => `${m.city} ${dmy(m.meetDate)} (${m.staffName}, ${m.attended})`).join('; ')}.
            </Note>
          )}
          <Card title="Breakdown" right={<Seg<View> value={view} onChange={setView} options={[{ key: 'person', label: 'By person' }, { key: 'city', label: 'By city' }, { key: 'month', label: 'By month' }]} />}>
            {rows.length ? (
              <div style={scroll}>
                <table className="pb-table">
                  <thead><tr><th>{view === 'person' ? 'Person' : view === 'city' ? 'City' : 'Month'}</th><th className="pb-num">Meets held</th><th className="pb-num">Spent</th><th className="pb-num">Electricians</th><th className="pb-num">A meet</th><th className="pb-num">App</th><th className="pb-num">Sites</th><th className="pb-num">Visited</th><th className="pb-num">Called</th><th className="pb-num">Took products</th><th className="pb-num">Cost / electrician</th><th className="pb-num">Cost / site</th><th className="pb-num">Cost / site sold</th><th className="pb-num">Commission</th></tr></thead>
                  <tbody>{rows.map((r) => (
                    <tr key={r.key}>
                      <td>{view === 'month' ? monthName(r.label) : r.label}{r.belowMin ? <> <Pill tone="warn">{r.belowMin} below {st.minElectricians}</Pill></> : null}</td>
                      <td className="pb-num">{r.meetsDone} / {r.meetsPlanned}</td><td className="pb-num">{inr(r.spend)}</td><td className="pb-num">{r.electricians}</td><td className="pb-num">{num1(r.electriciansPerMeet)}</td>
                      <td className="pb-num">{r.appDownloads}</td><td className="pb-num">{r.sites}</td><td className="pb-num">{r.visited}</td><td className="pb-num">{r.called}</td><td className="pb-num">{r.converted}</td>
                      <td className="pb-num">{inr(r.costPerElectrician)}</td><td className="pb-num">{inr(r.costPerSite)}</td><td className="pb-num">{inr(r.costPerConverted)}</td><td className="pb-num">{inr(r.commission)}</td>
                    </tr>
                  ))}</tbody>
                </table>
              </div>
            ) : <Empty title="Nothing in these months yet" />}
          </Card>
          <Card title="The five groups" sub="Sites interested in each group, and sites that took it.">
            <div style={scroll}>
              <table className="pb-table">
                <thead><tr><th>Group</th><th className="pb-num">Sites interested</th><th className="pb-num">Sites took it</th></tr></thead>
                <tbody>{d.byGroup.map((g: Row) => <tr key={g.key}><td><GroupTag me={me} k={g.key} /></td><td className="pb-num">{g.interested}</td><td className="pb-num">{g.taken}</td></tr>)}</tbody>
              </table>
            </div>
          </Card>
          {d.allTime && <Note>All time: {d.allTime.meets} meets, {d.allTime.electricians} electricians ({d.allTime.appDownloads} with our app), {d.allTime.sites} sites.</Note>}
        </>
      )}
    </div>
  );
}

function Commission({ me }: { me: Me }) {
  const [month, setMonth] = useState(me.today.slice(0, 7));
  const [d, setD] = useState<Row | null>(null);
  const [view, setView] = useState<'earner' | 'site'>('earner');
  useEffect(() => { setD(null); call(`/meet/commission?month=${month}`).then(setD).catch((e) => toast(e.message, 'bad')); }, [month]);
  return (
    <div style={{ display: 'grid', gap: 16 }}>
      <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between' }}>
        <MonthPicker month={month} setMonth={setMonth} />
        <Btn tone="primary" disabled={!d?.rows?.length} onClick={() => d && exportMultiSheetXlsx(`Electrician meet commission ${month}`, d.workbook)}>Download Excel</Btn>
      </div>
      {d && <Note>{inr(d.perGroup)} for each product group a site takes, as the office marks it after her follow-up (sales marked before a rate change keep their old rate). Paid to: <b>{me.earners[d.earner]}</b>. Both are in Settings.</Note>}
      {!d && <Spinner />}
      {d && !d.rows.length && <Empty title={`No sales marked in ${monthName(month)}`} sub="The office caller marks the groups a site took on the Calling page." />}
      {d && !!d.rows.length && (
        <>
          <Card title={`${inr(d.total)} for ${d.groups} group${d.groups === 1 ? '' : 's'} at ${d.sites} site${d.sites === 1 ? '' : 's'}`} right={<Seg<'earner' | 'site'> value={view} onChange={setView} options={[{ key: 'earner', label: 'By earner' }, { key: 'site', label: 'By site' }]} />}>
            <div style={scroll}>
              {view === 'earner' ? (
                <table className="pb-table">
                  <thead><tr><th>Earner</th><th className="pb-num">Sites</th><th className="pb-num">Groups</th><th className="pb-num">Commission</th></tr></thead>
                  <tbody>{d.earners.map((e: Row) => <tr key={`${e.kind}-${e.earner}`}><td>{e.earner}{e.phone ? <span style={{ color: 'var(--text-3)' }}> · {e.phone}</span> : null}</td><td className="pb-num">{e.sites}</td><td className="pb-num">{e.groups}</td><td className="pb-num"><b>{inr(e.amount)}</b></td></tr>)}</tbody>
                </table>
              ) : (
                <table className="pb-table">
                  <thead><tr><th>Site</th><th>Electrician</th><th>Groups taken</th><th className="pb-num">Commission</th><th>Earner</th></tr></thead>
                  <tbody>{d.bySite.map((s: Row) => <tr key={s.siteId}><td><b>{s.site}</b><div style={{ fontSize: 12, color: 'var(--text-3)' }}>{s.town}</div></td><td>{s.electrician}<div style={{ fontSize: 12, color: 'var(--text-3)' }}>{s.phone}</div></td><td>{s.groupNames}</td><td className="pb-num"><b>{inr(s.amount)}</b></td><td>{s.earner}</td></tr>)}</tbody>
                </table>
              )}
            </div>
          </Card>
          <Card title="Every sale marked">
            <div style={scroll}>
              <table className="pb-table">
                <thead><tr><th>Date</th><th>Earner</th><th>Site</th><th>Electrician</th><th>Groups</th><th className="pb-num">Amount</th><th>Note</th><th>Marked by</th></tr></thead>
                <tbody>{d.rows.map((r: Row, i: number) => <tr key={i}><td>{dmy(r.date)}</td><td>{r.earner}</td><td>{r.site}<div style={{ fontSize: 12, color: 'var(--text-3)' }}>{r.siteTown}</div></td><td>{r.electrician}<div style={{ fontSize: 12, color: 'var(--text-3)' }}>{r.phone}</div></td><td>{r.groups}</td><td className="pb-num">{inr(r.amount)}</td><td>{r.note}</td><td>{r.markedBy}</td></tr>)}</tbody>
              </table>
            </div>
          </Card>
        </>
      )}
    </div>
  );
}
function Team({ me }: { me: Me }) {
  const [staff, setStaff] = useState<Row[] | null>(null);
  const [users, setUsers] = useState<Row[]>([]);
  const [edit, setEdit] = useState<Row | null>(null);
  const load = () => call('/meet/staff').then((r) => setStaff(r.staff)).catch((e) => toast(e.message, 'bad'));
  useEffect(() => { load(); call('/meet/users').then((r) => setUsers(r.users)).catch(() => {}); }, []);
  const save = async () => {
    if (!edit) return;
    try { await post('/meet/staff', edit); toast('Saved.'); setEdit(null); load(); } catch (e: any) { toast(e.message, 'bad'); }
  };
  const login = (id: number | null) => { const u = users.find((x) => x.id === id); return u ? `${u.name} (${u.username}, ${u.role})` : null; };
  const meet = (staff || []).filter((s) => s.kind === 'meet' && s.active);
  const missing = me.groups.filter((g) => !meet.some((s) => s.grp === g.key));
  return (
    <div style={{ display: 'grid', gap: 16 }}>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <Btn tone="primary" onClick={() => setEdit({ name: '', kind: 'meet', grp: missing[0]?.key || 'lighting', region: '', userId: '', mobile: '', active: true })}>Add meet staff</Btn>
        <Btn onClick={() => setEdit({ name: '', kind: 'caller', userId: '', mobile: '', active: true })}>Add office caller</Btn>
      </div>
      {!!missing.length && staff && <Note tone="warn">No one yet for: {missing.map((g) => g.label).join(', ')}. One person per group.</Note>}
      <Note>Each person needs an app login to use the page on a phone or tablet. Make the login first (Staff logins), then link it here.</Note>
      {!staff && <Spinner />}
      {staff && !staff.length && <Empty title="No one on the meet team yet" />}
      {!!staff?.length && (
        <Card>
          <div style={scroll}>
            <table className="pb-table">
              <thead><tr><th>Name</th><th>Job</th><th>Group</th><th>State</th><th>Login</th><th>Mobile</th><th /></tr></thead>
              <tbody>{staff.map((s) => (
                <tr key={s.id} style={s.active ? undefined : { opacity: 0.5 }}>
                  <td><b>{s.name}</b>{!s.active && <> <Pill tone="mute">Left</Pill></>}</td>
                  <td>{s.kind === 'caller' ? 'Office caller' : 'Meet staff'}</td>
                  <td>{s.grp ? <GroupTag me={me} k={s.grp} /> : '-'}</td>
                  <td>{regionName(me, s.region) || '-'}</td>
                  <td>{login(s.userId) || <span style={{ color: 'var(--warn)' }}>Not linked</span>}</td>
                  <td>{s.mobile || '-'}</td>
                  <td><Btn small onClick={() => setEdit({ ...s, userId: s.userId || '' })}>Edit</Btn></td>
                </tr>
              ))}</tbody>
            </table>
          </div>
        </Card>
      )}
      {edit && (
        <Drawer title={edit.id ? `Change ${edit.name}` : edit.kind === 'caller' ? 'Add office caller' : 'Add meet staff'} onClose={() => setEdit(null)} footer={<><Btn onClick={() => setEdit(null)}>Close</Btn><Btn tone="primary" onClick={save}>Save</Btn></>}>
          <div style={{ display: 'grid', gap: 12 }}>
            <Field label="Name"><input className="pb-input" value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} /></Field>
            <Field label="Job"><Seg<string> value={edit.kind} onChange={(kind) => setEdit({ ...edit, kind })} options={[{ key: 'meet', label: 'Meet staff' }, { key: 'caller', label: 'Office caller' }]} /></Field>
            {edit.kind === 'meet' && (
              <>
                <Field label="Product group he shows">
                  <select className="pb-input" value={edit.grp || ''} onChange={(e) => setEdit({ ...edit, grp: e.target.value })}>{me.groups.map((g) => <option key={g.key} value={g.key}>{g.label}</option>)}</select>
                </Field>
                <Field label="State he works in">
                  <select className="pb-input" value={edit.region || ''} onChange={(e) => setEdit({ ...edit, region: e.target.value })}>
                    <option value="">Pick the state</option>
                    {me.regions.map((r) => <option key={r} value={r}>{regionName(me, r)}</option>)}
                  </select>
                </Field>
              </>
            )}
            <Field label="App login" hint="The login he signs in with. Only this login sees his meets and sites.">
              <select className="pb-input" value={edit.userId || ''} onChange={(e) => setEdit({ ...edit, userId: e.target.value ? Number(e.target.value) : '' })}>
                <option value="">Not linked yet</option>
                {users.map((u) => <option key={u.id} value={u.id}>{u.name} ({u.username}, {roleText(u.role)})</option>)}
              </select>
            </Field>
            <Field label="Mobile (optional)"><input className="pb-input" type="tel" value={edit.mobile || ''} onChange={(e) => setEdit({ ...edit, mobile: e.target.value })} /></Field>
            {edit.id && <label style={{ display: 'flex', gap: 8, alignItems: 'center' }}><input type="checkbox" checked={!edit.active} onChange={(e) => setEdit({ ...edit, active: !e.target.checked })} /> Has left (keeps his sites and history)</label>}
          </div>
        </Drawer>
      )}
    </div>
  );
}

function Settings({ me, onSaved }: { me: Me; onSaved: () => void }) {
  const [s, setS] = useState<Row>({ ...me.settings, viewerUrls: { ...me.settings.viewerUrls }, groupNames: { ...me.settings.groupNames } });
  const save = async () => {
    try { await post('/meet/settings', s); toast('Saved.'); onSaved(); } catch (e: any) { toast(e.message, 'bad'); }
  };
  const num = (k: string) => ({ className: 'pb-input', type: 'number', style: { width: 140 }, value: s[k], onChange: (e: React.ChangeEvent<HTMLInputElement>) => setS({ ...s, [k]: e.target.value }) });
  return (
    <div style={{ display: 'grid', gap: 16, maxWidth: 760 }}>
      <Note>A sale is what the office caller marks after her follow-up with the site. Who earns the commission is a starting value (the meet staff person); change it here.</Note>
      <Card pad title="Meet cost and size">
        <div style={{ display: 'grid', gap: 12 }}>
          <Field label="Money for one meet (Rs)" hint="A new meet starts with this; each meet can be changed on Meet plan."><input {...num('meetCost')} /></Field>
          <Field label="Electricians a meet" hint="Held meets below the fewest are flagged on the dashboard and the plan.">
            <span style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>fewest <input {...num('minElectricians')} style={{ width: 90 }} /> most <input {...num('maxElectricians')} style={{ width: 90 }} /></span>
          </Field>
        </div>
      </Card>
      <Card pad title="Commission">
        <div style={{ display: 'grid', gap: 12 }}>
          <Field label="Rupees for each product group a site takes" hint="Lighting only = 1 group; lighting + switches = 2 groups. A change applies to sales marked after it."><input {...num('commissionPerGroup')} /></Field>
          <Field label="Who earns it">
            <div style={{ display: 'grid', gap: 6 }}>
              {Object.entries(me.earners).map(([k, label]) => <label key={k} style={{ display: 'flex', gap: 8, alignItems: 'center' }}><input type="radio" name="earner" checked={s.earner === k} onChange={() => setS({ ...s, earner: k })} /> {label}</label>)}
            </div>
          </Field>
        </div>
      </Card>
      <Card pad title="Targets and plan rules">
        <div style={{ display: 'grid', gap: 12 }}>
          <Field label="Meets a month (whole team)"><input {...num('meetsPerMonthTarget')} /></Field>
          <Field label="Most visit days after a meet" hint="Owner: day 2, can stay day 3, that's max."><Seg<string> value={String(s.maxVisitDays)} onChange={(v) => setS({ ...s, maxVisitDays: Number(v) })} options={[{ key: '0', label: '0' }, { key: '1', label: '1' }, { key: '2', label: '2' }]} /></Field>
          <Field label="Visit days a new meet starts with"><Seg<string> value={String(s.defaultVisitDays)} onChange={(v) => setS({ ...s, defaultVisitDays: Number(v) })} options={[{ key: '0', label: '0' }, { key: '1', label: '1' }, { key: '2', label: '2' }]} /></Field>
          <Field label="Call again after (days)" hint="When the caller does not pick a date. No answer is always tomorrow."><input {...num('followUpDays')} /></Field>
        </div>
      </Card>
      <Card pad title="Product groups" sub="What your five groups are called on this page, in the sheets and on the phone.">
        <div style={{ display: 'grid', gap: 10, gridTemplateColumns: 'repeat(auto-fill, minmax(min(200px, 100%), 1fr))' }}>
          {me.groups.map((g, i) => <Field key={g.key} label={`Group ${i + 1}`}><input className="pb-input" maxLength={40} value={s.groupNames[g.key] ?? g.label} onChange={(e) => setS({ ...s, groupNames: { ...s.groupNames, [g.key]: e.target.value } })} /></Field>)}
        </div>
      </Card>
      <Card pad title="Show products links" sub="Where 'Show products' opens for each group: our website product pages with the 3D models.">
        <div style={{ display: 'grid', gap: 10 }}>
          {me.groups.map((g) => <Field key={g.key} label={g.label}><input className="pb-input" value={s.viewerUrls[g.key] || ''} onChange={(e) => setS({ ...s, viewerUrls: { ...s.viewerUrls, [g.key]: e.target.value } })} /></Field>)}
        </div>
      </Card>
      <div><Btn tone="primary" onClick={save}>Save settings</Btn>{me.settings.savedBy && <span style={{ marginLeft: 10, fontSize: 12, color: 'var(--text-3)' }}>Last saved by {me.settings.savedBy}</span>}</div>
    </div>
  );
}
