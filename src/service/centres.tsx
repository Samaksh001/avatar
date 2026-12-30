import React, { useEffect, useMemo, useState } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import { useService } from './store';
import type { ServiceLogin, Centre, Entry, CentreHealth, Shortage, TallyCheck } from './api';
import { fetchCentreHealth, fetchCentreTally, searchTallyLedgers } from './api';
import * as A from './actions';
import { newId } from './api';
import { IconPhone, IconChat, IconPlus, IconTruck } from './icons';
import { Page, Pill, Button, Card, Section, Row, List, Empty, Search, Field, Input, TextArea, Segmented, Note, Sheet, Chips, useRun, rupees, day, plural, isOpen, centreBalance, centreEarned, telLink, whatsappLink, LinkText, Qty, usedWords, entryWord } from './kit';
import { complaintStage, countComplaintStages } from '../utils/complaintStage';
import { fuzzyMatch } from './fuzzy';
import { TicketCard } from './complaints';
import { SendSparesSheet, OnTheWay, AskSparesSheet } from './stock';

const balanceWords = (b: number, own = false) => (Math.round(b) === 0 ? 'Settled' : b > 0 ? (own ? `You owe ${rupees(b)}` : `Owes ${rupees(b)}`) : (own ? `Office owes you ${rupees(-b)}` : `We owe ${rupees(-b)}`));

let healthCache: { at: number; data: { centres: CentreHealth[]; shortages: Shortage[]; companies?: { id: string; label: string }[] } } | null = null;
export const forgetCentreHealth = () => { healthCache = null; };
export function useCentreHealth() {
  const [health, setHealth] = useState(healthCache?.data || null);
  const [error, setError] = useState('');
  useEffect(() => {
    if (healthCache && Date.now() - healthCache.at < 60_000) return;
    let live = true;
    fetchCentreHealth().then((d) => { healthCache = { at: Date.now(), data: d }; if (live) setHealth(d); }).catch((e) => { if (live) setError((e as Error).message); });
    return () => { live = false; };
  }, []);
  return { health, error };
}
export const visitWords = (h: Pick<CentreHealth, 'daysToVisit'>) => (h.daysToVisit < 0 ? `Visit ${-h.daysToVisit} days late` : h.daysToVisit === 0 ? 'Visit due today' : `Next visit in ${h.daysToVisit} days`);
export const shortWords = (x: Pick<Shortage, 'out' | 'fresh' | 'perMonth' | 'runsOutInDays'>) => (x.out ? `None fresh left · uses ~${x.perMonth}/month` : `${x.fresh} fresh left · uses ~${x.perMonth}/month · lasts ~${x.runsOutInDays} days`);

export function ShortageList({ list, limit = 50 }: { list: Shortage[]; limit?: number }) {
  const nav = useNavigate();
  if (!list.length) return <Empty title="No centre is running short" sub="Every centre has enough fresh spares to last until its next visit." />;
  return <List>{list.slice(0, limit).map((x) => <Row key={`${x.centreId}-${x.spareId}`} title={<>{x.spare} <span className="font-normal text-[var(--text-3)]">· {x.centre}</span></>} sub={shortWords(x)} onClick={() => nav(`/s/centre/${x.centreId}?show=visits`)} right={<span className={x.out ? 'text-[var(--bad)]' : 'text-[var(--warn)]'}>{x.out ? 'Out' : 'Low'}</span>} rightSub={x.suggestGive ? `send ${x.suggestGive}` : undefined} />)}</List>;
}

