import { useEffect, useMemo } from 'react';
import { useApp } from './store';
import { useAuth } from './useAuth';
import { firmTag, useCompany, type FirmRow } from './company';
import {
  COMBINED,
  allFirmsScope as allFirmsScopeRule,
  firmOptions as firmOptionsRule,
  namedFirmOptions as namedFirmOptionsRule,
  resolveFirmSelection,
  type FirmOption,
} from './firmScopeRules';

export { COMBINED, firmText } from './firmScopeRules';
export type { FirmOption } from './firmScopeRules';


export function useCombinedEligible(): boolean {
  return useAuth((s) => s.combinedEligible);
}

export function useFirmOptions(combinedLabel?: string): FirmOption[] {
  const companies = useApp((s) => s.companies);
  const user = useAuth((s) => s.user);
  const combinedEligible = useCombinedEligible();
  const signature = companies.map((company) => company.key).join('|');
  const access = (user?.firmAccess || []).join('|');
  const rows = useCompany((s) => s.firms);
  return useMemo(
    () => withShortNames(firmOptionsRule(companies, user, combinedEligible, combinedLabel), rows),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [signature, access, user?.role, combinedEligible, combinedLabel, rows],
  );
}

/** The short names and the order from Company settings, the same as on the buttons inside the pages. */
function withShortNames(options: FirmOption[], rows: FirmRow[]): FirmOption[] {
  const place = (o: FirmOption) => { if (o.key === COMBINED) return -1; const i = rows.findIndex((r) => r.key === firmTag(o.name)); return i < 0 ? rows.length : i; };
  return options
    .map((o) => (o.key === COMBINED || o.oldBooks || /\btesting\b/i.test(o.name) ? o : { ...o, short: rows.find((r) => r.key === firmTag(o.name))?.short }))
    .map((o, i) => ({ o, i, at: place(o) })).sort((a, b) => a.at - b.at || Number(!!a.o.oldBooks) - Number(!!b.o.oldBooks) || a.i - b.i).map((x) => x.o);
}

export function useFirmScopeGuard(): void {
  const firm = useApp((s) => s.firm);
  const setFirm = useApp((s) => s.setFirm);
  const user = useAuth((s) => s.user);
  const options = useFirmOptions();
  const resolved = resolveFirmSelection(firm, options);
  useEffect(() => {
    if (!user || options.length === 0) return;
    if (resolved !== firm) setFirm(resolved);
  }, [user, firm, resolved, options.length, setFirm]);
}

export function useFirm(): string {
  const firm = useApp((s) => s.firm);
  const options = useFirmOptions();
  return resolveFirmSelection(firm, options);
}

export function useAllFirmsScope(): string {
  const firm = useApp((s) => s.firm);
  const options = useFirmOptions();
  const combinedEligible = useCombinedEligible();
  return allFirmsScopeRule(firm, options, combinedEligible);
}

export function allFirmsScope(): string {
  const { firm, companies } = useApp.getState();
  const { user, combinedEligible } = useAuth.getState();
  return allFirmsScopeRule(firm, firmOptionsRule(companies, user, combinedEligible), combinedEligible);
}

export function useNamedFirmOptions(combinedLabel?: string): FirmOption[] {
  const companies = useApp((s) => s.companies);
  const user = useAuth((s) => s.user);
  const combinedEligible = useCombinedEligible();
  const signature = companies.map((company) => `${company.key}:${company.name}`).join('|');
  const access = (user?.firmAccess || []).join('|');
  return useMemo(
    () => namedFirmOptionsRule(companies, user, combinedEligible, combinedLabel),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [signature, access, user?.role, combinedEligible, combinedLabel],
  );
}

export function useNamedFirmScope(selection: string): string {
  const options = useNamedFirmOptions();
  return resolveFirmSelection(selection, options);
}
