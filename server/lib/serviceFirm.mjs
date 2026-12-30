/** All service work (centres, complaints, spares, replacements) is one shared book, whatever the companies are called. */
export const SERVICE_COMMON_FIRM = '__service__';
/** The name this shared book had before. Old rows are moved once; happy codes made then still match. */
export const LEGACY_SERVICE_FIRM = 'Alpha Electricals Testing';

export const codeFirm = (firm) => (firm === SERVICE_COMMON_FIRM ? LEGACY_SERVICE_FIRM : firm);

const SHARED_TABLES = /^(service_|replacement_|customer_operations_audit_log$|warranty_outreach_log$|native_mobile_sync_ledger$)/;
/** Moves rows saved under the old name. Safe to run again: it does nothing when there are none. */
export function moveServiceFirm(db) {
  let moved = 0;
  const tables = db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map((t) => t.name).filter((n) => SHARED_TABLES.test(n));
  db.transaction(() => {
    for (const table of tables) {
      const names = db.prepare(`PRAGMA table_info("${table}")`).all().map((c) => c.name);
      const column = names.includes('firm') ? 'firm' : table === 'native_mobile_sync_ledger' && names.includes('company_id') ? 'company_id' : null;
      if (column) moved += Number(db.prepare(`UPDATE OR IGNORE "${table}" SET ${column}=? WHERE ${column}=?`).run(SERVICE_COMMON_FIRM, LEGACY_SERVICE_FIRM).changes);
    }
  })();
  return moved;
}