function VisitsSection({ centre }: { centre: Centre }) {
  const { health, error } = useCentreHealth();
  const h = health?.centres.find((x) => x.id === centre.id);
  const [tally, setTally] = useState<TallyCheck | null>(null);
  const [tallyErr, setTallyErr] = useState('');
  useEffect(() => { fetchCentreTally(centre.id).then(setTally).catch((e) => setTallyErr((e as Error).message)); }, [centre.id]);
  if (error) return <Note tone="bad">{error}</Note>;
  if (!h) return <p className="text-[13.5px] text-[var(--text-3)]">Loading…</p>;
  const who = h.company ? `${h.companyLabel} pickup staff` : 'the pickup staff';
  return (
    <div>
      <Card className="p-4">
        <div className="flex items-center justify-between gap-2">
          <div className={`text-[15px] font-semibold ${h.overdue ? 'text-[var(--bad)]' : ''}`}>{visitWords(h)}</div>
          <Pill tone={h.company ? 'accent' : 'warn'}>{h.company ? h.companyLabel : 'No company set'}</Pill>
        </div>
        <div className="mt-1 text-[13px] text-[var(--text-3)]">Every {h.visitEveryDays} days by {who} · {h.lastVisit ? `last on ${day(h.lastVisit.at)} by ${h.lastVisit.by} (took ${h.lastVisit.usedCollected} used, left ${h.lastVisit.freshGiven} fresh)` : 'not visited yet'}</div>
        <div className="mt-3 grid grid-cols-3 gap-2 text-center">
          <div className="rounded-[12px] bg-[var(--surface-2)] py-2"><div className="s-num text-[20px] font-bold">{h.fresh}</div><div className="text-[12px] text-[var(--text-3)]">fresh</div></div>
          <div className="rounded-[12px] bg-[var(--surface-2)] py-2"><div className="s-num text-[20px] font-bold">{h.used}</div><div className="text-[12px] text-[var(--text-3)]">used to collect</div></div>
          <div className="rounded-[12px] bg-[var(--surface-2)] py-2"><div className={`s-num text-[20px] font-bold ${h.shortCount ? 'text-[var(--bad)]' : ''}`}>{h.shortCount}</div><div className="text-[12px] text-[var(--text-3)]">running short</div></div>
        </div>
      </Card>
      <Section title="Spares at this centre">
        {h.spares.length ? <List>{h.spares.map((x) => (
          <Row key={x.spareId} title={x.name} sub={x.perMonth ? `uses ~${x.perMonth} fresh a month${x.runsOutInDays != null ? ` · lasts ~${x.runsOutInDays} days` : ''}` : 'not used on a job lately'}
            right={<span className={x.short ? 'text-[var(--bad)]' : ''}>{x.fresh} fresh</span>} rightSub={`${x.used} used${x.short ? ' · short' : ''}`} />
        ))}</List> : <Empty title="No spares at this centre yet" />}
      </Section>
      <Section title="From Tally">
        {tallyErr ? <Note tone="bad">{tallyErr}</Note> : !tally ? <p className="text-[13.5px] text-[var(--text-3)]">Reading the Tally books…</p>
          : !tally.ok ? <Note tone="warn">{tally.error || 'Tally could not be read.'}</Note>
          : (
            <div>
              <p className="mb-2 text-[13px] text-[var(--text-3)]">{tally.bills ? `${plural(tally.bills, 'bill')} to “${tally.ledger}”${tally.lastAt ? `, last on ${tally.lastAt}` : ''}${tally.companies?.length ? ` (${tally.companies.join(', ')})` : ''}.` : `No bill to “${tally.ledger}” in Tally. Check the ledger name under Edit.`}</p>
              {tally.lines.length > 0 && <List>{tally.lines.slice(0, 40).map((l) => <Row key={l.item} title={l.item} sub={l.spareId ? `spare: ${l.spare}${l.returned ? ` · ${l.returned} came back` : ''}` : 'not on the spares list'} right={l.net} rightSub={`billed ${l.given}`} />)}</List>}
            </div>
          )}
      </Section>
    </div>
  );
}

