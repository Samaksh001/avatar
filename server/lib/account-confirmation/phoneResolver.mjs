import { encodeRetailerId } from '../retailer360.mjs';
import * as WaStore from '../whatsappStore.mjs';
import { shopNames } from '../warehouseRuntime.mjs';

const FIELD_RANK = { mobile: 0, phone: 1, address: 2 };

export function resolveRetailerPhone(firm, retailerLedgerName) {
  const retailerId = encodeRetailerId(firm, retailerLedgerName);

  const links = shopNames(firm, retailerLedgerName).flatMap((n) => WaStore.activeLinksForRetailer(encodeRetailerId(firm, n)));
  if (links.length === 1) {
    return { ok: true, phone: links[0].phone_normalized, source: 'approved_link', ambiguous: false, candidates: [] };
  }
  if (links.length > 1) {
    return { ok: false, phone: null, source: null, ambiguous: true, reason: 'multiple_approved_links', candidates: links.map((l) => ({ phone: l.phone_normalized, source: 'approved_link' })) };
  }

  const rows = WaStore.phoneIndexForRetailer(retailerId);
  const clean = rows.filter((r) => r.status === 'active');
  const ambiguousRows = rows.filter((r) => r.status === 'duplicate');

  if (clean.length === 0) {
    return {
      ok: false, phone: null, source: null, ambiguous: ambiguousRows.length > 0,
      reason: ambiguousRows.length > 0 ? 'only_ambiguous_numbers_on_file' : 'no_phone_on_file',
      candidates: ambiguousRows.map((r) => ({ phone: r.phone_normalized, source: r.source_field })),
    };
  }
  const distinct = [...new Map(clean.map((r) => [r.phone_normalized, r])).values()]
    .sort((a, b) => (FIELD_RANK[a.source_field] ?? 9) - (FIELD_RANK[b.source_field] ?? 9));

  if (distinct.length === 1) {
    return { ok: true, phone: distinct[0].phone_normalized, source: distinct[0].source_field, ambiguous: false, candidates: [] };
  }
  return {
    ok: false, phone: null, source: null, ambiguous: true, reason: 'multiple_numbers_on_file',
    candidates: distinct.map((r) => ({ phone: r.phone_normalized, source: r.source_field })),
  };
}
