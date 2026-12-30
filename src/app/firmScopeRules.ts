
import { withoutBookYear } from '../../server/lib/companyProfileCore.mjs';

export const COMBINED = '__combined__';

export interface FirmOption {
  key: string;
  name: string;
  oldBooks?: boolean;
  successor?: string;
  /** The short name from Company settings, when it says clearly which books are meant. */
  short?: string;
}
export const firmText = (option: FirmOption) => option.short || option.name;

const testing = (n: string) => /\btesting\b/i.test(n || '');
export function companyFamily(name: string): string {
  return withoutBookYear(String(name || '').toLowerCase().replace(/\btesting\b/g, ' ').replace(/\s+from\s+(?:\d|(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*[\s'-]*\d).*$/, '')).replace(/\s+/g, ' ').trim();
}
export function sameBusiness(a: string, b: string): boolean {
  if (!a || !b || testing(a) || testing(b)) return false;
  const fa = companyFamily(a);
  return !!fa && fa === companyFamily(b);
}

export interface ScopeIdentity {
  role?: string | null;
  firmAccess?: string[] | null;
  /** Said by the server when every company is ticked for this login. */
  seesAllFirms?: boolean;
}

export interface ScopePermissions {
  viewAllFirms?: boolean;
}

export function concreteFirmAccess(user: ScopeIdentity | null | undefined): string[] {
  return (user?.firmAccess || []).filter((firm) => !!firm && firm !== COMBINED);
}

export function localCombinedEligible(
  user: ScopeIdentity | null | undefined,
  permissions: ScopePermissions | null | undefined,
): boolean {
  if (!user) return false;
  return user.role === 'Admin' || (!!permissions?.viewAllFirms && (concreteFirmAccess(user).length === 0 || !!user.seesAllFirms));
}

export function accessibleFirms(
  companies: FirmOption[],
  user: ScopeIdentity | null | undefined,
  combinedEligible: boolean,
): FirmOption[] {
  const real = (companies || []).filter((company) => company.key !== COMBINED);
  const access = concreteFirmAccess(user);
  if (combinedEligible || access.length === 0) return real;
  return real.filter((company) => access.includes(company.key) || access.some((a) => sameBusiness(a, company.key) || sameBusiness(a, company.name)));
}

export function firmOptions(
  companies: FirmOption[],
  user: ScopeIdentity | null | undefined,
  combinedEligible: boolean,
  combinedLabel = 'All Firms (Combined)',
): FirmOption[] {
  const real = accessibleFirms(companies, user, combinedEligible);
  const only = onlyFirm(real);
  if (only) return [only, ...real.filter((company) => company !== only)];
  return combinedEligible ? [{ key: COMBINED, name: combinedLabel }, ...real] : real;
}

/** The one company there is, when old books and test copies are left out. Such a firm never sees "All Firms". */
export function onlyFirm(companies: FirmOption[]): FirmOption | null {
  const current = companies.filter((company) => !company.oldBooks && !testing(company.name));
  return current.length === 1 ? current[0] : null;
}

export function resolveFirmSelection(firm: string, options: FirmOption[]): string {
  if (options.some((option) => option.key === firm)) return firm;
  return options.length ? options[0].key : firm;
}

export function allFirmsScope(firm: string, options: FirmOption[], combinedEligible: boolean): string {
  return combinedEligible && (!options.length || options.some((o) => o.key === COMBINED)) ? COMBINED : resolveFirmSelection(firm, options);
}


export function namedFirmOptions(
  companies: FirmOption[],
  user: ScopeIdentity | null | undefined,
  combinedEligible: boolean,
  combinedLabel = 'All Firms (Combined)',
): FirmOption[] {
  const open = accessibleFirms(companies, user, combinedEligible), only = onlyFirm(open);
  const real = (only ? [only, ...open.filter((company) => company !== only)] : open).map((company) => ({ key: company.name, name: company.name }));
  return combinedEligible && !only ? [{ key: COMBINED, name: combinedLabel }, ...real] : real;
}

export function resolveNamedFirmSelection(
  firm: string,
  companies: FirmOption[],
  user: ScopeIdentity | null | undefined,
  combinedEligible: boolean,
): string {
  return resolveFirmSelection(firm, namedFirmOptions(companies, user, combinedEligible));
}