export function CentresTab() {
  const { data } = useService();
  const nav = useNavigate();
  const { health } = useCentreHealth();
  const onlyShort = new URLSearchParams(useLocation().search).get('short') === '1';
  const [q, setQ] = useState('');
  const [show, setShow] = useState<'active' | 'off'>('active');
  const [adding, setAdding] = useState(false);
  const rows = data.serviceCentres.filter((c) => (show === 'active' ? c.active : !c.active))
    .filter((c) => fuzzyMatch(q, c.centreName, c.city, c.ownerName, c.mobile))
    .map((c) => { const s = countComplaintStages(data.complaints.filter((j) => j.assignedServiceCentreId === c.id).map((j) => j.status)); return { c, open: s.notSent + s.atCentre, toClose: s.toClose, balance: centreBalance(data.ledgerEntries, c) }; })
    .sort((a, b) => b.open - a.open || a.c.centreName.localeCompare(b.c.centreName));
  return (
    <Page title="Centres" action={<button type="button" onClick={() => setAdding(true)} aria-label="Add a centre" className="mr-1 grid h-11 w-11 place-items-center rounded-full bg-[var(--accent)] text-[var(--on-accent)]"><IconPlus width={20} height={20} /></button>}>
      <Search value={q} onChange={setQ} placeholder="Centre, town or owner" />
      <div className="mt-3"><Chips value={show} onChange={setShow} options={[{ key: 'active', label: 'Working', count: data.serviceCentres.filter((c) => c.active).length }, { key: 'off', label: 'Switched off', count: data.serviceCentres.filter((c) => !c.active).length }]} /></div>
      {onlyShort && health && <Section title="Running short before their next visit"><ShortageList list={health.shortages} /></Section>}
      <div className="mt-3 space-y-2.5">
        {rows.length ? rows.map(({ c, open, toClose, balance }) => (
          <Card key={c.id} onClick={() => nav(`/s/centre/${c.id}`)} className="p-4">
            <div className="flex items-start gap-3">
              <div className="min-w-0 flex-1">
                <div className="s-h break-words text-[16.5px]">{c.centreName}</div>
                <div className="break-words text-[13px] text-[var(--text-3)]">{[c.city, c.ownerName, c.mobile].filter(Boolean).join(' · ')}</div>
              </div>
              <div className="text-right">
                <div className="s-num text-[20px] font-bold leading-none">{open}</div>
                <div className="text-[11.5px] text-[var(--text-3)]">to do{toClose ? ` · ${toClose} to close` : ''}</div>
              </div>
            </div>
            <div className={`mt-2 text-[13px] font-semibold ${balance > 0 ? 'text-[var(--warn)]' : balance < 0 ? 'text-[var(--ok)]' : 'text-[var(--text-3)]'}`}>{balanceWords(balance)}</div>
            <CentreVisitLine h={health?.centres.find((x) => x.id === c.id)} />
          </Card>
        )) : <Empty title={q ? 'No centre matches' : 'No centres here'} />}
      </div>
      <CentreForm open={adding} onClose={() => setAdding(false)} />
    </Page>
  );
}

function CentreVisitLine({ h }: { h?: CentreHealth }) {
  if (!h) return null;
  return (
    <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-[12.5px] text-[var(--text-3)]">
      <Pill tone={h.company ? 'mute' : 'warn'}>{h.company ? h.companyLabel : 'No company'}</Pill>
      <span className={h.overdue ? 'font-semibold text-[var(--bad)]' : ''}>{visitWords(h)}</span>
      {h.shortCount > 0 && <span className="font-semibold text-[var(--bad)]">{plural(h.shortCount, 'spare')} running short</span>}
    </div>
  );
}

