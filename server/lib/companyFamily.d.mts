// Types for companyFamily.mjs, whose short company name the bell shows too.
export function companyFamily(name?: string | null): string;
export function isTestingCompany(name?: string | null): boolean;
export function sameBusiness(a?: string | null, b?: string | null): boolean;
export function successionOf(rows: { name: string; first?: string; last?: string }[]): Map<string, { name: string; family: string; retired: boolean; successor: string | null }>;
export function companyTag(name?: string | null): string;
export function homeCompanies(rows: { user_id: number | null; firm: string | null }[]): Map<number, string>;
