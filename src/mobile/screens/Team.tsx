import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useApp } from '../../app/store';
import { useAuth } from '../../app/useAuth';
import { retailerIdFor } from '../retailerId';
import type { AttendanceRow, VisitRow } from '../../types/fieldForce';
import { useAsync } from '../../app/useAsync';
import { teamRepo } from '../../data/repositories/teamRepo';
import { salesTargetsRepo } from '../../data/repositories/salesTargetsRepo';
import { fieldForceRepo } from '../../data/repositories/fieldForceRepo';
import { indiaIsoDate, indiaYmd } from '../../utils/indiaDate';
import { visitOrderWord } from '../../utils/visitOrder';
import { StatTile, MCard, ListRow, SectionTitle, Skeleton, EmptyState, InlineError, Pill } from '../ui';
import { inr, pct } from '../../utils/format';
import { useRegisterRefresh } from '../usePullToRefresh';
import { currentSalesTargets, nameKey, targetPct, targetTone } from '../components/salesmanTarget';

const indiaTime = (at: string) => new Date(at).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Kolkata' });

const timeOf = (value: string | null) => { const d = value ? new Date(value) : null; return d && !Number.isNaN(d.getTime()) ? d.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata' }) : ''; };

function FieldPerson({ row, visits, visitsKnown }: { row: AttendanceRow; visits: VisitRow[]; visitsKnown: boolean }) {
  const [open, setOpen] = useState(false);
  const nav = useNavigate();
  const list = [...visits].sort((a, b) => String(a.time_in || a.created_at).localeCompare(String(b.time_in || b.created_at)));
  const now = row.check_out_time ? undefined : list.find((v) => !v.time_out);
  const last = list[list.length - 1];
  const since = timeOf(row.check_in_time);
  const where = !visitsKnown ? '' : now ? `At ${now.retailer_ledger_name} since ${timeOf(now.time_in || now.created_at)}`
    : last ? `Last shop: ${last.retailer_ledger_name}${last.time_out ? `, left ${timeOf(last.time_out)}` : ''}` : 'No shop visited yet today';
  const map = row.check_in_lat != null && row.check_in_lng != null ? `https://www.google.com/maps?q=${row.check_in_lat},${row.check_in_lng}` : '';
  return (
    <div className="border-b border-[var(--border-soft)] last:border-0">
      <ListRow title={row.user_name || row.salesman || 'Salesman'}
        subtitle={<><span className="block">{row.check_out_time ? `Checked out ${timeOf(row.check_out_time)}` : `In the field${since ? ` since ${since}` : ''}`}</span>{where && <span className="block font-semibold text-[var(--text-2)]">{where}</span>}</>}
        right={visitsKnown ? `${list.length} visit${list.length === 1 ? '' : 's'}` : undefined} tone={row.check_out_time ? undefined : 'green'}
        onClick={list.length || map ? () => setOpen((v) => !v) : undefined} />
      {open && (
        <div className="space-y-1 px-4 pb-3">
          {list.map((v) => (
            <button key={v.id} type="button" onClick={() => nav(`/m/retailer/${encodeURIComponent(retailerIdFor(v.firm, v.retailer_ledger_name))}`)} className="block min-h-11 w-full text-left text-[13px] active:bg-[var(--surface-3)]">
              <span className="block break-words font-semibold text-[var(--accent-text)]">{v.retailer_ledger_name}</span>
              <span className="text-[var(--text-3)]">{timeOf(v.time_in || v.created_at)}{v.time_out ? ` to ${timeOf(v.time_out)} · ${v.order_created ? 'order taken' : visitOrderWord(v).toLowerCase()}` : ' · there now'}</span>
            </button>
          ))}
          {map && <a href={map} target="_blank" rel="noreferrer" className="flex min-h-11 items-center text-[13px] font-semibold text-[var(--accent-text)]">Where he checked in (map)</a>}
        </div>
      )}
    </div>
  );
}

export default function Team() {
  const { firm } = useApp();
  const combinedEligible = useAuth((s) => s.combinedEligible);
  const nav = useNavigate();
  const team = useAsync(() => teamRepo.summary(firm), [firm]);
  const targets = useAsync(() => salesTargetsRepo.list(firm, 'salesman'), [firm]);
  const today = indiaYmd();
  const attendance = useAsync(() => fieldForceRepo.attendance({ date: today }), [firm, today]);
  const visits = useAsync(() => fieldForceRepo.visits({ firm: combinedEligible ? '__combined__' : firm, month: indiaIsoDate().slice(0, 7) }), [firm, today, combinedEligible]);

  useRegisterRefresh(() => { team.reload(); targets.reload(); attendance.reload(); visits.reload(); });

  if (team.loading && !team.data) return <Skeleton rows={6} />;
  if (team.error) return <InlineError error={team.error} onRetry={team.reload} />;
  const data = team.data;
  const present = (attendance.data?.rows || []).filter((row) => !!row.check_in_time);
  const visitsToday = (visits.data?.rows || []).filter((row) => String(row.visit_date || '').slice(0, 10).replace(/\D/g, '') === today);
  const fieldToday = (
    <div>
      <SectionTitle>Today in the field</SectionTitle>
      <MCard>
        {attendance.loading ? <Skeleton rows={2} />
          : attendance.error ? <div className="p-3"><InlineError error={attendance.error} onRetry={attendance.reload} /></div>
          : present.length === 0 ? <div className="p-3"><EmptyState title="Nobody has checked in yet today" /></div>
          : present.map((row) => <FieldPerson key={row.id} row={row} visitsKnown={!!visits.data} visits={visitsToday.filter((v) => Number(v.user_id) === Number(row.user_id))} />)}
      </MCard>
    </div>
  );
  if (!data || data.everyone) return (
    <div className="space-y-4">
      {fieldToday}
      <EmptyState title="Sales and dues by salesman are on the office pages" sub="The salesman list here is for a senior salesman's own team. The office sees everyone on the People and Field team pages." />
    </div>
  );

  const members = data.members || [];
  const totals = data.totals || { salesmen: 0, shops: 0, sales: 0, due: 0, owing: 0 };
  const targetBy = currentSalesTargets(targets.data?.rows);
  const targetOf = (m: { name: string; tallyGroup: string }) => targetBy.get(nameKey(m.name)) || (m.tallyGroup ? targetBy.get(nameKey(m.tallyGroup)) : undefined);
  const juniors = members.filter((m) => !m.self);
  const withPromises = members.filter((m) => m.promises.made > 0);

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-2.5">
        <StatTile label="Team sales" value={inr(totals.sales)} tone="green" />
        <StatTile label="Team outstanding" value={inr(totals.due)} sub={totals.owing ? `${totals.owing} shops owe` : undefined} tone="red" onClick={() => nav('/m/credit')} />
        <StatTile label="Team shops" value={totals.shops} tone="blue" onClick={() => nav('/m/retailers')} />
        <StatTile label="Salesmen" value={totals.salesmen} tone="purple" />
      </div>

      <div>
        <SectionTitle>Each salesman</SectionTitle>
        <MCard>
          {members.length === 0 ? (
            <div className="p-3"><EmptyState title="No salesmen report to you yet" sub="Ask the office to set you as their senior on the People page." /></div>
          ) : members.map((m) => {
            const t = targetOf(m);
            const today = m.today.checkInTime ? `${m.today.checkedIn ? `In the field since ${indiaTime(m.today.checkInTime)}` : 'Checked out'} · ${m.today.visits} visit${m.today.visits === 1 ? '' : 's'}` : 'Not checked in today';
            return (
              <ListRow key={m.userId} title={`${m.name}${m.self ? ' (you)' : ''}`}
                subtitle={<span>
                  {m.leadsOnly ? <>{m.self ? 'You lead this team' : 'Leads a team'}, with no shops of {m.self ? 'your' : 'his'} own · {today}</> : m.problem ? <span className="font-semibold text-[var(--warn)]">{m.problem}</span> : <>
                    {t && <><b className={`font-semibold ${targetTone(t)}`}>Target {targetPct(t)}%</b> · </>}
                    {m.shops} shop{m.shops === 1 ? '' : 's'}{m.owing ? ` · ${m.owing} owe` : ''} · {today}
                  </>}
                </span>}
                right={inr(m.sales)} rightSub={m.due > 0 ? `${inr(m.due)} due` : 'nothing due'} tone={m.due > 0 ? 'red' : 'green'}
                onClick={m.shops ? () => nav(`/m/retailers?${new URLSearchParams({ member: String(m.userId), salesman: m.name }).toString()}`) : undefined} />
            );
          })}
        </MCard>
        {juniors.length > 0 && <div className="mt-1 px-1 text-[12px] text-[var(--text-4)]">A salesman's shops are his Tally group's shops (with its route groups) and the shops the office gave him by hand.</div>}
      </div>

      <div>
        <SectionTitle>Payment promises</SectionTitle>
        <MCard>
          {withPromises.length === 0 ? <div className="p-3"><EmptyState title="No payment promises from your team" /></div> : withPromises.map((m) => (
            <ListRow key={m.userId} title={`${m.name}${m.self ? ' (you)' : ''}`}
              subtitle={<span>{m.promises.made} promise{m.promises.made === 1 ? '' : 's'} · {m.promises.kept} kept · {m.promises.broken} broken{m.promises.open ? ` · ${m.promises.open} open` : ''}</span>}
              right={m.promises.reliability != null ? <Pill tone={m.promises.reliability >= 70 ? 'green' : m.promises.reliability >= 40 ? 'amber' : 'red'}>{pct(m.promises.reliability)}</Pill> : undefined}
              rightSub={m.promises.keptValue ? `${inr(m.promises.keptValue)} kept` : undefined} />
          ))}
        </MCard>
      </div>

      {(data.topShops || []).length > 0 && (
        <div>
          <SectionTitle action={<button onClick={() => nav('/m/retailers')} className="text-[12px] font-semibold text-[var(--accent-text)]">All →</button>}>Top team shops</SectionTitle>
          <MCard>
            {(data.topShops || []).map((r) => (
              <ListRow key={r.id} title={r.ledgerName} subtitle={r.ownerName} right={inr(r.totalSales)} rightSub={r.outstanding > 0 ? `${inr(r.outstanding)} due` : undefined} tone={r.outstanding > 0 ? 'red' : 'green'} onClick={() => nav(`/m/retailer/${encodeURIComponent(r.id)}`)} />
            ))}
          </MCard>
        </div>
      )}
    </div>
  );
}
