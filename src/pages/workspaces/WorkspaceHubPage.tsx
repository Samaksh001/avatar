import React, { useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useApp } from '../../app/store';
import { MODULE_CLUSTERS, type ModuleCluster } from '../../app/moduleClusters';
import { NAV, filterNavByRole, type NavItem, type NavSection } from '../../app/nav';
import { useAuth } from '../../app/useAuth';
import { useAsync } from '../../app/useAsync';
import { dispatchRepo, shortageRepo } from '../../data/repositories/dispatchShortageRepo';
import { retailerRepo } from '../../data/repositories/retailerRepo';
import {
  IconArrow, IconBox, IconGrid, IconMap, IconSearch, IconShield,
  IconUsers, IconWallet,
} from '../../components/ui/Icons';
import { IconTile } from '../../components/ui/IconTile';

type HubId = 'customers' | 'products' | 'money' | 'expenses' | 'service' | 'meet' | 'insights' | 'control' | 'older';

const HUBS: Record<HubId, { title: string; blurb: string }> = {
  customers: { title: 'Customers & Sales', blurb: 'Who buys, every order in flight, and what the field team is set to do.' },
  products: { title: 'Products & Supply', blurb: 'Catalogue, stock and what to buy next.' },
  money: { title: 'Money', blurb: 'Receivables, payables and the collection floor.' },
  expenses: { title: 'Expenses & Service Cost', blurb: 'Every rupee of cost against sales, per firm and salesman, and what after-sales service costs.' },
  service: { title: 'Service & Field', blurb: 'Every conversation with a retailer: WhatsApp, the retailer app, scan and chat.' },
  meet: { title: 'Electrician Meet', blurb: 'Meets city by city, the electricians who came and their sites, next-day visits, the office follow-up and the commission.' },
  insights: { title: 'Insights', blurb: 'Geography, market, forecast and the AI Command Centre.' },
  control: { title: 'Control', blurb: 'People, devices, audit, sync and system health.' },
  older: { title: 'Older pages', blurb: 'Pages almost nobody opens, and copies of other pages. Kept here so nothing is lost.' },
};

const HUB_ICON: Record<HubId, React.ElementType> = {
  customers: IconUsers, products: IconBox, money: IconWallet, expenses: IconWallet,
  service: IconGrid, meet: IconUsers, insights: IconMap, control: IconShield, older: IconGrid,
};

const CLUSTER_COPY: Record<string, string> = {
  'order-workspace': 'Draft order, Tally order, billing and dispatch in one fulfilment hierarchy.',
  retailer: 'One retailer, four questions: who they are, how they buy, whether they went quiet, and whether the books agree.',
  stock: 'One closing-stock dataset viewed by item, movement, group, category or inactivity.',
  'product-intel': 'Classify, forecast and plan what to buy next from the same product record.',
  'transaction-reports': 'The same transaction report with the voucher type changed.',
  outstanding: 'What you are owed and what you owe, aged through the same buckets.',
  comparisons: 'Compare the same measures by month or by firm.',
  credit: 'Limits, holds and exposure, plus the editor that sets limits in bulk.',
  collections: 'Chase, receive and confirm balances through one collections flow.',
  geography: 'Distribution, territory, city, market and cross-sell views over the same geography.',
  service: 'One lifecycle from complaint and evidence to replacement and closure.',
  tasks: 'Assigned work, product tasks, points and gifts in one place.',
  conversations: 'Retailer WhatsApp threads and internal staff conversations.',
  'ai-bench': 'Model settings, parser debugging and training over one AI stack.',
  system: 'Tally bridge, offline queue, data quality, health and API spend.',
  people: 'Who has access, what they may do and which devices are enrolled.',
};

const ITEM_COPY: Record<string, string> = {
'/sales-targets': 'Targets per salesman and firm, with live attainment.',
'/schemes': 'Running schemes, retailer eligibility and earned benefits.',
'/distribution-scheme': 'The 4% distribution markup: top-shop growth bonus and the salesman budget.',
'/advertisement': 'Advertisement requests, approvals and dispatch requirements.',
'/field-force': 'Attendance, routes actually walked and visit evidence.',
'/tasks': 'What each person has been asked to do, and whether they did it.',
'/top': 'Best retailers, items and salesmen for the selected period.',
'/ai-command-centre': 'Ask the business a question and get a grounded answer.',
'/ai-training': 'Teach the order parser the words your team and customers actually use.',
'/audit-logs': 'The tamper-evident record of who changed what.',
'/notifications': 'Everything the system wanted to bring to your attention.',
'/settings': 'Workspace preferences and operating configuration.',
};

type Entry = { kind: 'cluster'; cluster: ModuleCluster; items: NavItem[] } | { kind: 'item'; item: NavItem };