export function CentrePage() {
  const { id } = useParams();
  const { data, look, admin, me, act } = useService();
  const [login, setLogin] = useState<ServiceLogin | null>(null);
  const nav = useNavigate();
  const [show, setShow] = useState<'jobs' | 'spares' | 'visits' | 'account' | 'logins'>(new URLSearchParams(useLocation().search).get('show') === 'visits' ? 'visits' : 'jobs');
  const [sheet, setSheet] = useState<null | 'edit' | 'send' | 'ask' | 'login' | 'remove'>(null);
  const r = useRun();
  const c = look.centre.get(Number(id));
  if (!c) return <Page title="Centre" back><Empty title="This centre is not in the list" /></Page>;
  const jobs = data.complaints.filter((j) => j.assignedServiceCentreId === c.id);
  const open = jobs.filter(isOpen).sort((a, b) => b.updatedAt - a.updatedAt);
  const closed = jobs.filter((j) => !isOpen(j)).sort((a, b) => (b.closedAt || b.updatedAt) - (a.closedAt || a.updatedAt));
  const stock = data.spareStocks.filter((s) => s.locationType === 'SERVICE_CENTRE' && s.serviceCentreId === c.id && (s.freshQty || s.usedQty));
  const logins = (data.serviceLogins || []).filter((u) => u.serviceCentreId === c.id);
  const balance = centreBalance(data.ledgerEntries, c);
  return (
    <Page title={c.centreName} back action={<button type="button" onClick={() => setSheet('edit')} className="mr-1 min-h-[40px] px-3 text-[14px] font-semibold text-[var(--accent-text)]">Edit</button>}>
      <Card className="p-4">
        <div className="text-[13.5px] text-[var(--text-3)]">{[c.ownerName, c.city].filter(Boolean).join(' · ') || 'No owner written'}</div>
        {c.address && <div className="mt-0.5 text-[13.5px] text-[var(--text-3)]">{c.address}</div>}
        {!c.active && <div className="mt-2"><Pill tone="mute">Switched off</Pill></div>}
        <div className="mt-3 grid grid-cols-3 gap-2 text-center">
          <div className="rounded-[12px] bg-[var(--surface-2)] py-2"><div className="s-num text-[20px] font-bold">{open.filter((j) => complaintStage(j.status) === 'atCentre').length}</div><div className="text-[12px] text-[var(--text-3)]">to do{open.some((j) => complaintStage(j.status) === 'notSent') ? ` · ${open.filter((j) => complaintStage(j.status) === 'notSent').length} not sent` : ''}{open.some((j) => complaintStage(j.status) === 'toClose') ? ` · ${open.filter((j) => complaintStage(j.status) === 'toClose').length} to close` : ''}</div></div>
          <div className="rounded-[12px] bg-[var(--surface-2)] py-2"><div className="s-num text-[20px] font-bold">{closed.filter((j) => j.status === 'Closed').length}</div><div className="text-[12px] text-[var(--text-3)]">closed</div></div>
          <div className="rounded-[12px] bg-[var(--surface-2)] py-2"><div className={`s-num text-[17px] font-bold leading-[30px] ${balance > 0 ? 'text-[var(--warn)]' : balance < 0 ? 'text-[var(--ok)]' : ''}`}>{rupees(Math.abs(balance))}</div><div className="text-[12px] text-[var(--text-3)]">{Math.round(balance) === 0 ? 'settled' : balance > 0 ? 'they owe' : 'we owe'}</div></div>
        </div>
        {c.mobile && (
          <div className="mt-3 grid grid-cols-2 gap-2">
            <a href={telLink(c.mobile)} className="s-press inline-flex min-h-[44px] items-center justify-center gap-2 rounded-[var(--r-md)] border border-[var(--border)] font-semibold text-[var(--accent-text)]"><IconPhone width={18} height={18} />Call</a>
            <a href={whatsappLink(c.mobile)} target="_blank" rel="noreferrer" className="s-press inline-flex min-h-[44px] items-center justify-center gap-2 rounded-[var(--r-md)] border border-[var(--border)] font-semibold text-[var(--ok)]"><IconChat width={18} height={18} />WhatsApp</a>
          </div>
        )}
      </Card>
      <div className="mt-4"><Chips value={show} onChange={setShow} options={[{ key: 'jobs', label: 'Jobs', count: open.length }, { key: 'spares', label: 'Spares', count: stock.length }, { key: 'visits', label: 'Visits & Tally' }, { key: 'account', label: 'Account' }, { key: 'logins', label: 'Logins', count: logins.length }]} /></div>
      <div className="mt-3">
        {show === 'jobs' && (
          <div className="space-y-2.5">
            {open.length ? open.map((j) => <TicketCard key={j.id} c={j} showCentre={false} />) : <Empty title="No open jobs" />}
            {closed.length > 0 && <Section title={`Closed (${closed.length})`}><div className="space-y-2.5">{closed.slice(0, 20).map((j) => <TicketCard key={j.id} c={j} showCentre={false} />)}</div></Section>}
          </div>
        )}
        {show === 'spares' && (
          <div>
            <div className="grid grid-cols-2 gap-2"><Button small onClick={() => setSheet('send')}><IconTruck width={16} height={16} /> Send spares</Button><Button small tone="quiet" onClick={() => setSheet('ask')}>Request for them</Button></div>
            <Section title="On the way"><OnTheWay centreId={c.id} /></Section>
            <Section title="In their stock">{stock.length ? <List>{stock.map((s) => <Row key={s.spareId} title={look.spare.get(s.spareId)?.spareName || 'Spare'} right={<Qty n={s.freshQty} />} rightSub={usedWords(s.usedQty)} />)}</List> : <Empty title="No spares at this centre" />}</Section>
            <p className="mt-3 text-[13px] text-[var(--text-3)]">To count their stock or take used spares back, open Stock and pick this centre.</p>
          </div>
        )}
        {show === 'visits' && <VisitsSection centre={c} />}
        {show === 'account' && <AccountSection centre={c} />}
        {show === 'logins' && (
          <div>
            {!admin ? null : logins.length ? <List>{logins.map((u) => <Row key={u.id} title={u.name || u.login} sub={[u.login, u.mobile, u.lastSignIn ? `last sign in ${day(new Date(u.lastSignIn).getTime())}` : 'not used yet'].filter(Boolean).join(' · ')} right={<Pill tone={u.active ? 'ok' : 'mute'}>{u.active ? 'On' : 'Off'}</Pill>} onClick={() => setLogin(u)} />)}</List> : <Empty title="No login for this centre yet" />}
            {admin ? <div className="mt-3"><Button tone="quiet" onClick={() => setSheet('login')}><IconPlus width={17} height={17} /> Make a login</Button></div> : <p className="mt-3 text-[13px] text-[var(--text-3)]">Only an admin can see, make or change logins.</p>}
          </div>
        )}
      </div>
      {admin && (
        <div className="mt-8">
          {r.error && <div className="mb-2"><Note tone="bad">{r.error}</Note></div>}
          <Button tone="danger" disabled={r.busy} onClick={() => { if (window.confirm(`Remove ${c.centreName}? Its jobs and account stay; it is switched off and hidden.`)) r.run(() => act(A.removeCentre(data, me, c.id)), 'Centre removed.', () => nav('/s/centres')); }}>Remove this centre</Button>
        </div>
      )}
      <CentreForm open={sheet === 'edit'} centre={c} onClose={() => setSheet(null)} />
      <SendSparesSheet open={sheet === 'send'} centreId={c.id} onClose={() => setSheet(null)} />
      <AskSparesSheet open={sheet === 'ask'} centreId={c.id} onClose={() => setSheet(null)} />
      <LoginForm open={sheet === 'login'} centre={c} onClose={() => setSheet(null)} />
      {login && <LoginSheet login={login} onClose={() => setLogin(null)} />}
    </Page>
  );
}

