import * as Store from './prestigeStore.mjs';
import { encodeRetailerId } from '../retailer360.mjs';

export function createOverride({ firm, ruleScope, retailerLedgerName, overrideTierKey, reason, note, startDate, expiryDate, approvedBy }) {
  if (!reason || !reason.trim()) return { ok: false, error: 'A reason is required for every manual override.' };
  if (!expiryDate) return { ok: false, error: 'Every override must carry an expiry date — indefinite overrides are not allowed.' };
  if (!approvedBy) return { ok: false, error: 'An approver is required.' };
  const scope = ruleScope || firm;
  const existing = Store.getActiveOverride(firm, scope, retailerLedgerName);
  if (existing) Store.revokeOverride(existing.id, { revokedBy: approvedBy, reason: 'Superseded by a new override' });
  const id = Store.createOverride({
    firm, ruleScope: scope, retailerLedgerName, retailerId: encodeRetailerId(firm, retailerLedgerName),
    overrideTierKey, reason: reason.trim(), note, startDate: startDate || new Date().toISOString().slice(0, 10), expiryDate, approvedBy,
  });
  return { ok: true, id };
}

export function revokeOverride(id, { revokedBy, reason }) {
  if (!revokedBy) return { ok: false, error: 'revokedBy is required' };
  Store.revokeOverride(id, { revokedBy, reason });
  return { ok: true };
}

export function activeOverrideFor(firm, ruleScope, retailerLedgerName) { return Store.getActiveOverride(firm, ruleScope || firm, retailerLedgerName); }
export function listOverrides(firm, opts) { return Store.listOverrides(firm, opts); }

export function expireDueOverrides(asOfDateYmd10) {
  const due = Store.listExpiredActiveOverrides(asOfDateYmd10);
  for (const o of due) Store.expireOverride(o.id);
  return due.length;
}