function entriesFor(section: NavSection): Entry[] {
  const claimed = new Set<string>();
  const result: Entry[] = [];
  for (const item of section.items) {
    const cluster = MODULE_CLUSTERS.find((candidate) => candidate.views.some((view) => view.to === item.to));
    if (!cluster) {
      result.push({ kind: 'item', item });
      continue;
    }
    if (claimed.has(cluster.id)) continue;
    const items = section.items.filter((candidate) => cluster.views.some((view) => view.to === candidate.to));
    claimed.add(cluster.id);
    result.push({ kind: 'cluster', cluster, items });
  }
  return result;
}

function groupName(hub: HubId, entry: Entry) {
  const key = entry.kind === 'cluster' ? entry.cluster.id : entry.item.to;
  if (hub === 'customers') {
    return ['order-workspace', 'retailer','/dispatch-shortage'].includes(key)
      ? 'Sales Operations'
      : 'Targets & Field Work';
  }
  if (hub === 'products') return key === 'stock' ? 'Stock' : 'Product Planning';
  if (hub === 'money') {
    if (['outstanding', 'credit', 'collections'].includes(key)) return 'Collections & Credit';
    if (key === 'comparisons') return 'Comparisons';
    if (key === 'books' || key === '/ledger-group') return 'Books & Accounts';
    return 'Daily Money Movement';
  }
  if (hub === 'expenses') return ['/expense-ratio', '/service-cost'].includes(key) ? 'Cost & Ratio' : key.startsWith('/transport-expenses') ? 'Transport Expenses' : key === '/attendance' ? 'Staff & Attendance' : 'Service & Replacement Desks';
  if (hub === 'service') return key === 'service' ? 'Service Operations' : 'Conversations';
  if (hub === 'insights') return 'Business Intelligence';
  if (hub === 'older') return 'Kept for reference';
  return ['people','/audit-logs','/notifications'].includes(key) ? 'People & Access' : 'Platform Control';
}

function RoleChips({ roles }: { roles?: string[] }) {
  const visible = roles?.length ? roles : ['Admin'];
  return (
    <div className="flex flex-wrap gap-1.5">
      {visible.slice(0, 2).map((role) => <span key={role} className="rounded-full border border-[var(--border)] px-2 py-0.5 text-[11px] text-[var(--text-3)]">{role}</span>)}
      {visible.length > 2 && <span className="rounded-full border border-[var(--border)] px-2 py-0.5 text-[11px] text-[var(--text-3)]">+{visible.length - 2}</span>}
    </div>
  );
}

function EntryCard({ entry }: { entry: Entry }) {
  if (entry.kind === 'item') {
    const Icon = entry.item.icon;
    return (
      <Link to={entry.item.to} className="group flex min-h-[150px] flex-col rounded-[14px] border border-[var(--border)] bg-[var(--surface)] p-4 transition hover:-translate-y-0.5 hover:border-[var(--accent)] hover:shadow-[var(--sh-2)]">
        <div className="flex items-center gap-2.5">
          <IconTile icon={Icon} tileKey={entry.item.to} size={36} iconSize={17} />
          <b className="text-[15px] text-[var(--text)]">{entry.item.label}</b>
          <IconArrow className="ml-auto opacity-0 transition group-hover:opacity-100" width={15} height={15} />
        </div>
        <p className="mt-3 flex-1 text-[13px] leading-5 text-[var(--text-3)]">{ITEM_COPY[entry.item.to] || `Open ${entry.item.label.toLowerCase()} with the current firm and reporting period.`}</p>
        <RoleChips roles={entry.item.roles} />
      </Link>
    );
  }

  const primary = entry.items.find((item) => item.to === entry.cluster.views[0]?.to) || entry.items[0];
  const Icon = primary?.icon || IconGrid;
  return (
    <section className="group relative flex min-h-[180px] flex-col rounded-[14px] border border-[var(--border)] bg-[var(--surface)] p-4 transition hover:-translate-y-0.5 hover:border-[var(--accent)] hover:shadow-[var(--sh-2)]">
      {primary && <Link to={primary.to} aria-label={`Open ${entry.cluster.label}`} className="absolute inset-0 z-0 rounded-[14px]" />}
      <div className="pointer-events-none relative z-10 flex items-center gap-2.5">
        <IconTile icon={Icon} tileKey={entry.cluster.id} size={36} iconSize={17} />
        <b className="text-[15px] text-[var(--text)]">{entry.cluster.label}</b>
        <span className="ml-auto rounded-full bg-[var(--surface-3)] px-2 py-1 text-[11px] font-semibold text-[var(--text-3)]">{entry.items.length} views</span>
        <IconArrow className="opacity-0 transition group-hover:opacity-100" width={15} height={15} />
      </div>
      <p className="pointer-events-none relative z-10 mt-3 text-[13px] leading-5 text-[var(--text-3)]">{CLUSTER_COPY[entry.cluster.id] || 'Related views over one shared workflow.'}</p>
      <div className="relative z-10 my-3 flex flex-wrap gap-1.5">
        {entry.cluster.views.filter((view) => entry.items.some((item) => item.to === view.to)).map((view, index) => (
          <Link key={view.to} to={view.to} className={"rounded-full border bg-[var(--surface)] px-2.5 py-1 text-[12px] font-medium transition hover:border-[var(--accent)] hover:bg-[var(--accent-soft)] " + (index === 0 ? 'border-[var(--accent-border)] bg-[var(--accent-soft)] text-[var(--accent-text)]' : 'border-[var(--border)] text-[var(--text-2)]')}>
            {view.label}
          </Link>
        ))}
      </div>
      <div className="pointer-events-none relative z-10 mt-auto"><RoleChips roles={primary?.roles} /></div>
    </section>
  );
}