function AccountSection({ centre, own = false }: { centre: Centre; own?: boolean }) {
  const { data, me, office, admin, act } = useService();
  const [sheet, setSheet] = useState<null | 'pay' | 'adjust'>(null);
  const [n, setN] = useState(60);
  const r = useRun();
  const entries = useMemo(() => {
    const list = data.ledgerEntries.filter((e) => e.serviceCentreId === centre.id).sort((a, b) => a.createdAt - b.createdAt);
    let run = centre.openingBalance || 0;
    return list.map((e) => { run += e.entryType === 'DEBIT' ? e.amount : -e.amount; return { e, run }; }).reverse();
  }, [data.ledgerEntries, centre]);
  const balance = centreBalance(data.ledgerEntries, centre);
  const credits = entries.filter(({ e }) => e.entryType === 'CREDIT').reduce((s, { e }) => s + e.amount, 0);
  const debits = entries.filter(({ e }) => e.entryType === 'DEBIT').reduce((s, { e }) => s + e.amount, 0);
  const remove = (e: Entry) => { if (window.confirm(`Delete this ${rupees(e.amount)} entry? It is kept on the server as removed.`)) r.run(() => act(A.deleteEntry(data, me, e.id)), 'Entry deleted.'); };
  const earned = centreEarned(data.ledgerEntries, centre);
  const earnedMonth = centreEarned(data.ledgerEntries, centre, new Date(new Date().getFullYear(), new Date().getMonth(), 1).getTime());
  return (
    <div>
      <Card className="p-4">
        <div className="s-eyebrow">{own ? 'You earned' : 'Earned from jobs'}</div>
        <div className="s-num mt-1 text-[30px] font-bold text-[var(--ok)]">{rupees(earned)}</div>
        <div className="mt-0.5 text-[13px] text-[var(--text-3)]">{rupees(earnedMonth)} this month · job payouts</div>
        <div className={`mt-2 text-[13.5px] font-semibold ${balance > 0 ? 'text-[var(--warn)]' : balance < 0 ? 'text-[var(--ok)]' : 'text-[var(--text-3)]'}`}>Balance: {balanceWords(balance, own)}</div>
        <div className="mt-2 grid grid-cols-3 gap-2 text-[12.5px] text-[var(--text-3)]">
          <div><div className="s-num text-[14px] font-semibold text-[var(--text)]">{rupees(centre.openingBalance || 0)}</div>opening</div>
          <div><div className="s-num text-[14px] font-semibold text-[var(--text)]">{rupees(debits)}</div>{own ? 'charged to you' : 'charged'}</div>
          <div><div className="s-num text-[14px] font-semibold text-[var(--text)]">{rupees(credits)}</div>{own ? 'paid / earned' : 'paid / credited'}</div>
        </div>
        {office && <div className="mt-3 grid grid-cols-2 gap-2"><Button small onClick={() => setSheet('pay')}>Record payment</Button><Button small tone="quiet" onClick={() => setSheet('adjust')}>Adjustment</Button></div>}
      </Card>
      {r.error && <div className="mt-2"><Note tone="bad">{r.error}</Note></div>}
      <Section title="Statement">
        {entries.length ? (
          <List>
            {entries.slice(0, n).map(({ e, run }) => (
              <Row key={e.id} title={e.remarks || entryWord(e.sourceType)} sub={<>{day(e.createdAt)} · {entryWord(e.sourceType)} · {balanceWords(run, own).toLowerCase()}{admin && <> · <button type="button" onClick={() => remove(e)} className="font-semibold text-[var(--bad)]">delete</button></>}</>}
                right={<span className={e.entryType === 'CREDIT' ? 'text-[var(--ok)]' : ''}>{e.entryType === 'CREDIT' ? '−' : '+'}{rupees(e.amount)}</span>} rightSub={e.entryType === 'CREDIT' ? 'credit' : 'debit'} />
            ))}
          </List>
        ) : <Empty title="No entries yet" sub="Job fees are credited when a job closes." />}
        {entries.length > n && <div className="mt-2"><Button tone="quiet" onClick={() => setN(n + 60)}>Show older</Button></div>}
      </Section>
      <EntrySheet open={sheet === 'pay'} kind="PAYMENT" centre={centre} onClose={() => setSheet(null)} />
      <EntrySheet open={sheet === 'adjust'} kind="ADJUSTMENT" centre={centre} onClose={() => setSheet(null)} />
    </div>
  );
}

