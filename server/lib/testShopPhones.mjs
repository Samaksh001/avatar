import { assertTestEnvironment } from './testEnvironmentGuard.mjs';
import { encodeRetailerId, listRetailers } from './retailer360.mjs';
import * as WaStore from './whatsappStore.mjs';

/** For tests only: the demo shops have no phone, so this links made-up numbers to the biggest ones. */
export function givePhonesToShops(count, firm = '__combined__') {
  assertTestEnvironment();
  const shops = listRetailers({ firm, sort: 'totalSales', limit: count }).rows.map((r) => ({ firm: r.firm, ledgerName: r.ledgerName }));
  shops.forEach((s, i) => WaStore.upsertLink({
    phoneNormalized: `+9190000${String(20001 + i)}`, firm: s.firm, retailerLedgerId: encodeRetailerId(s.firm, s.ledgerName), retailerLedgerName: s.ledgerName, approvedBy: 'test',
  }));
  return shops;
}