function StatsStrip({ rows }: { rows: [string, string | number][] }) {
  return (
    <div className="grid border-t border-[var(--border)] sm:grid-cols-2 lg:grid-cols-4">
      {rows.map(([label, value]) => (
        <div key={label} className="border-b border-[var(--border)] px-5 py-4 last:border-r-0 sm:border-r lg:border-b-0">
          <div className="text-[10px] font-bold uppercase tracking-[0.12em] text-[var(--text-4)]">{label}</div>
          <div className="mt-1 font-[family-name:var(--f-display)] text-[24px] font-bold tracking-tight text-[var(--text)]">{value}</div>
        </div>
      ))}
    </div>
  );
}

function CustomerStats({ firm }: { firm: string }) {
  const { range } = useApp();
  const { user, isCloud } = useAuth();
  // A dispatcher has no shop accounts, so that box is left out and not asked for.
  const shops = user?.role !== 'Dispatcher' || filterNavByRole(NAV, user.role, isCloud).some((s) => s.items.some((i) => i.to === '/retailer-360'));
  const { data } = useAsync(async () => {
    const [retailers, orders, shortages] = await Promise.all([
      shops ? retailerRepo.overview(firm, range) : null,
      dispatchRepo.orders(firm),
      shortageRepo.list(firm),
    ]);
    const active = retailers?.cards.activeRetailers ?? retailers?.cards.totalRetailers ?? 0;
    const inFlight = orders.rows.filter((row) => !['Delivered', 'Cancelled'].includes(row.status)).length;
    const ready = orders.rows.filter((row) => row.status === 'Packed' || (row.packedQty > 0 && !row.dispatchedAt)).length;
    const short = shortages.rows.filter((row) => !['Recovered', 'Lost', 'Closed'].includes(row.recoveryStatus)).length;
    return [...(shops ? [['Active retailers', active]] : []), ['Orders in flight', inFlight], ['Ready to dispatch', ready], ['Short lines', short]] as [string, string | number][];
  }, [firm, range, shops]);
  return <StatsStrip rows={data || [...(shops ? [['Active retailers', '–'] as [string, string]] : []), ['Orders in flight', '–'], ['Ready to dispatch', '–'], ['Short lines', '–']]} />;
}