function EntrySheet({ open, kind, centre, onClose }: { open: boolean; kind: 'PAYMENT' | 'ADJUSTMENT'; centre: Centre; onClose: () => void }) {
  const { data, me, act } = useService();
  const [amount, setAmount] = useState('');
  const [type, setType] = useState<'DEBIT' | 'CREDIT'>(kind === 'PAYMENT' ? 'CREDIT' : 'DEBIT');
  const [how, setHow] = useState<'Cash' | 'Bank' | 'Credit note'>('Bank');
  const [note, setNote] = useState('');
  const r = useRun();
  const save = () => {
    const a = Number(amount);
    if (!Number.isFinite(a) || a <= 0) { r.setError('Type the amount.'); return; }
    const remarks = kind === 'PAYMENT' ? `Payment (${how})${note.trim() ? `: ${note.trim()}` : ''}` : note.trim();
    if (kind === 'ADJUSTMENT' && !remarks) { r.setError('Write what it is for.'); return; }
    r.run(() => act(A.accountEntry(data, me, centre.id, kind === 'PAYMENT' ? 'CREDIT' : type, kind, a, remarks)), 'Saved to the account.', () => { setAmount(''); setNote(''); onClose(); });
  };
  return (
    <Sheet open={open} onClose={onClose} title={kind === 'PAYMENT' ? 'Record a payment' : 'Account adjustment'} footer={<div className="pb-1"><Button disabled={r.busy} onClick={save}>Save</Button></div>}>
      <p className="mb-3 text-[13.5px] text-[var(--text-3)]">{centre.centreName}</p>
      <Field label="Amount (₹)"><Input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} className="s-num text-[20px]" /></Field>
      {kind === 'PAYMENT'
        ? <Field label="Paid by" hint="A payment to the centre lowers what they owe."><Segmented value={how} onChange={setHow} options={[{ key: 'Bank', label: 'Bank' }, { key: 'Cash', label: 'Cash' }, { key: 'Credit note', label: 'Credit note' }]} /></Field>
        : <Field label="Which way"><Segmented value={type} onChange={setType} options={[{ key: 'DEBIT', label: 'They owe more' }, { key: 'CREDIT', label: 'They owe less' }]} /></Field>}
      <Field label={kind === 'PAYMENT' ? 'Reference (optional)' : 'What is it for?'}><Input value={note} onChange={(e) => setNote(e.target.value)} /></Field>
      {r.error && <Note tone="bad">{r.error}</Note>}
    </Sheet>
  );
}

