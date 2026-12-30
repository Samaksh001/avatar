
function scalar(db, sql, params) {
  return Number(db.prepare(sql).get(...params).count || 0);
}

exports.ledgerIdentityMismatchCount = (db, companyName) =>
  scalar(db, `SELECT COUNT(*) AS count FROM tally_ledger_index i WHERE i.company_name = ? AND COALESCE(i.is_deleted, 0) = 0 AND NOT EXISTS (
      SELECT 1 FROM ledgers m WHERE m.company_name = i.company_name AND COALESCE(m.is_deleted, 0) = 0 AND (
        (COALESCE(i.guid, '') <> '' AND m.tally_guid = i.guid) OR
        (COALESCE(i.master_id, '') <> '' AND m.tally_master_id = i.master_id) OR
        LOWER(TRIM(m.ledger_name)) = LOWER(TRIM(i.name))
      )
    )`, [companyName]) +
  scalar(db, `SELECT COUNT(*) AS count FROM ledgers m WHERE m.company_name = ? AND COALESCE(m.is_deleted, 0) = 0 AND NOT EXISTS (
      SELECT 1 FROM tally_ledger_index i WHERE i.company_name = m.company_name AND COALESCE(i.is_deleted, 0) = 0 AND (
        (COALESCE(m.tally_guid, '') <> '' AND i.guid = m.tally_guid) OR
        (COALESCE(m.tally_master_id, '') <> '' AND i.master_id = m.tally_master_id) OR
        LOWER(TRIM(i.name)) = LOWER(TRIM(m.ledger_name))
      )
    )`, [companyName]);

exports.stockItemIdentityMismatchCount = (db, companyName) =>
  scalar(db, `SELECT COUNT(*) AS count FROM tally_stock_item_index i WHERE i.company_name = ? AND COALESCE(i.is_deleted, 0) = 0 AND NOT EXISTS (
      SELECT 1 FROM stock_items m WHERE m.company_name = i.company_name AND COALESCE(m.is_deleted, 0) = 0 AND (
        (COALESCE(i.guid, '') <> '' AND m.tally_guid = i.guid) OR
        (COALESCE(i.master_id, '') <> '' AND m.tally_master_id = i.master_id) OR
        LOWER(TRIM(m.item_name)) = LOWER(TRIM(i.name))
      )
    )`, [companyName]) +
  scalar(db, `SELECT COUNT(*) AS count FROM stock_items m WHERE m.company_name = ? AND COALESCE(m.is_deleted, 0) = 0 AND NOT EXISTS (
      SELECT 1 FROM tally_stock_item_index i WHERE i.company_name = m.company_name AND COALESCE(i.is_deleted, 0) = 0 AND (
        (COALESCE(m.tally_guid, '') <> '' AND i.guid = m.tally_guid) OR
        (COALESCE(m.tally_master_id, '') <> '' AND i.master_id = m.tally_master_id) OR
        LOWER(TRIM(i.name)) = LOWER(TRIM(m.item_name))
      )
    )`, [companyName]);

exports.voucherIdentityMismatchCount = (db, companyName) =>
  scalar(db, `SELECT COUNT(*) AS count FROM tally_voucher_index i WHERE i.company_name = ? AND COALESCE(i.is_deleted, 0) = 0 AND NOT EXISTS (
      SELECT 1 FROM vouchers v WHERE v.company_name = i.company_name AND COALESCE(v.is_deleted, 0) = 0 AND (
        (COALESCE(i.guid, '') <> '' AND v.tally_guid = i.guid) OR
        (COALESCE(i.master_id, '') <> '' AND i.master_id NOT LIKE 'IDX:%' AND v.tally_master_id = i.master_id) OR
        (LOWER(TRIM(v.voucher_type)) = LOWER(TRIM(i.voucher_type)) AND v.voucher_number = i.voucher_number AND v.voucher_date = i.date AND CAST(v.alter_id AS TEXT) = CAST(i.alter_id AS TEXT))
      )
    )`, [companyName]) +
  scalar(db, `SELECT COUNT(*) AS count FROM vouchers v WHERE v.company_name = ? AND COALESCE(v.is_deleted, 0) = 0 AND NOT EXISTS (
      SELECT 1 FROM tally_voucher_index i WHERE i.company_name = v.company_name AND COALESCE(i.is_deleted, 0) = 0 AND (
        (COALESCE(v.tally_guid, '') <> '' AND i.guid = v.tally_guid) OR
        (COALESCE(v.tally_master_id, '') <> '' AND i.master_id = v.tally_master_id) OR
        (LOWER(TRIM(i.voucher_type)) = LOWER(TRIM(v.voucher_type)) AND i.voucher_number = v.voucher_number AND i.date = v.voucher_date AND CAST(i.alter_id AS TEXT) = CAST(v.alter_id AS TEXT))
      )
    )`, [companyName]);

exports.periodBalanceIdentityMismatchCount = (db, companyName, fromDate, toDate) =>
  scalar(db, `SELECT COUNT(*) AS count FROM ledgers l WHERE l.company_name = ? AND COALESCE(l.is_deleted, 0) = 0 AND NOT EXISTS (
      SELECT 1 FROM ledger_report_balances r WHERE r.company_name = l.company_name AND r.from_date = ? AND r.to_date = ? AND (
        (COALESCE(l.tally_guid, '') <> '' AND r.tally_guid = l.tally_guid) OR
        r.normalized_name = l.normalized_name
      )
    )`, [companyName, fromDate, toDate]) +
  scalar(db, `SELECT COUNT(*) AS count FROM ledger_report_balances r WHERE r.company_name = ? AND r.from_date = ? AND r.to_date = ? AND NOT EXISTS (
      SELECT 1 FROM ledgers l WHERE l.company_name = r.company_name AND COALESCE(l.is_deleted, 0) = 0 AND (
        (COALESCE(r.tally_guid, '') <> '' AND l.tally_guid = r.tally_guid) OR
        l.normalized_name = r.normalized_name
      )
    )`, [companyName, fromDate, toDate]);

// stagedSync.ts reconcileMasterDeletionSnapshot, as an UPDATE.
exports.reconcileMasterDeletionSnapshot = (db, companyName, indexTable, mirrorTable, nameColumn, now) => {
  db.prepare(`
    UPDATE ${mirrorTable}
    SET is_deleted = CASE WHEN EXISTS (
          SELECT 1 FROM ${indexTable} i WHERE i.company_name = ${mirrorTable}.company_name
            AND i.is_deleted = 0 AND (
              (COALESCE(${mirrorTable}.tally_guid, '') <> '' AND i.guid = ${mirrorTable}.tally_guid) OR
              (COALESCE(${mirrorTable}.tally_master_id, '') <> '' AND i.master_id = ${mirrorTable}.tally_master_id) OR
              LOWER(TRIM(i.name)) = LOWER(TRIM(${mirrorTable}.${nameColumn}))
            )
        ) THEN 0 ELSE 1 END,
        updated_at = ?
    WHERE company_name = ?
  `).run(now, companyName);
};