export default function WorkspaceHubPage() {
  const { hubId: rawHubId } = useParams();
  const hubId = (rawHubId || 'customers') as HubId;
  const hub = HUBS[hubId] || HUBS.customers;
  const { user, isCloud } = useAuth();
  const { firm, companies } = useApp();
  const firmName = firm === '__combined__' ? 'All firms' : companies.find((c) => c.key === firm)?.name || firm;
  const nav = filterNavByRole(NAV, user?.role, isCloud);
  const section = nav.find((candidate) => candidate.title === hub.title) || { title: hub.title, items: [] };
  const entries = useMemo(() => entriesFor(section), [section]);
  const grouped = useMemo(() => {
    const map = new Map<string, Entry[]>();
    for (const entry of entries) {
      const name = groupName(hubId, entry);
      map.set(name, [...(map.get(name) || []), entry]);
    }
    return [...map.entries()];
  }, [entries, hubId]);
  const HubIcon = HUB_ICON[hubId] || IconGrid;

  return (
    <div className="space-y-8 pb-8">
      { }
      <section className="aurora rounded-[18px] border border-[var(--border)] bg-[var(--surface)] shadow-[var(--sh-1)]">
        <div className="flex flex-wrap items-start justify-between gap-4 px-5 py-6">
          <div>
            <div className="flex items-center gap-2 text-[10px] font-bold uppercase tracking-[0.14em] text-[var(--accent-text)]"><HubIcon width={14} height={14} /> Workspace</div>
            <h1 className="mt-1 font-[family-name:var(--f-display)] text-[30px] font-bold tracking-tight text-[var(--text)]">{hub.title}</h1>
            <p className="mt-1 text-[14px] text-[var(--text-3)]">{hub.blurb}</p>
            <p className="mt-2 text-[12px] text-[var(--text-4)]">Showing <span className="font-semibold text-[var(--text-2)]">{firmName}</span></p>
          </div>
          <button onClick={() => window.dispatchEvent(new Event('avatar:open-command-palette'))} className="flex items-center gap-2 rounded-[10px] border border-[var(--border)] bg-[var(--surface)] px-4 py-2.5 text-[13px] font-semibold text-[var(--text-2)] hover:border-[var(--accent-border)] hover:bg-[var(--accent-soft)]">
            <IconSearch width={15} height={15} /> Find in this workspace
          </button>
        </div>
        { }
        {hubId === 'customers' && <CustomerStats firm={firm} />}
      </section>

      {grouped.map(([name, groupEntries]) => (
        <section key={name}>
          <div className="mb-3 flex items-baseline gap-2">
            <h2 className="font-[family-name:var(--f-display)] text-[16px] font-bold text-[var(--text)]">{name}</h2>
          </div>
          <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
            {groupEntries.map((entry) => <EntryCard key={entry.kind === 'cluster' ? entry.cluster.id : entry.item.to} entry={entry} />)}
          </div>
        </section>
      ))}

      <div className="flex items-start gap-2 rounded-[12px] border border-dashed border-[var(--border)] px-4 py-3 text-[12px] leading-5 text-[var(--text-3)]">
        <IconGrid className="mt-0.5 shrink-0" width={14} height={14} />
        <span>Related screens are grouped together here. Every screen is also listed in <Link className="font-semibold text-[var(--accent-text)] hover:underline" to="/all-apps">All apps</Link> and found by search (Ctrl K).</span>
      </div>
    </div>
  );
}

export function AllAppsPage() {
  const { user, isCloud } = useAuth();
  const nav = filterNavByRole(NAV, user?.role, isCloud);
  const [query, setQuery] = useState('');
  const [hub, setHub] = useState('');
  const rows = nav.flatMap((section) => section.items.map((item) => ({ section: section.title, item })))
    .filter((row) => (!hub || row.section === hub) && (!query.trim() || (row.section + ' ' + row.item.label).toLowerCase().includes(query.trim().toLowerCase())));
  return (
    <div className="space-y-5 pb-8">
      <div>
        <div className="text-[10px] font-bold uppercase tracking-[0.14em] text-[var(--accent-text)]">Directory</div>
        <h1 className="mt-1 font-[family-name:var(--f-display)] text-[30px] font-bold tracking-tight">All apps</h1>
        <p className="mt-1 text-[14px] text-[var(--text-3)]">Every route you can access, with nothing hidden behind a submenu.</p>
      </div>
      <div className="flex flex-wrap gap-2 rounded-[14px] border border-[var(--border)] bg-[var(--surface)] p-3">
        <label className="relative min-w-[260px] flex-1">
          <IconSearch className="absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-4)]" width={15} height={15} />
          <input value={query} onChange={(event) => setQuery(event.target.value)} className="input w-full pl-9" placeholder="Find any app or report..." />
        </label>
        <button onClick={() => setHub('')} className={"rounded-full border px-3 py-2 text-xs " + (!hub ? 'border-[var(--accent-border)] bg-[var(--accent-soft)] text-[var(--accent-text)]' : 'border-[var(--border)]')}>All workspaces</button>
        {nav.map((section) => <button key={section.title} onClick={() => setHub(section.title)} className={"rounded-full border px-3 py-2 text-xs " + (hub === section.title ? 'border-[var(--accent-border)] bg-[var(--accent-soft)] text-[var(--accent-text)]' : 'border-[var(--border)]')}>{section.title}</button>)}
      </div>
      <div className="text-xs text-[var(--text-4)]">{rows.length} apps and reports</div>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {rows.map(({ section, item }) => {
          const Icon = item.icon;
          return <Link key={item.to} to={item.to} className="flex items-center gap-3 rounded-[12px] border border-[var(--border)] bg-[var(--surface)] p-3 hover:border-[var(--accent-border)] hover:bg-[var(--accent-soft)]">
            <IconTile icon={Icon} tileKey={item.to} size={36} iconSize={17} />
            <span className="min-w-0 flex-1"><b className="block break-words text-sm">{item.label}</b><span className="text-xs text-[var(--text-4)]">{section}</span></span>
            <IconArrow width={14} height={14} className="text-[var(--text-4)]" />
          </Link>;
        })}
      </div>
    </div>
  );
}
