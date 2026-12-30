import * as Warehouse from './warehouseRuntime.mjs';
import * as Reports from './reports.mjs';

function ymd(date) {
  const d = date instanceof Date ? date : new Date(date);
  const year = String(d.getFullYear());
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}${month}${day}`;
}
function isoToYmd(value) {
  const clean = String(value || '').replace(/\D/g, '');
  if (clean.length === 8) return clean;
  return '';
}
function fyStartFor(date = new Date()) {
  const year = date.getMonth() >= 3 ? date.getFullYear() : date.getFullYear() - 1;
  return `${year}0401`;
}
function assertLinkedIdentity(identity) {
  if (!identity || identity.status !== 'linked' || !identity.firm
    || !identity.retailerLedgerId || !identity.retailerLedgerName) {
    throw new Error('A server-resolved linked retailer identity is required.');
  }
}

export function statementPreview({ identity, from, to }) {
  assertLinkedIdentity(identity);
  const now = new Date();
  const periodFrom = isoToYmd(from) || fyStartFor(now);
  const periodTo = isoToYmd(to) || ymd(now);
  if (periodFrom > periodTo) throw new Error('Statement from date must be on or before to date.');
  const warehouses = Warehouse.resolveWarehouses(identity.firm);
  const statement = Reports.ledgerStatement(warehouses, {
    ledger: identity.retailerLedgerName,
    range: { from: periodFrom, to: periodTo },
  });
  return {
    firm: identity.firm,
    retailerLedgerId: identity.retailerLedgerId,
    retailerLedgerName: identity.retailerLedgerName,
    periodFrom,
    periodTo,
    opening: statement.opening,
    totalDebit: statement.totalDebit,
    totalCredit: statement.totalCredit,
    closing: statement.closing,
    transactionCount: statement.lines.length,
    lines: statement.lines,
  };
}
