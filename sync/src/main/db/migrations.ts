import type Database from "better-sqlite3";

export function runMigrations(db: Database.Database): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS companies (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      company_name TEXT NOT NULL,
      normalized_name TEXT NOT NULL,
      tally_guid TEXT,
      tally_master_id TEXT,
      external_key TEXT NOT NULL UNIQUE,
      is_connected INTEGER NOT NULL DEFAULT 0,
      last_synced_at TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS ledgers (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      company_id INTEGER NOT NULL,
      company_name TEXT NOT NULL,
      ledger_name TEXT NOT NULL,
      normalized_name TEXT NOT NULL,
      aliases TEXT,
      alias_count INTEGER NOT NULL DEFAULT 0,
      parent_group TEXT,
      mailing_name TEXT,
      address TEXT,
      state TEXT,
      country TEXT,
      gstin TEXT,
      mobile TEXT,
      phone TEXT,
      email TEXT,
      opening_balance TEXT,
      opening_balance_display TEXT,
      closing_balance TEXT,
      closing_balance_display TEXT,
      master_opening_balance TEXT,
      master_closing_balance TEXT,
      balance_from_date TEXT,
      balance_to_date TEXT,
      is_deleted INTEGER NOT NULL DEFAULT 0,
      price_level TEXT,
      credit_limit TEXT,
      credit_period TEXT,
      tally_guid TEXT,
      tally_master_id TEXT,
      external_key TEXT NOT NULL UNIQUE,
      raw_json TEXT,
      needs_review INTEGER NOT NULL DEFAULT 0,
      last_synced_at TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS ledger_groups (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      company_id INTEGER NOT NULL,
      company_name TEXT NOT NULL,
      group_name TEXT NOT NULL,
      normalized_name TEXT NOT NULL,
      parent_group TEXT,
      primary_group TEXT,
      reserved_name TEXT,
      is_revenue TEXT,
      is_deemed_positive TEXT,
      affects_gross_profit TEXT,
      is_addable TEXT,
      hierarchy_depth INTEGER NOT NULL DEFAULT 0,
      hierarchy_path TEXT,
      tally_guid TEXT,
      tally_master_id TEXT,
      external_key TEXT NOT NULL UNIQUE,
      raw_json TEXT,
      last_synced_at TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS stock_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      company_id INTEGER NOT NULL,
      company_name TEXT NOT NULL,
      item_name TEXT NOT NULL,
      normalized_name TEXT NOT NULL,
      aliases TEXT,
      alias_count INTEGER NOT NULL DEFAULT 0,
      parent_group TEXT,
      stock_category TEXT,
      base_unit TEXT,
      alternate_unit TEXT,
      hsn_code TEXT,
      gst_rate TEXT,
      opening_balance_qty TEXT,
      closing_balance_qty TEXT,
      standard_rate TEXT,
      description TEXT,
      is_deleted INTEGER NOT NULL DEFAULT 0,
      last_sales_rate TEXT,
      last_purchase_rate TEXT,
      tally_guid TEXT,
      tally_master_id TEXT,
      external_key TEXT NOT NULL UNIQUE,
      raw_json TEXT,
      needs_review INTEGER NOT NULL DEFAULT 0,
      last_synced_at TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS ledger_report_balances (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      company_id INTEGER NOT NULL,
      company_name TEXT NOT NULL,
      ledger_name TEXT NOT NULL,
      normalized_name TEXT NOT NULL,
      parent_group TEXT,
      from_date TEXT NOT NULL,
      to_date TEXT NOT NULL,
      opening_balance TEXT,
      opening_balance_display TEXT,
      closing_balance TEXT,
      closing_balance_display TEXT,
      tally_guid TEXT,
      alter_id TEXT,
      external_key TEXT NOT NULL UNIQUE,
      raw_json TEXT,
      last_synced_at TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS ledger_group_balances (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      company_id INTEGER NOT NULL,
      company_name TEXT NOT NULL,
      group_name TEXT NOT NULL,
      normalized_name TEXT NOT NULL,
      parent_group TEXT,
      primary_group TEXT,
      hierarchy_depth INTEGER NOT NULL DEFAULT 0,
      from_date TEXT NOT NULL,
      to_date TEXT NOT NULL,
      direct_ledger_count INTEGER NOT NULL DEFAULT 0,
      descendant_ledger_count INTEGER NOT NULL DEFAULT 0,
      direct_opening_balance TEXT,
      opening_balance TEXT,
      direct_closing_balance TEXT,
      closing_balance TEXT,
      tally_trial_balance TEXT,
      reconciliation_variance TEXT,
      is_reconciled INTEGER NOT NULL DEFAULT 0,
      external_key TEXT NOT NULL UNIQUE,
      last_synced_at TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS receivables (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      company_id INTEGER NOT NULL,
      company_name TEXT NOT NULL,
      entity_type TEXT NOT NULL DEFAULT 'receivables',
      ledger_name TEXT NOT NULL,
      normalized_name TEXT NOT NULL,
      parent_group TEXT,
      from_date TEXT,
      to_date TEXT,
      opening_balance TEXT,
      opening_balance_display TEXT,
      closing_balance TEXT,
      closing_balance_display TEXT,
      tally_guid TEXT,
      alter_id TEXT,
      external_key TEXT NOT NULL UNIQUE,
      raw_json TEXT,
      last_synced_at TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS payables (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      company_id INTEGER NOT NULL,
      company_name TEXT NOT NULL,
      entity_type TEXT NOT NULL DEFAULT 'payables',
      ledger_name TEXT NOT NULL,
      normalized_name TEXT NOT NULL,
      parent_group TEXT,
      from_date TEXT,
      to_date TEXT,
      opening_balance TEXT,
      opening_balance_display TEXT,
      closing_balance TEXT,
      closing_balance_display TEXT,
      tally_guid TEXT,
      alter_id TEXT,
      external_key TEXT NOT NULL UNIQUE,
      raw_json TEXT,
      last_synced_at TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS stock_groups (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      company_id INTEGER NOT NULL,
      company_name TEXT NOT NULL,
      entity_type TEXT NOT NULL DEFAULT 'stock_groups',
      group_name TEXT NOT NULL,
      normalized_name TEXT NOT NULL,
      parent_group TEXT,
      tally_guid TEXT,
      tally_master_id TEXT,
      alter_id TEXT,
      external_key TEXT NOT NULL UNIQUE,
      raw_json TEXT,
      last_synced_at TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS stock_categories (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      company_id INTEGER NOT NULL,
      company_name TEXT NOT NULL,
      entity_type TEXT NOT NULL DEFAULT 'stock_categories',
      category_name TEXT NOT NULL,
      normalized_name TEXT NOT NULL,
      parent_group TEXT,
      tally_guid TEXT,
      tally_master_id TEXT,
      alter_id TEXT,
      external_key TEXT NOT NULL UNIQUE,
      raw_json TEXT,
      last_synced_at TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS units (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      company_id INTEGER NOT NULL,
      company_name TEXT NOT NULL,
      entity_type TEXT NOT NULL DEFAULT 'units',
      unit_name TEXT NOT NULL,
      normalized_name TEXT NOT NULL,
      symbol TEXT,
      formal_name TEXT,
      tally_guid TEXT,
      tally_master_id TEXT,
      alter_id TEXT,
      external_key TEXT NOT NULL UNIQUE,
      raw_json TEXT,
      last_synced_at TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS godowns (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      company_id INTEGER NOT NULL,
      company_name TEXT NOT NULL,
      entity_type TEXT NOT NULL DEFAULT 'godowns',
      godown_name TEXT NOT NULL,
      normalized_name TEXT NOT NULL,
      parent_group TEXT,
      address TEXT,
      state TEXT,
      country TEXT,
      pincode TEXT,
      tally_guid TEXT,
      tally_master_id TEXT,
      alter_id TEXT,
      external_key TEXT NOT NULL UNIQUE,
      raw_json TEXT,
      last_synced_at TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS voucher_types (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      company_id INTEGER NOT NULL,
      company_name TEXT NOT NULL,
      entity_type TEXT NOT NULL DEFAULT 'voucher_types',
      voucher_type_name TEXT NOT NULL,
      normalized_name TEXT NOT NULL,
      parent_group TEXT,
      numbering_method TEXT,
      tally_guid TEXT,
      tally_master_id TEXT,
      alter_id TEXT,
      external_key TEXT NOT NULL UNIQUE,
      raw_json TEXT,
      last_synced_at TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS price_levels (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      company_id INTEGER NOT NULL,
      company_name TEXT NOT NULL,
      entity_type TEXT NOT NULL DEFAULT 'price_levels',
      price_level_name TEXT NOT NULL,
      normalized_name TEXT NOT NULL,
      tally_guid TEXT,
      tally_master_id TEXT,
      alter_id TEXT,
      external_key TEXT NOT NULL UNIQUE,
      raw_json TEXT,
      last_synced_at TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS cost_categories (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      company_id INTEGER NOT NULL,
      company_name TEXT NOT NULL,
      entity_type TEXT NOT NULL DEFAULT 'cost_categories',
      category_name TEXT NOT NULL,
      normalized_name TEXT NOT NULL,
      allocated_in TEXT,
      revenue_led_for_opbal TEXT,
      tally_guid TEXT,
      tally_master_id TEXT,
      alter_id TEXT,
      external_key TEXT NOT NULL UNIQUE,
      raw_json TEXT,
      last_synced_at TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS cost_centres (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      company_id INTEGER NOT NULL,
      company_name TEXT NOT NULL,
      entity_type TEXT NOT NULL DEFAULT 'cost_centres',
      cost_centre_name TEXT NOT NULL,
      normalized_name TEXT NOT NULL,
      parent_group TEXT,
      category TEXT,
      tally_guid TEXT,
      tally_master_id TEXT,
      alter_id TEXT,
      external_key TEXT NOT NULL UNIQUE,
      raw_json TEXT,
      last_synced_at TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS currencies (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      company_id INTEGER NOT NULL,
      company_name TEXT NOT NULL,
      entity_type TEXT NOT NULL DEFAULT 'currencies',
      currency_name TEXT NOT NULL,
      normalized_name TEXT NOT NULL,
      formal_name TEXT,
      original_name TEXT,
      decimal_places TEXT,
      is_symbol_suffixed TEXT,
      tally_guid TEXT,
      tally_master_id TEXT,
      alter_id TEXT,
      external_key TEXT NOT NULL UNIQUE,
      raw_json TEXT,
      last_synced_at TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS budgets (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      company_id INTEGER NOT NULL,
      company_name TEXT NOT NULL,
      entity_type TEXT NOT NULL DEFAULT 'budgets',
      budget_name TEXT NOT NULL,
      normalized_name TEXT NOT NULL,
      parent_group TEXT,
      period TEXT,
      tally_guid TEXT,
      tally_master_id TEXT,
      alter_id TEXT,
      external_key TEXT NOT NULL UNIQUE,
      raw_json TEXT,
      last_synced_at TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS vouchers (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      company_id INTEGER NOT NULL,
      company_name TEXT NOT NULL,
      voucher_number TEXT NOT NULL,
      voucher_type TEXT NOT NULL,
      voucher_date TEXT NOT NULL,
      party_ledger_name TEXT,
      normalized_party_ledger_name TEXT,
      amount TEXT,
      is_optional TEXT,
      is_cancelled TEXT,
      is_deleted INTEGER NOT NULL DEFAULT 0,
      narration TEXT,
      reference_number TEXT,
      tally_guid TEXT,
      tally_master_id TEXT,
      external_key TEXT NOT NULL UNIQUE,
      raw_json TEXT,
      last_synced_at TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS voucher_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      voucher_id INTEGER NOT NULL,
      company_id INTEGER NOT NULL,
      company_name TEXT NOT NULL,
      voucher_number TEXT,
      voucher_external_key TEXT,
      voucher_type TEXT,
      voucher_date TEXT,
      item_name TEXT,
      normalized_item_name TEXT,
      quantity TEXT,
      unit TEXT,
      rate TEXT,
      amount TEXT,
      discount TEXT,
      godown TEXT,
      batch TEXT,
      raw_json TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      FOREIGN KEY (voucher_id) REFERENCES vouchers(id) ON DELETE CASCADE,
      FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS bill_references (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      company_id INTEGER NOT NULL,
      company_name TEXT NOT NULL,
      entity_type TEXT NOT NULL DEFAULT 'bill_references',
      voucher_number TEXT,
      voucher_type TEXT,
      voucher_date TEXT,
      party_name TEXT,
      ledger_name TEXT,
      bill_name TEXT,
      bill_type TEXT,
      amount TEXT,
      credit_period TEXT,
      due_date TEXT,
      voucher_external_key TEXT,
      external_key TEXT NOT NULL UNIQUE,
      raw_json TEXT,
      last_synced_at TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS stock_batches (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      company_id INTEGER NOT NULL,
      company_name TEXT NOT NULL,
      entity_type TEXT NOT NULL DEFAULT 'stock_batches',
      voucher_number TEXT,
      voucher_type TEXT,
      voucher_date TEXT,
      voucher_external_key TEXT,
      item_name TEXT,
      normalized_item_name TEXT,
      godown_name TEXT,
      batch_name TEXT,
      order_number TEXT,
      quantity TEXT,
      rate TEXT,
      amount TEXT,
      external_key TEXT NOT NULL UNIQUE,
      raw_json TEXT,
      last_synced_at TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS stock_snapshots (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      company_id INTEGER NOT NULL,
      company_name TEXT NOT NULL,
      item_name TEXT,
      normalized_item_name TEXT,
      opening_qty TEXT,
      opening_value TEXT,
      inward_qty TEXT,
      inward_value TEXT,
      outward_qty TEXT,
      outward_value TEXT,
      closing_qty TEXT,
      closing_value TEXT,
      rate TEXT,
      snapshot_at TEXT NOT NULL,
      raw_json TEXT,
      created_at TEXT NOT NULL,
      FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS trial_balance_lines (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      company_id INTEGER NOT NULL,
      company_name TEXT NOT NULL,
      entity_type TEXT NOT NULL DEFAULT 'trial_balance',
      ledger_name TEXT NOT NULL,
      parent_group TEXT,
      debit_amount TEXT,
      credit_amount TEXT,
      closing_balance TEXT,
      from_date TEXT,
      to_date TEXT,
      external_key TEXT NOT NULL UNIQUE,
      tally_guid TEXT,
      tally_master_id TEXT,
      alter_id TEXT,
      raw_json TEXT,
      last_synced_at TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS stock_summary_lines (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      company_id INTEGER NOT NULL,
      company_name TEXT NOT NULL,
      entity_type TEXT NOT NULL DEFAULT 'stock_summary',
      item_name TEXT NOT NULL,
      parent_group TEXT,
      opening_qty TEXT,
      opening_value TEXT,
      inward_qty TEXT,
      inward_value TEXT,
      outward_qty TEXT,
      outward_value TEXT,
      closing_qty TEXT,
      closing_value TEXT,
      rate TEXT,
      snapshot_date TEXT,
      external_key TEXT NOT NULL UNIQUE,
      tally_guid TEXT,
      tally_master_id TEXT,
      alter_id TEXT,
      raw_json TEXT,
      last_synced_at TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS sales_orders (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      company_id INTEGER NOT NULL,
      company_name TEXT NOT NULL,
      entity_type TEXT NOT NULL DEFAULT 'sales_orders',
      order_number TEXT NOT NULL,
      order_date TEXT,
      party_ledger_name TEXT,
      amount TEXT,
      narration TEXT,
      tally_guid TEXT,
      tally_master_id TEXT,
      alter_id TEXT,
      external_key TEXT NOT NULL UNIQUE,
      raw_json TEXT,
      last_synced_at TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS sales_order_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      company_id INTEGER NOT NULL,
      company_name TEXT NOT NULL,
      entity_type TEXT NOT NULL DEFAULT 'sales_order_items',
      sales_order_external_key TEXT NOT NULL,
      order_number TEXT,
      item_name TEXT,
      quantity TEXT,
      unit TEXT,
      rate TEXT,
      amount TEXT,
      line_index INTEGER NOT NULL DEFAULT 0,
      external_key TEXT NOT NULL UNIQUE,
      tally_guid TEXT,
      tally_master_id TEXT,
      alter_id TEXT,
      raw_json TEXT,
      last_synced_at TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS purchase_orders (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      company_id INTEGER NOT NULL,
      company_name TEXT NOT NULL,
      entity_type TEXT NOT NULL DEFAULT 'purchase_orders',
      order_number TEXT NOT NULL,
      order_date TEXT,
      party_ledger_name TEXT,
      amount TEXT,
      narration TEXT,
      is_optional TEXT,
      is_cancelled TEXT,
      tally_guid TEXT,
      tally_master_id TEXT,
      alter_id TEXT,
      external_key TEXT NOT NULL UNIQUE,
      raw_json TEXT,
      last_synced_at TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS purchase_order_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      company_id INTEGER NOT NULL,
      company_name TEXT NOT NULL,
      entity_type TEXT NOT NULL DEFAULT 'purchase_order_items',
      purchase_order_external_key TEXT NOT NULL,
      order_number TEXT,
      item_name TEXT,
      quantity TEXT,
      unit TEXT,
      rate TEXT,
      amount TEXT,
      line_index INTEGER NOT NULL DEFAULT 0,
      external_key TEXT NOT NULL UNIQUE,
      tally_guid TEXT,
      tally_master_id TEXT,
      alter_id TEXT,
      raw_json TEXT,
      last_synced_at TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      FOREIGN KEY (company_id) REFERENCES companies(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS sync_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      company_name TEXT NOT NULL,
      sync_type TEXT NOT NULL,
      entity_type TEXT NOT NULL,
      status TEXT NOT NULL,
      started_at TEXT NOT NULL,
      finished_at TEXT,
      records_fetched INTEGER NOT NULL DEFAULT 0,
      records_inserted INTEGER NOT NULL DEFAULT 0,
      records_updated INTEGER NOT NULL DEFAULT 0,
      records_failed INTEGER NOT NULL DEFAULT 0,
      error_message TEXT,
      details_json TEXT
    );

    CREATE TABLE IF NOT EXISTS tally_entity_snapshots (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      company_name TEXT NOT NULL,
      entity_type TEXT NOT NULL,
      captured_at TEXT NOT NULL,
      request_xml TEXT,
      raw_xml TEXT,
      parsed_json TEXT,
      normalized_json TEXT,
      raw_count INTEGER NOT NULL DEFAULT 0,
      parsed_count INTEGER NOT NULL DEFAULT 0,
      normalized_count INTEGER NOT NULL DEFAULT 0,
      sqlite_count INTEGER NOT NULL DEFAULT 0,
      warnings_json TEXT
    );

    CREATE TABLE IF NOT EXISTS sync_errors (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      company_name TEXT NOT NULL,
      entity_type TEXT NOT NULL,
      error_message TEXT NOT NULL,
      details_json TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS sync_runs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      company_name TEXT NOT NULL,
      sync_type TEXT NOT NULL,
      status TEXT NOT NULL,
      started_at TEXT NOT NULL,
      finished_at TEXT,
      error_message TEXT,
      details_json TEXT
    );

    CREATE TABLE IF NOT EXISTS sync_batches (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      run_id INTEGER,
      company_name TEXT NOT NULL,
      entity_type TEXT NOT NULL,
      fetch_depth TEXT NOT NULL,
      date_from TEXT,
      date_to TEXT,
      voucher_type TEXT,
      estimated_risk TEXT,
      request_started_at TEXT,
      request_finished_at TEXT,
      response_size_mb REAL NOT NULL DEFAULT 0,
      raw_count INTEGER NOT NULL DEFAULT 0,
      parsed_count INTEGER NOT NULL DEFAULT 0,
      normalized_count INTEGER NOT NULL DEFAULT 0,
      saved_count INTEGER NOT NULL DEFAULT 0,
      failed_count INTEGER NOT NULL DEFAULT 0,
      split_count INTEGER NOT NULL DEFAULT 0,
      retry_count INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'pending',
      error_message TEXT,
      debug_dir TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS sync_state (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      company_name TEXT NOT NULL,
      entity_type TEXT NOT NULL,
      last_committed_alter_id INTEGER NOT NULL DEFAULT 0,
      temp_alter_id INTEGER NOT NULL DEFAULT 0,
      last_successful_sync_at TEXT,
      last_failed_sync_at TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      UNIQUE(company_name, entity_type)
    );

    CREATE TABLE IF NOT EXISTS tally_ledger_index (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      company_name TEXT NOT NULL,
      entity_type TEXT NOT NULL DEFAULT 'ledger',
      name TEXT NOT NULL,
      guid TEXT,
      master_id TEXT,
      alter_id INTEGER NOT NULL DEFAULT 0,
      parent TEXT,
      changed_status TEXT NOT NULL DEFAULT 'NEW',
      last_seen_at TEXT,
      last_synced_at TEXT,
      UNIQUE(company_name, name)
    );

    CREATE TABLE IF NOT EXISTS tally_stock_item_index (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      company_name TEXT NOT NULL,
      entity_type TEXT NOT NULL DEFAULT 'stock_item',
      name TEXT NOT NULL,
      guid TEXT,
      master_id TEXT,
      alter_id INTEGER NOT NULL DEFAULT 0,
      parent TEXT,
      base_units TEXT,
      changed_status TEXT NOT NULL DEFAULT 'NEW',
      last_seen_at TEXT,
      last_synced_at TEXT,
      UNIQUE(company_name, name)
    );

    CREATE TABLE IF NOT EXISTS tally_voucher_index (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      company_name TEXT NOT NULL,
      entity_type TEXT NOT NULL DEFAULT 'voucher',
      name TEXT,
      guid TEXT,
      master_id TEXT,
      alter_id INTEGER NOT NULL DEFAULT 0,
      date TEXT,
      voucher_number TEXT,
      voucher_type TEXT,
      party_ledger_name TEXT,
      amount TEXT,
      changed_status TEXT NOT NULL DEFAULT 'NEW',
      last_seen_at TEXT,
      last_synced_at TEXT,
      UNIQUE(company_name, voucher_type, voucher_number, date, master_id)
    );

    CREATE TABLE IF NOT EXISTS tally_sales_order_index (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      company_name TEXT NOT NULL,
      entity_type TEXT NOT NULL DEFAULT 'sales_order',
      name TEXT,
      guid TEXT,
      master_id TEXT,
      alter_id INTEGER NOT NULL DEFAULT 0,
      date TEXT,
      voucher_number TEXT,
      voucher_type TEXT,
      party_ledger_name TEXT,
      changed_status TEXT NOT NULL DEFAULT 'NEW',
      last_seen_at TEXT,
      last_synced_at TEXT,
      UNIQUE(company_name, voucher_number, date, master_id)
    );

    CREATE TABLE IF NOT EXISTS tally_stock_group_index (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      company_name TEXT NOT NULL,
      entity_type TEXT NOT NULL DEFAULT 'stock_group',
      name TEXT NOT NULL,
      guid TEXT,
      master_id TEXT,
      alter_id INTEGER NOT NULL DEFAULT 0,
      parent TEXT,
      changed_status TEXT NOT NULL DEFAULT 'NEW',
      last_seen_at TEXT,
      last_synced_at TEXT,
      UNIQUE(company_name, name)
    );

    CREATE TABLE IF NOT EXISTS tally_ledger_group_index (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      company_name TEXT NOT NULL,
      entity_type TEXT NOT NULL DEFAULT 'ledger_group',
      name TEXT NOT NULL,
      guid TEXT,
      master_id TEXT,
      alter_id INTEGER NOT NULL DEFAULT 0,
      parent TEXT,
      changed_status TEXT NOT NULL DEFAULT 'NEW',
      last_seen_at TEXT,
      last_synced_at TEXT,
      UNIQUE(company_name, name)
    );

    CREATE TABLE IF NOT EXISTS voucher_ledger_entries (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      voucher_id INTEGER,
      company_name TEXT NOT NULL,
      voucher_external_key TEXT,
      voucher_number TEXT,
      ledger_name TEXT,
      amount TEXT,
      is_deemed_positive TEXT,
      raw_json TEXT,
      external_key TEXT UNIQUE,
      last_synced_at TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS raw_tally_responses (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      company_name TEXT NOT NULL,
      entity_type TEXT NOT NULL,
      request_url TEXT,
      request_xml TEXT,
      response_xml TEXT,
      response_bytes INTEGER NOT NULL DEFAULT 0,
      parsed_json TEXT,
      normalized_json TEXT,
      summary_json TEXT,
      captured_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS raw_tally_objects (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      company_name TEXT NOT NULL,
      entity_type TEXT NOT NULL,
      external_key TEXT,
      tally_guid TEXT,
      tally_master_id TEXT,
      alter_id TEXT,
      raw_json TEXT NOT NULL,
      captured_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS entity_debug_runs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      company_name TEXT NOT NULL,
      entity_type TEXT NOT NULL,
      debug_dir TEXT,
      request_sent INTEGER NOT NULL DEFAULT 0,
      response_received INTEGER NOT NULL DEFAULT 0,
      response_bytes INTEGER NOT NULL DEFAULT 0,
      parsed_successfully INTEGER NOT NULL DEFAULT 0,
      normal_path_count INTEGER NOT NULL DEFAULT 0,
      fallback_path_count INTEGER NOT NULL DEFAULT 0,
      found_paths_json TEXT,
      normalized_count INTEGER NOT NULL DEFAULT 0,
      saved_count INTEGER NOT NULL DEFAULT 0,
      failed_count INTEGER NOT NULL DEFAULT 0,
      sample_records_json TEXT,
      errors_json TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS sync_coverage (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      company_name TEXT NOT NULL,
      entity_type TEXT NOT NULL,
      from_date TEXT NOT NULL,
      to_date TEXT NOT NULL,
      status TEXT NOT NULL,
      last_run_id INTEGER,
      record_count INTEGER NOT NULL DEFAULT 0,
      error_message TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      UNIQUE(company_name, entity_type, from_date, to_date)
    );

    CREATE TABLE IF NOT EXISTS sales_order_export_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      sourceOrderId TEXT NOT NULL,
      firm TEXT NOT NULL,
      tallyCompanyName TEXT NOT NULL,
      partyLedgerName TEXT NOT NULL,
      orderDate TEXT NOT NULL,
      itemCount INTEGER NOT NULL DEFAULT 0,
      totalQty REAL NOT NULL DEFAULT 0,
      totalAmount REAL NOT NULL DEFAULT 0,
      status TEXT NOT NULL,
      dryRunOk INTEGER NOT NULL DEFAULT 0,
      pushedAt TEXT,
      requestXmlPath TEXT,
      responseXmlPath TEXT,
      tallyVoucherNumber TEXT,
      tallyResponseSummary TEXT,
      createdBy TEXT,
      approvedBy TEXT,
      errorMessage TEXT,
      forceReason TEXT,
      createdAt TEXT NOT NULL,
      updatedAt TEXT NOT NULL
    );

  `);

  ensureColumn(db, "companies", "raw_json", "TEXT");
  ensureColumn(db, "companies", "alter_id", "TEXT");
  ensureColumn(db, "ledger_groups", "entity_type", "TEXT NOT NULL DEFAULT 'ledger_groups'");
  ensureColumn(db, "ledger_groups", "alter_id", "TEXT");
  ensureColumn(db, "ledger_groups", "reserved_name", "TEXT");
  ensureColumn(db, "ledger_groups", "is_revenue", "TEXT");
  ensureColumn(db, "ledger_groups", "is_deemed_positive", "TEXT");
  ensureColumn(db, "ledger_groups", "affects_gross_profit", "TEXT");
  ensureColumn(db, "ledger_groups", "is_addable", "TEXT");
  ensureColumn(db, "ledger_groups", "hierarchy_depth", "INTEGER NOT NULL DEFAULT 0");
  ensureColumn(db, "ledger_groups", "hierarchy_path", "TEXT");
  ensureColumn(db, "ledgers", "entity_type", "TEXT NOT NULL DEFAULT 'ledgers'");
  ensureColumn(db, "ledgers", "alter_id", "TEXT");
  ensureColumn(db, "ledgers", "aliases", "TEXT");
  ensureColumn(db, "ledgers", "alias_count", "INTEGER NOT NULL DEFAULT 0");
  ensureColumn(db, "ledgers", "opening_balance_display", "TEXT");
  ensureColumn(db, "ledgers", "closing_balance_display", "TEXT");
  ensureColumn(db, "ledgers", "price_level", "TEXT");
  ensureColumn(db, "ledgers", "master_opening_balance", "TEXT");
  ensureColumn(db, "ledgers", "master_closing_balance", "TEXT");
  ensureColumn(db, "ledgers", "balance_from_date", "TEXT");
  ensureColumn(db, "ledgers", "balance_to_date", "TEXT");
  ensureColumn(db, "ledgers", "is_deleted", "INTEGER NOT NULL DEFAULT 0");
  ensureColumn(db, "stock_items", "entity_type", "TEXT NOT NULL DEFAULT 'stock_items'");
  ensureColumn(db, "stock_items", "alter_id", "TEXT");
  ensureColumn(db, "stock_items", "aliases", "TEXT");
  ensureColumn(db, "stock_items", "alias_count", "INTEGER NOT NULL DEFAULT 0");
  ensureColumn(db, "stock_items", "description", "TEXT");
  ensureColumn(db, "stock_items", "is_deleted", "INTEGER NOT NULL DEFAULT 0");
  ensureColumn(db, "ledger_report_balances", "alter_id", "TEXT");
  ensureColumn(db, "vouchers", "entity_type", "TEXT NOT NULL DEFAULT 'vouchers'");
  ensureColumn(db, "vouchers", "alter_id", "TEXT");
  ensureColumn(db, "vouchers", "is_optional", "TEXT");
  ensureColumn(db, "vouchers", "is_cancelled", "TEXT");
  ensureColumn(db, "vouchers", "is_deleted", "INTEGER NOT NULL DEFAULT 0");
  ensureColumn(db, "voucher_items", "entity_type", "TEXT NOT NULL DEFAULT 'voucher_items'");
  ensureColumn(db, "voucher_items", "external_key", "TEXT");
  ensureColumn(db, "voucher_items", "last_synced_at", "TEXT");
  ensureColumn(db, "voucher_items", "voucher_external_key", "TEXT");
  ensureColumn(db, "voucher_items", "voucher_type", "TEXT");
  ensureColumn(db, "voucher_items", "voucher_date", "TEXT");
  ensureColumn(db, "bill_references", "voucher_external_key", "TEXT");
  ensureColumn(db, "stock_batches", "voucher_external_key", "TEXT");
  for (const table of [
    "tally_ledger_index",
    "tally_stock_item_index",
    "tally_voucher_index",
    "tally_sales_order_index",
    "tally_stock_group_index",
    "tally_ledger_group_index"
  ]) {
    ensureColumn(db, table, "name", "TEXT");
    ensureColumn(db, table, "date", "TEXT");
    ensureColumn(db, table, "voucher_number", "TEXT");
    ensureColumn(db, table, "voucher_type", "TEXT");
    ensureColumn(db, table, "party_ledger_name", "TEXT");
    ensureColumn(db, table, "amount", "TEXT");
    ensureColumn(db, table, "parent", "TEXT");
    ensureColumn(db, table, "base_units", "TEXT");
    ensureColumn(db, table, "is_deleted", "INTEGER NOT NULL DEFAULT 0");
  }
  ensureColumn(db, "tally_voucher_index", "identity_key", "TEXT");
  // Where each batch's time went -- Tally, parse, extract, write, debug, and
  // any wait for Tally to come free. See BatchTiming in stagedSync.ts.
  ensureColumn(db, "sync_batches", "timing_json", "TEXT");
  ensureColumn(db, "tally_sales_order_index", "identity_key", "TEXT");

  db.exec(`
    CREATE UNIQUE INDEX IF NOT EXISTS idx_companies_external_key ON companies(external_key);
    CREATE INDEX IF NOT EXISTS idx_ledgers_company_name ON ledgers(company_name);
    CREATE INDEX IF NOT EXISTS idx_ledgers_normalized_name ON ledgers(normalized_name);
    CREATE UNIQUE INDEX IF NOT EXISTS idx_ledgers_external_key ON ledgers(external_key);
    CREATE INDEX IF NOT EXISTS idx_ledger_groups_company_name ON ledger_groups(company_name);
    CREATE INDEX IF NOT EXISTS idx_ledger_groups_normalized_name ON ledger_groups(normalized_name);
    CREATE UNIQUE INDEX IF NOT EXISTS idx_ledger_groups_external_key ON ledger_groups(external_key);
    CREATE INDEX IF NOT EXISTS idx_ledger_group_balances_company_period ON ledger_group_balances(company_name, from_date, to_date);
    CREATE UNIQUE INDEX IF NOT EXISTS idx_ledger_group_balances_external_key ON ledger_group_balances(external_key);
    CREATE INDEX IF NOT EXISTS idx_stock_items_company_name ON stock_items(company_name);
    CREATE INDEX IF NOT EXISTS idx_stock_items_normalized_name ON stock_items(normalized_name);
    CREATE UNIQUE INDEX IF NOT EXISTS idx_stock_items_external_key ON stock_items(external_key);
    CREATE INDEX IF NOT EXISTS idx_ledger_report_balances_company_name ON ledger_report_balances(company_name);
    CREATE INDEX IF NOT EXISTS idx_ledger_report_balances_ledger_name ON ledger_report_balances(ledger_name);
    CREATE UNIQUE INDEX IF NOT EXISTS idx_ledger_report_balances_external_key ON ledger_report_balances(external_key);
    CREATE INDEX IF NOT EXISTS idx_receivables_company_name ON receivables(company_name);
    CREATE INDEX IF NOT EXISTS idx_receivables_ledger_name ON receivables(ledger_name);
    CREATE INDEX IF NOT EXISTS idx_payables_company_name ON payables(company_name);
    CREATE INDEX IF NOT EXISTS idx_payables_ledger_name ON payables(ledger_name);
    CREATE INDEX IF NOT EXISTS idx_stock_groups_company_name ON stock_groups(company_name);
    CREATE INDEX IF NOT EXISTS idx_stock_categories_company_name ON stock_categories(company_name);
    CREATE INDEX IF NOT EXISTS idx_units_company_name ON units(company_name);
    CREATE INDEX IF NOT EXISTS idx_godowns_company_name ON godowns(company_name);
    CREATE INDEX IF NOT EXISTS idx_voucher_types_company_name ON voucher_types(company_name);
    CREATE INDEX IF NOT EXISTS idx_price_levels_company_name ON price_levels(company_name);
    CREATE INDEX IF NOT EXISTS idx_cost_categories_company_name ON cost_categories(company_name);
    CREATE INDEX IF NOT EXISTS idx_cost_centres_company_name ON cost_centres(company_name);
    CREATE INDEX IF NOT EXISTS idx_currencies_company_name ON currencies(company_name);
    CREATE INDEX IF NOT EXISTS idx_budgets_company_name ON budgets(company_name);
    CREATE INDEX IF NOT EXISTS idx_vouchers_company_name ON vouchers(company_name);
    CREATE INDEX IF NOT EXISTS idx_vouchers_voucher_date ON vouchers(voucher_date);
    CREATE INDEX IF NOT EXISTS idx_vouchers_party_ledger_name ON vouchers(party_ledger_name);
    CREATE UNIQUE INDEX IF NOT EXISTS idx_vouchers_external_key ON vouchers(external_key);
    CREATE INDEX IF NOT EXISTS idx_voucher_items_company_name ON voucher_items(company_name);
    CREATE INDEX IF NOT EXISTS idx_voucher_items_item_name ON voucher_items(item_name);
    CREATE INDEX IF NOT EXISTS idx_voucher_items_parent ON voucher_items(company_name, voucher_external_key);
    CREATE INDEX IF NOT EXISTS idx_bill_references_company_name ON bill_references(company_name);
    CREATE INDEX IF NOT EXISTS idx_bill_references_ledger_name ON bill_references(ledger_name);
    CREATE INDEX IF NOT EXISTS idx_bill_references_parent ON bill_references(company_name, voucher_external_key);
    CREATE INDEX IF NOT EXISTS idx_stock_batches_company_name ON stock_batches(company_name);
    CREATE INDEX IF NOT EXISTS idx_stock_batches_item_name ON stock_batches(item_name);
    CREATE INDEX IF NOT EXISTS idx_stock_batches_parent ON stock_batches(company_name, voucher_external_key);
    CREATE INDEX IF NOT EXISTS idx_sync_logs_company_name ON sync_logs(company_name);
    CREATE INDEX IF NOT EXISTS idx_sync_logs_started_at ON sync_logs(started_at);
    CREATE INDEX IF NOT EXISTS idx_tally_entity_snapshots_company_name ON tally_entity_snapshots(company_name);
    CREATE INDEX IF NOT EXISTS idx_tally_entity_snapshots_entity_type ON tally_entity_snapshots(entity_type);
    CREATE INDEX IF NOT EXISTS idx_trial_balance_company_name ON trial_balance_lines(company_name);
    CREATE INDEX IF NOT EXISTS idx_stock_summary_lines_company_name ON stock_summary_lines(company_name);
    CREATE INDEX IF NOT EXISTS idx_sales_orders_company_name ON sales_orders(company_name);
    CREATE INDEX IF NOT EXISTS idx_sales_order_items_company_name ON sales_order_items(company_name);
    CREATE INDEX IF NOT EXISTS idx_purchase_orders_company_name ON purchase_orders(company_name);
    CREATE INDEX IF NOT EXISTS idx_purchase_order_items_company_name ON purchase_order_items(company_name);
    CREATE INDEX IF NOT EXISTS idx_sync_errors_company_name ON sync_errors(company_name);
    CREATE INDEX IF NOT EXISTS idx_raw_tally_responses_company_name ON raw_tally_responses(company_name);
    CREATE INDEX IF NOT EXISTS idx_raw_tally_objects_company_name ON raw_tally_objects(company_name);
    CREATE INDEX IF NOT EXISTS idx_entity_debug_runs_company_name ON entity_debug_runs(company_name);
    CREATE UNIQUE INDEX IF NOT EXISTS idx_voucher_items_external_key ON voucher_items(external_key);
    CREATE INDEX IF NOT EXISTS idx_sync_batches_company_entity ON sync_batches(company_name, entity_type);
    CREATE INDEX IF NOT EXISTS idx_sync_state_company_entity ON sync_state(company_name, entity_type);
    CREATE INDEX IF NOT EXISTS idx_sync_coverage_company_entity_dates ON sync_coverage(company_name, entity_type, from_date, to_date, status);
    CREATE INDEX IF NOT EXISTS idx_tally_voucher_index_company_type_date ON tally_voucher_index(company_name, voucher_type, date);
    CREATE UNIQUE INDEX IF NOT EXISTS idx_tally_voucher_index_identity ON tally_voucher_index(company_name, identity_key);
    CREATE UNIQUE INDEX IF NOT EXISTS idx_tally_sales_order_index_identity ON tally_sales_order_index(company_name, identity_key);
    -- Which fresh-sync candidate a database came from. A candidate writes its
    -- id here when it is created; after a handover the live mirror carries it
    -- too, which is how recovery tells "the handover committed" from "it did
    -- not" without trusting timing. See storage/syncCandidate.ts.
    CREATE TABLE IF NOT EXISTS mirror_meta (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    -- The per-batch write path looks rows up by every one of these. Without
    -- them each voucher in a batch scanned whole tables -- the vouchers table
    -- twice, for older copies of itself by GUID or MASTERID, and every child
    -- table once while purging -- so a full sync slowed down as its own
    -- database grew. In one long run that went from 38 ms of
    -- write per voucher at the start, 689 ms at the end, and 5.7 of its 9.9
    -- hours spent writing rather than waiting on Tally.
    CREATE INDEX IF NOT EXISTS idx_vouchers_company_guid ON vouchers(company_name, tally_guid);
    CREATE INDEX IF NOT EXISTS idx_vouchers_company_master_id ON vouchers(company_name, tally_master_id);
    -- The next order number is read from this index alone. Without it every app
    -- order read every voucher of the company (15 s cold).
    CREATE INDEX IF NOT EXISTS idx_vouchers_company_type_number ON vouchers(company_name, voucher_type, voucher_number);
    CREATE INDEX IF NOT EXISTS idx_sales_orders_company_guid ON sales_orders(company_name, tally_guid);
    CREATE INDEX IF NOT EXISTS idx_sales_orders_company_master_id ON sales_orders(company_name, tally_master_id);
    CREATE INDEX IF NOT EXISTS idx_purchase_orders_company_guid ON purchase_orders(company_name, tally_guid);
    CREATE INDEX IF NOT EXISTS idx_purchase_orders_company_master_id ON purchase_orders(company_name, tally_master_id);
    CREATE INDEX IF NOT EXISTS idx_voucher_ledger_entries_parent ON voucher_ledger_entries(company_name, voucher_external_key);
    -- voucher_id leads: deleting a voucher makes SQLite look up its items by
    -- voucher_id alone to honour the ON DELETE CASCADE, and the purge adds
    -- the company. One index serves both.
    CREATE INDEX IF NOT EXISTS idx_voucher_items_voucher_company ON voucher_items(voucher_id, company_name);
    CREATE INDEX IF NOT EXISTS idx_bill_references_voucher_identity ON bill_references(company_name, voucher_type, voucher_number, voucher_date);
    CREATE INDEX IF NOT EXISTS idx_stock_batches_voucher_identity ON stock_batches(company_name, voucher_type, voucher_number, voucher_date);
    CREATE INDEX IF NOT EXISTS idx_sales_order_items_parent ON sales_order_items(company_name, sales_order_external_key);
    CREATE INDEX IF NOT EXISTS idx_purchase_order_items_parent ON purchase_order_items(company_name, purchase_order_external_key);
    CREATE INDEX IF NOT EXISTS idx_tally_voucher_index_company_guid ON tally_voucher_index(company_name, guid);
    CREATE INDEX IF NOT EXISTS idx_tally_voucher_index_company_master_id ON tally_voucher_index(company_name, master_id);
    CREATE INDEX IF NOT EXISTS idx_tally_voucher_index_company_alter_id ON tally_voucher_index(company_name, alter_id);
    CREATE INDEX IF NOT EXISTS idx_tally_sales_order_index_company_guid ON tally_sales_order_index(company_name, guid);
    CREATE INDEX IF NOT EXISTS idx_tally_sales_order_index_company_master_id ON tally_sales_order_index(company_name, master_id);
    CREATE INDEX IF NOT EXISTS idx_tally_sales_order_index_company_alter_id ON tally_sales_order_index(company_name, alter_id);
    CREATE INDEX IF NOT EXISTS idx_sales_order_export_logs_company ON sales_order_export_logs(tallyCompanyName);
    CREATE UNIQUE INDEX IF NOT EXISTS idx_sales_order_export_logs_success_source
      ON sales_order_export_logs(sourceOrderId)
      WHERE status = 'exported';
  `);
}

function ensureColumn(db: Database.Database, table: string, column: string, definition: string): void {
  const columns = db.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>;
  if (!columns.some((item) => item.name === column)) {
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
  }
}