export function CentreForm({ open, centre, onClose }: { open: boolean; centre?: Centre; onClose: () => void }) {
  const { data, me, act } = useService();
  const blank: Centre = { id: 0, centreName: '', ownerName: '', mobile: '', address: '', city: '', active: true, openingBalance: 0 };
  const [f, setF] = useState<Centre>(centre || blank);
  const [opening, setOpening] = useState(String(centre?.openingBalance ?? 0));
  const [every, setEvery] = useState(String(centre?.visitEveryDays || 60));
  const [found, setFound] = useState<{ name: string; firm: string }[] | null>(null);
  const companies = useCentreHealth().health?.companies || [];
  const only = companies.length === 1 ? companies[0].id : '';
  const company = f.company || only;
  const r = useRun();
  React.useEffect(() => { if (open) { setF(centre || blank); setOpening(String(centre?.openingBalance ?? 0)); setEvery(String(centre?.visitEveryDays || 60)); setFound(null); } }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  const findLedger = () => {
    const q = (f.tallyLedger || f.centreName).trim();
    if (!company) { r.setError('Pick the company first: the ledger is looked up in that company’s Tally.'); return; }
    searchTallyLedgers(company, q).then((x) => { if (!x.ok) r.setError(x.error || 'Tally could not be read.'); else { r.setError(''); setFound(x.rows); } }).catch((e) => r.setError((e as Error).message));
  };
  const set = (k: keyof Centre) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setF({ ...f, [k]: e.target.value });
  const save = () => {
    if (!f.centreName.trim()) { r.setError('Write the centre’s name.'); return; }
    const ob = Number(opening || 0);
    if (!Number.isFinite(ob)) { r.setError('The opening balance should be a number.'); return; }
    const days = Number(every || 60);
    if (!Number.isFinite(days) || days < 7 || days > 365) { r.setError('Visit every 7 to 365 days.'); return; }
    const row = { ...f, id: centre?.id || newId(), centreName: f.centreName.trim(), openingBalance: ob, company, tallyLedger: (f.tallyLedger || '').trim(), tallyFirm: f.tallyFirm || '', visitEveryDays: days };
    r.run(() => act(A.saveCentre(data, me, row)), centre ? 'Centre saved.' : 'Centre added.', () => { forgetCentreHealth(); onClose(); });
  };
  return (
    <Sheet open={open} onClose={onClose} title={centre ? 'Edit centre' : 'Add a centre'} footer={<div className="pb-1"><Button disabled={r.busy} onClick={save}>Save</Button></div>}>
      <Field label="Centre name"><Input value={f.centreName} onChange={set('centreName')} /></Field>
      <Field label="Owner"><Input value={f.ownerName} onChange={set('ownerName')} /></Field>
      <Field label="Phone"><Input inputMode="tel" value={f.mobile} onChange={set('mobile')} /></Field>
      <Field label="Address"><TextArea value={f.address} onChange={set('address')} rows={2} /></Field>
      <Field label="Town / city"><Input value={f.city} onChange={set('city')} /></Field>
      <Field label="Opening balance (₹)" hint="What they owed when they started. Minus if we owed them."><Input inputMode="decimal" value={opening} onChange={(e) => setOpening(e.target.value)} /></Field>
      {centre && <Field label="Working?"><Segmented value={f.active ? 'on' : 'off'} onChange={(v) => setF({ ...f, active: v === 'on' })} options={[{ key: 'on', label: 'Working' }, { key: 'off', label: 'Switched off' }]} /></Field>}
      {companies.length > 1 && <Field label="Company" hint="Whose pickup staff visit this centre. Each company sees only its own centres.">
        <Segmented value={f.company || ''} onChange={(v) => { setF({ ...f, company: v, tallyFirm: '' }); setFound(null); }} options={[...companies.map((c) => ({ key: c.id, label: c.label })), { key: '', label: 'Not set' }]} />
      </Field>}
      <Field label="Tally ledger" hint="The centre’s ledger in that company’s Tally, so its bills can be read.">
        <div className="flex gap-2">
          <div className="min-w-0 flex-1"><Input value={f.tallyLedger || ''} onChange={(e) => { setF({ ...f, tallyLedger: e.target.value, tallyFirm: '' }); setFound(null); }} placeholder={f.centreName || 'Ledger name'} /></div>
          <div className="w-[96px] shrink-0"><Button small tone="quiet" onClick={findLedger}>Find</Button></div>
        </div>
      </Field>
      {found && (found.length
        ? <div className="-mt-1 mb-3"><List>{found.slice(0, 8).map((x) => <Row key={x.name} title={x.name} sub={x.firm} onClick={() => { setF({ ...f, tallyLedger: x.name, tallyFirm: x.firm }); setFound(null); }} />)}</List></div>
        : <div className="-mt-1 mb-3"><Note tone="warn">No ledger like that in Tally. Try a shorter part of the name.</Note></div>)}
      <Field label="Visit every (days)" hint="The pickup staff collect used spares and leave fresh ones. 60 days = every 2 months."><Input inputMode="numeric" value={every} onChange={(e) => setEvery(e.target.value.replace(/\D/g, '').slice(0, 3))} /></Field>
      {r.error && <Note tone="bad">{r.error}</Note>}
    </Sheet>
  );
}

function LoginForm({ open, centre, onClose }: { open: boolean; centre: Centre; onClose: () => void }) {
  const { act } = useService();
  const [f, setF] = useState({ name: '', login: '', password: '', mobile: '' });
  const r = useRun();
  const save = () => {
    if (!f.name.trim() || !f.login.trim()) { r.setError('Write a name and a login.'); return; }
    if (!/^[a-z0-9][a-z0-9._-]{2,63}$/.test(f.login.trim().toLowerCase())) { r.setError('A login is 3 or more small letters or numbers, no spaces (e.g. centre02).'); return; }
    if (f.password.length < 8) { r.setError('The password needs at least 8 characters.'); return; }
    r.run(() => act(A.makeLogin(f.name.trim(), f.login.trim().toLowerCase(), f.password, centre.id, f.mobile.trim())), 'Login made. Give it to the centre.', () => { setF({ name: '', login: '', password: '', mobile: '' }); onClose(); });
  };
  return (
    <Sheet open={open} onClose={onClose} title="Make a login" footer={<div className="pb-1"><Button disabled={r.busy} onClick={save}>Make login</Button></div>}>
      <p className="mb-3 text-[13.5px] text-[var(--text-3)]">For {centre.centreName}. It opens only this centre’s jobs.</p>
      <Field label="Person’s name"><Input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
      <Field label="Login"><Input autoCapitalize="none" value={f.login} onChange={(e) => setF({ ...f, login: e.target.value })} placeholder="e.g. centre02" /></Field>
      <Field label="Password" hint="At least 8 characters. Tell it to them yourself."><Input type="password" autoComplete="new-password" value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} /></Field>
      <Field label="Phone (optional)"><Input inputMode="tel" value={f.mobile} onChange={(e) => setF({ ...f, mobile: e.target.value })} /></Field>
      {r.error && <Note tone="bad">{r.error}</Note>}
    </Sheet>
  );
}

