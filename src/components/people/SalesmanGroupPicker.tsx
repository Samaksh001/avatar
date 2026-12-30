import React, { useEffect, useMemo, useState } from 'react';
import { reportRepo } from '../../data/repositories/reportRepo';


export type SalesmanGroup = { name: string; count: number; routes: string[]; routeCounts?: Record<string, number> };

const key = (name: string) => name.trim().toLowerCase().replace(/\s+/g, ' ');

export function salesmanGroupsFromPaths(rows: { value: string; count: number }[]): SalesmanGroup[] {
  const byName = new Map<string, { name: string; count: number; routes: Set<string>; routeCounts: Map<string, number> }>();
  for (const row of rows) {
    const parts = String(row.value || '').split(' / ').map((part) => part.trim()).filter(Boolean);
    if (parts.length < 2 || key(parts[0]) !== 'sundry debtors') continue;
    const group = byName.get(key(parts[1])) || { name: parts[1], count: 0, routes: new Set<string>(), routeCounts: new Map<string, number>() };
    group.count += Number(row.count) || 0;
    for (const route of parts.slice(2)) { group.routes.add(route); group.routeCounts.set(route, (group.routeCounts.get(route) || 0) + (Number(row.count) || 0)); }
    byName.set(key(parts[1]), group);
  }
  return [...byName.values()]
    .map((group) => ({ name: group.name, count: group.count, routes: [...group.routes], routeCounts: Object.fromEntries(group.routeCounts) }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
}

export function SalesmanGroupPicker({ firm, value, onChange, id = 'salesman-group', companyLabel }: {
  firm: string; value: string; onChange: (value: string) => void; id?: string; companyLabel?: string;
}) {
  const [groups, setGroups] = useState<SalesmanGroup[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  useEffect(() => {
    if (!firm) return;
    let live = true;
    setLoaded(false);
    reportRepo.filterOptions(firm, 'ledgerGroupPath', '', 1000)
      .then((res: any) => { if (live) { setGroups(salesmanGroupsFromPaths(res?.rows || [])); setLoaded(true); } })
      .catch((error: any) => { if (live) setLoadError(String(error?.message || error)); });
    return () => { live = false; };
  }, [firm]);

  const matches = useMemo(() => {
    const needle = key(query);
    const found: { name: string; count: number; inside: string; rank: number }[] = [];
    for (const group of groups) {
      const own = !needle || key(group.name).includes(needle);
      if (own) found.push({ name: group.name, count: group.count, inside: '', rank: key(group.name) === needle ? 0 : 1 });
      if (!needle) continue;
      for (const route of group.routes) {
        if (!key(route).includes(needle)) continue;
        found.push({ name: route, count: group.routeCounts?.[route] || 0, inside: group.name, rank: key(route) === needle ? 0 : 2 });
      }
    }
    return found.sort((a, b) => a.rank - b.rank || b.count - a.count).slice(0, 60);
  }, [groups, query]);

  const typed = key(value);
  const exact = groups.find((group) => key(group.name) === typed);
  const routeOf = !exact && typed ? groups.find((group) => group.routes.some((name) => key(name) === typed)) : undefined;

  const pick = (name: string) => { onChange(name); setQuery(name); setOpen(false); };

  return (
    <div className="relative">
      <input
        id={id}
        className="input mt-1 w-full"
        value={open ? query : value}
        placeholder={groups[0] ? `e.g. ${groups[0].name}` : 'Search a salesman group in Tally'}
        onFocus={() => { setQuery(value); setOpen(true); }}
        onChange={(event) => { setQuery(event.target.value); onChange(event.target.value); setOpen(true); }}
        onBlur={() => window.setTimeout(() => setOpen(false), 150)}
      />
      {open && (
        <div className="absolute z-30 mt-1 max-h-64 w-full overflow-y-auto rounded-[var(--r-md)] border bg-[var(--surface)] shadow-pop"
          style={{ borderColor: 'var(--border)' }}>
          {matches.length === 0 && (
            <p className="p-3 text-xs text-[var(--text-4)]">
              {loadError ? `Could not read groups from Tally: ${loadError}` : loaded ? 'No salesman group or route matches. Type the name exactly as Tally holds it.' : 'Reading groups from Tally…'}
            </p>
          )}
          {matches.map(({ name, count, inside }) => (
            <button
              type="button"
              key={`${inside}\u001f${name}`}
              className={`flex w-full items-center justify-between gap-2 py-2 pr-3 text-left text-sm hover:bg-[var(--accent-soft)] ${inside ? 'pl-6' : 'pl-3'}`}
              onMouseDown={(event) => { event.preventDefault(); pick(name); }}
            >
              <span className="min-w-0">
                <span className="block break-words text-[var(--text)]">{name}</span>
                {inside && <span className="block break-words text-[11px] text-[var(--text-4)]">inside {inside} · gets only these shops</span>}
              </span>
              <span className="shrink-0 text-[11px] text-[var(--text-4)]">{count} ledger{count === 1 ? '' : 's'}</span>
            </button>
          ))}
        </div>
      )}
      {routeOf ? (
        <p className="mt-1 text-xs text-[var(--text-3)]">
          “{value}” sits inside “{routeOf.name}”. This login gets the shops inside “{value}”; the rest of “{routeOf.name}” stays with its own salesman, and a Senior Salesman over both sees all of them.
        </p>
      ) : typed && loaded && !exact ? (
        <p className="mt-1 text-xs text-[var(--warn)]">
          No salesman group called “{value}” under Sundry Debtors in {companyLabel || 'this company'}, so no retailers will match it there.
        </p>
      ) : (
        <p className="mt-1 text-xs text-[var(--text-4)]">
          {loaded
            ? `${groups.length} salesman groups under Sundry Debtors. A salesman gets every retailer inside his group, route groups included. Search by a route name to find whose it is.`
            : 'Reading the salesman groups from Tally…'}
        </p>
      )}
    </div>
  );
}
