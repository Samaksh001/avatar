import { fieldForceRepo } from '../data/repositories/fieldForceRepo';

/** A salesman who picks a shop from a search says so to the server first, which then opens that one shop for him today. */
export async function pickShop(role: string | undefined, firm: string | undefined, name: string): Promise<void> {
  if ((role !== 'Salesman' && role !== 'Senior Salesman') || !firm) return;
  await fieldForceRepo.visitParty(firm, name, 'search').catch(() => null);
}
