import type { Company } from '../../types';
import { companyFamily, isTestingCompany } from '../../../server/lib/companyFamily.mjs';

type Row = Record<string, any>;

export function companyKeyOf(companies: Company[], family: string | undefined, pageFirm = ''): string {
  if (!family) return '';
  const same = companies.filter((c) => c.key !== '__combined__' && !c.oldBooks && companyFamily(c.name || c.key) === family);
  return (same.find((c) => isTestingCompany(c.name || c.key) === isTestingCompany(pageFirm)) || same[0])?.key || '';
}

export function tagOwnFirm(rows: Row[], companies: Company[], pageFirm: string, askedWith: string): Row[] {
  return rows.map((row) => {
    const ownFirm = companyKeyOf(companies, row.company_family, askedWith);
    return { ...row, ownFirm, sourceFirm: pageFirm === '__combined__' ? ownFirm || askedWith : askedWith };
  });
}