function LoginSheet({ login, onClose }: { login: ServiceLogin; onClose: () => void }) {
  const { act } = useService();
  const [password, setPassword] = useState('');
  const r = useRun();
  const reset = () => {
    if (password.length < 8) { r.setError('The password needs at least 8 characters.'); return; }
    r.run(() => act(A.changeLogin(login.id, { password })), 'New password saved. Tell it to them yourself.', onClose);
  };
  return (
    <Sheet open onClose={onClose} title={login.name || login.login} footer={<div className="pb-1"><Button disabled={r.busy || !password} onClick={reset}>Save new password</Button></div>}>
      <p className="mb-3 text-[13.5px] text-[var(--text-3)]">Login {login.login}. {login.active ? 'It works now.' : 'It is switched off: they cannot sign in.'}</p>
      <Field label="New password" hint="At least 8 characters. Their old password stops working."><Input type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} /></Field>
      {r.error && <Note tone="bad">{r.error}</Note>}
      <div className="mt-4"><Button tone={login.active ? 'danger' : 'quiet'} disabled={r.busy} onClick={() => r.run(() => act(A.changeLogin(login.id, { active: !login.active })), login.active ? 'Login switched off.' : 'Login switched on.', onClose)}>{login.active ? 'Switch this login off' : 'Switch this login on'}</Button></div>
    </Sheet>
  );
}

export function CentreAccountTab() {
  const { look, myCentre, data } = useService();
  const centre = myCentre ? look.centre.get(myCentre) : undefined;
  const jobs = data.complaints.filter((j) => j.assignedServiceCentreId === myCentre && j.status === 'Closed');
  const month = jobs.filter((j) => (j.closedAt || 0) >= new Date(new Date().getFullYear(), new Date().getMonth(), 1).getTime());
  if (!centre) return <Page title="Account"><Empty title="No centre is set for this login" sub="Ask the office to choose your centre." /></Page>;
  return (
    <Page title="Account">
      <AccountSection centre={centre} own />
      <p className="mt-4 text-center text-[13px] text-[var(--text-3)]">{plural(month.length, 'job')} closed this month · {plural(jobs.length, 'job')} in all</p>
    </Page>
  );
}

export { LinkText };
