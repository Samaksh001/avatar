import { shop360Href } from '../../components/tasks/AssignTaskModal';

type Row = Record<string, any>;
type Company = { key: string; name: string };

export function centreShopHref(centre: Row | undefined, companies: Company[], firm: string): string {
  if (!centre) return '';
  const ledger = String(centre.tally_ledger || (String(centre.ledger_key || '').startsWith('phone-') ? '' : centre.ledger_name) || '').trim();
  if (!ledger) return '';
  const real = companies.filter((c) => c.key && c.key !== '__combined__');
  const pick = (value: unknown) => { const s = String(value || '').trim(); return s ? real.find((c) => c.key === s || c.name === s)?.key || '' : ''; };
  const key = pick(centre.tally_firm) || pick(centre.firm) || (firm && firm !== '__combined__' ? firm : '');
  return key ? shop360Href(key, ledger) : '';
}

export type SendPrefill = { spareId: number; serviceCentreId: number; quantity: number; nonce: number };
