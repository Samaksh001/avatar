export const HOT_SCHEMA_VERSION = 'normalized-hot-v1';
export const NORMALIZED_HOT_TABLES = Object.freeze([
  "companies",
  "voucher_types",
  "ledger_groups",
  "stock_groups",
  "stock_items",
  "ledgers",
  "vouchers",
  "voucher_items",
  "voucher_ledger_entries",
  "sales_orders",
  "sales_order_items",
  "stock_summary_lines",
  "stock_batches",
  "godowns",
  "trial_balance_lines",
  "bill_references",
  "sync_runs",
  "sync_state",
  "sync_coverage",
  "sync_batches",
  "ledger_report_balances",
  "receivables",
  "payables",
  "stock_categories",
  "units",
  "price_levels",
  "item_price_levels",
  "cost_centres",
  "cost_categories",
  "purchase_orders",
  "purchase_order_items",
  "budgets"
]);
export const NORMALIZED_HOT_TABLE_COLUMNS = Object.freeze({
  "companies": [
    {
      "name": "id",
      "type": "INTEGER"
    },
    {
      "name": "company_name",
      "type": "TEXT"
    },
    {
      "name": "normalized_name",
      "type": "TEXT"
    },
    {
      "name": "tally_guid",
      "type": "TEXT"
    },
    {
      "name": "tally_master_id",
      "type": "TEXT"
    },
    {
      "name": "external_key",
      "type": "TEXT"
    },
    {
      "name": "is_connected",
      "type": "INTEGER"
    },
    {
      "name": "last_synced_at",
      "type": "TEXT"
    },
    {
      "name": "created_at",
      "type": "TEXT"
    },
    {
      "name": "updated_at",
      "type": "TEXT"
    },
    {
      "name": "alter_id",
      "type": "TEXT"
    }
  ],
  "voucher_types": [
    {
      "name": "id",
      "type": "INTEGER"
    },
    {
      "name": "company_id",
      "type": "INTEGER"
    },
    {
      "name": "company_name",
      "type": "TEXT"
    },
    {
      "name": "entity_type",
      "type": "TEXT"
    },
    {
      "name": "voucher_type_name",
      "type": "TEXT"
    },
    {
      "name": "normalized_name",
      "type": "TEXT"
    },
    {
      "name": "parent_group",
      "type": "TEXT"
    },
    {
      "name": "numbering_method",
      "type": "TEXT"
    },
    {
      "name": "tally_guid",
      "type": "TEXT"
    },
    {
      "name": "tally_master_id",
      "type": "TEXT"
    },
    {
      "name": "alter_id",
      "type": "TEXT"
    },
    {
      "name": "external_key",
      "type": "TEXT"
    },
    {
      "name": "last_synced_at",
      "type": "TEXT"
    },
    {
      "name": "created_at",
      "type": "TEXT"
    },
    {
      "name": "updated_at",
      "type": "TEXT"
    }
  ],
  "ledger_groups": [
    {
      "name": "id",
      "type": "INTEGER"
    },
    {
      "name": "company_id",
      "type": "INTEGER"
    },
    {
      "name": "company_name",
      "type": "TEXT"
    },
    {
      "name": "group_name",
      "type": "TEXT"
    },
    {
      "name": "normalized_name",
      "type": "TEXT"
    },
    {
      "name": "parent_group",
      "type": "TEXT"
    },
    {
      "name": "primary_group",
      "type": "TEXT"
    },
    {
      "name": "tally_guid",
      "type": "TEXT"
    },
    {
      "name": "tally_master_id",
      "type": "TEXT"
    },
    {
      "name": "external_key",
      "type": "TEXT"
    },
    {
      "name": "last_synced_at",
      "type": "TEXT"
    },
    {
      "name": "created_at",
      "type": "TEXT"
    },
    {
      "name": "updated_at",
      "type": "TEXT"
    },
    {
      "name": "entity_type",
      "type": "TEXT"
    },
    {
      "name": "alter_id",
      "type": "TEXT"
    },
    {
      "name": "reserved_name",
      "type": "TEXT"
    },
    {
      "name": "is_revenue",
      "type": "TEXT"
    },
    {
      "name": "is_deemed_positive",
      "type": "TEXT"
    },
    {
      "name": "affects_gross_profit",
      "type": "TEXT"
    },
    {
      "name": "is_addable",
      "type": "TEXT"
    },
    {
      "name": "hierarchy_depth",
      "type": "INTEGER"
    },
    {
      "name": "hierarchy_path",
      "type": "TEXT"
    }
  ],
  "stock_groups": [
    {
      "name": "id",
      "type": "INTEGER"
    },
    {
      "name": "company_id",
      "type": "INTEGER"
    },
    {
      "name": "company_name",
      "type": "TEXT"
    },
    {
      "name": "entity_type",
      "type": "TEXT"
    },
    {
      "name": "group_name",
      "type": "TEXT"
    },
    {
      "name": "normalized_name",
      "type": "TEXT"
    },
    {
      "name": "parent_group",
      "type": "TEXT"
    },
    {
      "name": "tally_guid",
      "type": "TEXT"
    },
    {
      "name": "tally_master_id",
      "type": "TEXT"
    },
    {
      "name": "alter_id",
      "type": "TEXT"
    },
    {
      "name": "external_key",
      "type": "TEXT"
    },
    {
      "name": "last_synced_at",
      "type": "TEXT"
    },
    {
      "name": "created_at",
      "type": "TEXT"
    },
    {
      "name": "updated_at",
      "type": "TEXT"
    }
  ],
  "stock_items": [
    {
      "name": "id",
      "type": "INTEGER"
    },
    {
      "name": "company_id",
      "type": "INTEGER"
    },
    {
      "name": "company_name",
      "type": "TEXT"
    },
    {
      "name": "item_name",
      "type": "TEXT"
    },
    {
      "name": "normalized_name",
      "type": "TEXT"
    },
    {
      "name": "aliases",
      "type": "TEXT"
    },
    {
      "name": "alias_count",
      "type": "INTEGER"
    },
    {
      "name": "parent_group",
      "type": "TEXT"
    },
    {
      "name": "stock_category",
      "type": "TEXT"
    },
    {
      "name": "base_unit",
      "type": "TEXT"
    },
    {
      "name": "alternate_unit",
      "type": "TEXT"
    },
    {
      "name": "hsn_code",
      "type": "TEXT"
    },
    {
      "name": "gst_rate",
      "type": "TEXT"
    },
    {
      "name": "opening_balance_qty",
      "type": "TEXT"
    },
    {
      "name": "closing_balance_qty",
      "type": "TEXT"
    },
    {
      "name": "standard_rate",
      "type": "TEXT"
    },
    {
      "name": "last_sales_rate",
      "type": "TEXT"
    },
    {
      "name": "last_purchase_rate",
      "type": "TEXT"
    },
    {
      "name": "tally_guid",
      "type": "TEXT"
    },
    {
      "name": "tally_master_id",
      "type": "TEXT"
    },
    {
      "name": "external_key",
      "type": "TEXT"
    },
    {
      "name": "needs_review",
      "type": "INTEGER"
    },
    {
      "name": "last_synced_at",
      "type": "TEXT"
    },
    {
      "name": "created_at",
      "type": "TEXT"
    },
    {
      "name": "updated_at",
      "type": "TEXT"
    },
    {
      "name": "entity_type",
      "type": "TEXT"
    },
    {
      "name": "alter_id",
      "type": "TEXT"
    },
    {
      "name": "description",
      "type": "TEXT"
    },
    {
      "name": "is_deleted",
      "type": "INTEGER"
    }
  ],
  "ledgers": [
    {
      "name": "id",
      "type": "INTEGER"
    },
    {
      "name": "company_id",
      "type": "INTEGER"
    },
    {
      "name": "company_name",
      "type": "TEXT"
    },
    {
      "name": "ledger_name",
      "type": "TEXT"
    },
    {
      "name": "normalized_name",
      "type": "TEXT"
    },
    {
      "name": "aliases",
      "type": "TEXT"
    },
    {
      "name": "alias_count",
      "type": "INTEGER"
    },
    {
      "name": "parent_group",
      "type": "TEXT"
    },
    {
      "name": "mailing_name",
      "type": "TEXT"
    },
    {
      "name": "address",
      "type": "TEXT"
    },
    {
      "name": "state",
      "type": "TEXT"
    },
    {
      "name": "country",
      "type": "TEXT"
    },
    {
      "name": "gstin",
      "type": "TEXT"
    },
    {
      "name": "mobile",
      "type": "TEXT"
    },
    {
      "name": "phone",
      "type": "TEXT"
    },
    {
      "name": "email",
      "type": "TEXT"
    },
    {
      "name": "opening_balance",
      "type": "TEXT"
    },
    {
      "name": "opening_balance_display",
      "type": "TEXT"
    },
    {
      "name": "closing_balance",
      "type": "TEXT"
    },
    {
      "name": "closing_balance_display",
      "type": "TEXT"
    },
    {
      "name": "price_level",
      "type": "TEXT"
    },
    {
      "name": "credit_limit",
      "type": "TEXT"
    },
    {
      "name": "credit_period",
      "type": "TEXT"
    },
    {
      "name": "tally_guid",
      "type": "TEXT"
    },
    {
      "name": "tally_master_id",
      "type": "TEXT"
    },
    {
      "name": "external_key",
      "type": "TEXT"
    },
    {
      "name": "needs_review",
      "type": "INTEGER"
    },
    {
      "name": "last_synced_at",
      "type": "TEXT"
    },
    {
      "name": "created_at",
      "type": "TEXT"
    },
    {
      "name": "updated_at",
      "type": "TEXT"
    },
    {
      "name": "entity_type",
      "type": "TEXT"
    },
    {
      "name": "alter_id",
      "type": "TEXT"
    },
    {
      "name": "master_opening_balance",
      "type": "TEXT"
    },
    {
      "name": "master_closing_balance",
      "type": "TEXT"
    },
    {
      "name": "balance_from_date",
      "type": "TEXT"
    },
    {
      "name": "balance_to_date",
      "type": "TEXT"
    },
    {
      "name": "is_deleted",
      "type": "INTEGER"
    }
  ],
  "vouchers": [
    {
      "name": "id",
      "type": "INTEGER"
    },
    {
      "name": "company_id",
      "type": "INTEGER"
    },
    {
      "name": "company_name",
      "type": "TEXT"
    },
    {
      "name": "voucher_number",
      "type": "TEXT"
    },
    {
      "name": "voucher_type",
      "type": "TEXT"
    },
    {
      "name": "voucher_date",
      "type": "TEXT"
    },
    {
      "name": "party_ledger_name",
      "type": "TEXT"
    },
    {
      "name": "normalized_party_ledger_name",
      "type": "TEXT"
    },
    {
      "name": "amount",
      "type": "TEXT"
    },
    {
      "name": "is_optional",
      "type": "TEXT"
    },
    {
      "name": "is_cancelled",
      "type": "TEXT"
    },
    {
      "name": "narration",
      "type": "TEXT"
    },
    {
      "name": "reference_number",
      "type": "TEXT"
    },
    {
      "name": "tally_guid",
      "type": "TEXT"
    },
    {
      "name": "tally_master_id",
      "type": "TEXT"
    },
    {
      "name": "external_key",
      "type": "TEXT"
    },
    {
      "name": "last_synced_at",
      "type": "TEXT"
    },
    {
      "name": "created_at",
      "type": "TEXT"
    },
    {
      "name": "updated_at",
      "type": "TEXT"
    },
    {
      "name": "entity_type",
      "type": "TEXT"
    },
    {
      "name": "alter_id",
      "type": "TEXT"
    },
    {
      "name": "is_deleted",
      "type": "INTEGER"
    }
  ],
  "voucher_items": [
    {
      "name": "id",
      "type": "INTEGER"
    },
    {
      "name": "voucher_id",
      "type": "INTEGER"
    },
    {
      "name": "company_id",
      "type": "INTEGER"
    },
    {
      "name": "company_name",
      "type": "TEXT"
    },
    {
      "name": "voucher_number",
      "type": "TEXT"
    },
    {
      "name": "item_name",
      "type": "TEXT"
    },
    {
      "name": "normalized_item_name",
      "type": "TEXT"
    },
    {
      "name": "quantity",
      "type": "TEXT"
    },
    {
      "name": "unit",
      "type": "TEXT"
    },
    {
      "name": "rate",
      "type": "TEXT"
    },
    {
      "name": "amount",
      "type": "TEXT"
    },
    {
      "name": "discount",
      "type": "TEXT"
    },
    {
      "name": "godown",
      "type": "TEXT"
    },
    {
      "name": "batch",
      "type": "TEXT"
    },
    {
      "name": "created_at",
      "type": "TEXT"
    },
    {
      "name": "updated_at",
      "type": "TEXT"
    },
    {
      "name": "entity_type",
      "type": "TEXT"
    },
    {
      "name": "external_key",
      "type": "TEXT"
    },
    {
      "name": "last_synced_at",
      "type": "TEXT"
    },
    {
      "name": "voucher_external_key",
      "type": "TEXT"
    },
    {
      "name": "voucher_type",
      "type": "TEXT"
    },
    {
      "name": "voucher_date",
      "type": "TEXT"
    }
  ],
  "voucher_ledger_entries": [
    {
      "name": "id",
      "type": "INTEGER"
    },
    {
      "name": "voucher_id",
      "type": "INTEGER"
    },
    {
      "name": "company_name",
      "type": "TEXT"
    },
    {
      "name": "voucher_external_key",
      "type": "TEXT"
    },
    {
      "name": "voucher_number",
      "type": "TEXT"
    },
    {
      "name": "ledger_name",
      "type": "TEXT"
    },
    {
      "name": "amount",
      "type": "TEXT"
    },
    {
      "name": "is_deemed_positive",
      "type": "TEXT"
    },
    {
      "name": "external_key",
      "type": "TEXT"
    },
    {
      "name": "last_synced_at",
      "type": "TEXT"
    },
    {
      "name": "created_at",
      "type": "TEXT"
    },
    {
      "name": "updated_at",
      "type": "TEXT"
    }
  ],
  "sales_orders": [
    {
      "name": "id",
      "type": "INTEGER"
    },
    {
      "name": "company_id",
      "type": "INTEGER"
    },
    {
      "name": "company_name",
      "type": "TEXT"
    },
    {
      "name": "entity_type",
      "type": "TEXT"
    },
    {
      "name": "order_number",
      "type": "TEXT"
    },
    {
      "name": "order_date",
      "type": "TEXT"
    },
    {
      "name": "party_ledger_name",
      "type": "TEXT"
    },
    {
      "name": "amount",
      "type": "TEXT"
    },
    {
      "name": "narration",
      "type": "TEXT"
    },
    {
      "name": "tally_guid",
      "type": "TEXT"
    },
    {
      "name": "tally_master_id",
      "type": "TEXT"
    },
    {
      "name": "alter_id",
      "type": "TEXT"
    },
    {
      "name": "external_key",
      "type": "TEXT"
    },
    {
      "name": "last_synced_at",
      "type": "TEXT"
    },
    {
      "name": "created_at",
      "type": "TEXT"
    },
    {
      "name": "updated_at",
      "type": "TEXT"
    }
  ],
  "sales_order_items": [
    {
      "name": "id",
      "type": "INTEGER"
    },
    {
      "name": "company_id",
      "type": "INTEGER"
    },
    {
      "name": "company_name",
      "type": "TEXT"
    },
    {
      "name": "entity_type",
      "type": "TEXT"
    },
    {
      "name": "sales_order_external_key",
      "type": "TEXT"
    },
    {
      "name": "order_number",
      "type": "TEXT"
    },
    {
      "name": "item_name",
      "type": "TEXT"
    },
    {
      "name": "quantity",
      "type": "TEXT"
    },
    {
      "name": "unit",
      "type": "TEXT"
    },
    {
      "name": "rate",
      "type": "TEXT"
    },
    {
      "name": "amount",
      "type": "TEXT"
    },
    {
      "name": "line_index",
      "type": "INTEGER"
    },
    {
      "name": "external_key",
      "type": "TEXT"
    },
    {
      "name": "tally_guid",
      "type": "TEXT"
    },
    {
      "name": "tally_master_id",
      "type": "TEXT"
    },
    {
      "name": "alter_id",
      "type": "TEXT"
    },
    {
      "name": "last_synced_at",
      "type": "TEXT"
    },
    {
      "name": "created_at",
      "type": "TEXT"
    },
    {
      "name": "updated_at",
      "type": "TEXT"
    }
  ],
  "stock_summary_lines": [
    {
      "name": "id",
      "type": "INTEGER"
    },
    {
      "name": "company_id",
      "type": "INTEGER"
    },
    {
      "name": "company_name",
      "type": "TEXT"
    },
    {
      "name": "entity_type",
      "type": "TEXT"
    },
    {
      "name": "item_name",
      "type": "TEXT"
    },
    {
      "name": "parent_group",
      "type": "TEXT"
    },
    {
      "name": "opening_qty",
      "type": "TEXT"
    },
    {
      "name": "opening_value",
      "type": "TEXT"
    },
    {
      "name": "inward_qty",
      "type": "TEXT"
    },
    {
      "name": "inward_value",
      "type": "TEXT"
    },
    {
      "name": "outward_qty",
      "type": "TEXT"
    },
    {
      "name": "outward_value",
      "type": "TEXT"
    },
    {
      "name": "closing_qty",
      "type": "TEXT"
    },
    {
      "name": "closing_value",
      "type": "TEXT"
    },
    {
      "name": "rate",
      "type": "TEXT"
    },
    {
      "name": "snapshot_date",
      "type": "TEXT"
    },
    {
      "name": "external_key",
      "type": "TEXT"
    },
    {
      "name": "tally_guid",
      "type": "TEXT"
    },
    {
      "name": "tally_master_id",
      "type": "TEXT"
    },
    {
      "name": "alter_id",
      "type": "TEXT"
    },
    {
      "name": "last_synced_at",
      "type": "TEXT"
    },
    {
      "name": "created_at",
      "type": "TEXT"
    },
    {
      "name": "updated_at",
      "type": "TEXT"
    }
  ],
  "stock_batches": [
    {
      "name": "id",
      "type": "INTEGER"
    },
    {
      "name": "company_id",
      "type": "INTEGER"
    },
    {
      "name": "company_name",
      "type": "TEXT"
    },
    {
      "name": "entity_type",
      "type": "TEXT"
    },
    {
      "name": "voucher_number",
      "type": "TEXT"
    },
    {
      "name": "voucher_type",
      "type": "TEXT"
    },
    {
      "name": "voucher_date",
      "type": "TEXT"
    },
    {
      "name": "item_name",
      "type": "TEXT"
    },
    {
      "name": "normalized_item_name",
      "type": "TEXT"
    },
    {
      "name": "godown_name",
      "type": "TEXT"
    },
    {
      "name": "batch_name",
      "type": "TEXT"
    },
    {
      "name": "order_number",
      "type": "TEXT"
    },
    {
      "name": "quantity",
      "type": "TEXT"
    },
    {
      "name": "rate",
      "type": "TEXT"
    },
    {
      "name": "amount",
      "type": "TEXT"
    },
    {
      "name": "external_key",
      "type": "TEXT"
    },
    {
      "name": "last_synced_at",
      "type": "TEXT"
    },
    {
      "name": "created_at",
      "type": "TEXT"
    },
    {
      "name": "updated_at",
      "type": "TEXT"
    },
    {
      "name": "voucher_external_key",
      "type": "TEXT"
    }
  ],
  "godowns": [
    {
      "name": "id",
      "type": "INTEGER"
    },
    {
      "name": "company_id",
      "type": "INTEGER"
    },
    {
      "name": "company_name",
      "type": "TEXT"
    },
    {
      "name": "entity_type",
      "type": "TEXT"
    },
    {
      "name": "godown_name",
      "type": "TEXT"
    },
    {
      "name": "normalized_name",
      "type": "TEXT"
    },
    {
      "name": "parent_group",
      "type": "TEXT"
    },
    {
      "name": "address",
      "type": "TEXT"
    },
    {
      "name": "state",
      "type": "TEXT"
    },
    {
      "name": "country",
      "type": "TEXT"
    },
    {
      "name": "pincode",
      "type": "TEXT"
    },
    {
      "name": "tally_guid",
      "type": "TEXT"
    },
    {
      "name": "tally_master_id",
      "type": "TEXT"
    },
    {
      "name": "alter_id",
      "type": "TEXT"
    },
    {
      "name": "external_key",
      "type": "TEXT"
    },
    {
      "name": "last_synced_at",
      "type": "TEXT"
    },
    {
      "name": "created_at",
      "type": "TEXT"
    },
    {
      "name": "updated_at",
      "type": "TEXT"
    }
  ],
  "trial_balance_lines": [
    {
      "name": "id",
      "type": "INTEGER"
    },
    {
      "name": "company_id",
      "type": "INTEGER"
    },
    {
      "name": "company_name",
      "type": "TEXT"
    },
    {
      "name": "entity_type",
      "type": "TEXT"
    },
    {
      "name": "ledger_name",
      "type": "TEXT"
    },
    {
      "name": "parent_group",
      "type": "TEXT"
    },
    {
      "name": "debit_amount",
      "type": "TEXT"
    },
    {
      "name": "credit_amount",
      "type": "TEXT"
    },
    {
      "name": "closing_balance",
      "type": "TEXT"
    },
    {
      "name": "from_date",
      "type": "TEXT"
    },
    {
      "name": "to_date",
      "type": "TEXT"
    },
    {
      "name": "external_key",
      "type": "TEXT"
    },
    {
      "name": "tally_guid",
      "type": "TEXT"
    },
    {
      "name": "tally_master_id",
      "type": "TEXT"
    },
    {
      "name": "alter_id",
      "type": "TEXT"
    },
    {
      "name": "last_synced_at",
      "type": "TEXT"
    },
    {
      "name": "created_at",
      "type": "TEXT"
    },
    {
      "name": "updated_at",
      "type": "TEXT"
    }
  ],
  "bill_references": [
    {
      "name": "id",
      "type": "INTEGER"
    },
    {
      "name": "company_id",
      "type": "INTEGER"
    },
    {
      "name": "company_name",
      "type": "TEXT"
    },
    {
      "name": "entity_type",
      "type": "TEXT"
    },
    {
      "name": "voucher_number",
      "type": "TEXT"
    },
    {
      "name": "voucher_type",
      "type": "TEXT"
    },
    {
      "name": "voucher_date",
      "type": "TEXT"
    },
    {
      "name": "party_name",
      "type": "TEXT"
    },
    {
      "name": "ledger_name",
      "type": "TEXT"
    },
    {
      "name": "bill_name",
      "type": "TEXT"
    },
    {
      "name": "bill_type",
      "type": "TEXT"
    },
    {
      "name": "amount",
      "type": "TEXT"
    },
    {
      "name": "credit_period",
      "type": "TEXT"
    },
    {
      "name": "due_date",
      "type": "TEXT"
    },
    {
      "name": "external_key",
      "type": "TEXT"
    },
    {
      "name": "last_synced_at",
      "type": "TEXT"
    },
    {
      "name": "created_at",
      "type": "TEXT"
    },
    {
      "name": "updated_at",
      "type": "TEXT"
    },
    {
      "name": "voucher_external_key",
      "type": "TEXT"
    }
  ],
  "sync_runs": [
    {
      "name": "id",
      "type": "INTEGER"
    },
    {
      "name": "company_name",
      "type": "TEXT"
    },
    {
      "name": "sync_type",
      "type": "TEXT"
    },
    {
      "name": "status",
      "type": "TEXT"
    },
    {
      "name": "started_at",
      "type": "TEXT"
    },
    {
      "name": "finished_at",
      "type": "TEXT"
    },
    {
      "name": "error_message",
      "type": "TEXT"
    },
    {
      "name": "details_json",
      "type": "TEXT"
    }
  ],
  "sync_state": [
    {
      "name": "id",
      "type": "INTEGER"
    },
    {
      "name": "company_name",
      "type": "TEXT"
    },
    {
      "name": "entity_type",
      "type": "TEXT"
    },
    {
      "name": "last_committed_alter_id",
      "type": "INTEGER"
    },
    {
      "name": "temp_alter_id",
      "type": "INTEGER"
    },
    {
      "name": "last_successful_sync_at",
      "type": "TEXT"
    },
    {
      "name": "last_failed_sync_at",
      "type": "TEXT"
    },
    {
      "name": "created_at",
      "type": "TEXT"
    },
    {
      "name": "updated_at",
      "type": "TEXT"
    }
  ],
  "sync_coverage": [
    {
      "name": "id",
      "type": "INTEGER"
    },
    {
      "name": "company_name",
      "type": "TEXT"
    },
    {
      "name": "entity_type",
      "type": "TEXT"
    },
    {
      "name": "from_date",
      "type": "TEXT"
    },
    {
      "name": "to_date",
      "type": "TEXT"
    },
    {
      "name": "status",
      "type": "TEXT"
    },
    {
      "name": "last_run_id",
      "type": "INTEGER"
    },
    {
      "name": "record_count",
      "type": "INTEGER"
    },
    {
      "name": "error_message",
      "type": "TEXT"
    },
    {
      "name": "created_at",
      "type": "TEXT"
    },
    {
      "name": "updated_at",
      "type": "TEXT"
    }
  ],
  "sync_batches": [
    {
      "name": "id",
      "type": "INTEGER"
    },
    {
      "name": "run_id",
      "type": "INTEGER"
    },
    {
      "name": "company_name",
      "type": "TEXT"
    },
    {
      "name": "entity_type",
      "type": "TEXT"
    },
    {
      "name": "fetch_depth",
      "type": "TEXT"
    },
    {
      "name": "date_from",
      "type": "TEXT"
    },
    {
      "name": "date_to",
      "type": "TEXT"
    },
    {
      "name": "voucher_type",
      "type": "TEXT"
    },
    {
      "name": "estimated_risk",
      "type": "TEXT"
    },
    {
      "name": "request_started_at",
      "type": "TEXT"
    },
    {
      "name": "request_finished_at",
      "type": "TEXT"
    },
    {
      "name": "response_size_mb",
      "type": "REAL"
    },
    {
      "name": "raw_count",
      "type": "INTEGER"
    },
    {
      "name": "parsed_count",
      "type": "INTEGER"
    },
    {
      "name": "normalized_count",
      "type": "INTEGER"
    },
    {
      "name": "saved_count",
      "type": "INTEGER"
    },
    {
      "name": "failed_count",
      "type": "INTEGER"
    },
    {
      "name": "split_count",
      "type": "INTEGER"
    },
    {
      "name": "retry_count",
      "type": "INTEGER"
    },
    {
      "name": "status",
      "type": "TEXT"
    },
    {
      "name": "error_message",
      "type": "TEXT"
    },
    {
      "name": "debug_dir",
      "type": "TEXT"
    },
    {
      "name": "created_at",
      "type": "TEXT"
    },
    {
      "name": "updated_at",
      "type": "TEXT"
    }
  ],
  "ledger_report_balances": [
    {
      "name": "id",
      "type": "INTEGER"
    },
    {
      "name": "company_id",
      "type": "INTEGER"
    },
    {
      "name": "company_name",
      "type": "TEXT"
    },
    {
      "name": "ledger_name",
      "type": "TEXT"
    },
    {
      "name": "normalized_name",
      "type": "TEXT"
    },
    {
      "name": "parent_group",
      "type": "TEXT"
    },
    {
      "name": "from_date",
      "type": "TEXT"
    },
    {
      "name": "to_date",
      "type": "TEXT"
    },
    {
      "name": "opening_balance",
      "type": "TEXT"
    },
    {
      "name": "opening_balance_display",
      "type": "TEXT"
    },
    {
      "name": "closing_balance",
      "type": "TEXT"
    },
    {
      "name": "closing_balance_display",
      "type": "TEXT"
    },
    {
      "name": "tally_guid",
      "type": "TEXT"
    },
    {
      "name": "alter_id",
      "type": "TEXT"
    },
    {
      "name": "external_key",
      "type": "TEXT"
    },
    {
      "name": "last_synced_at",
      "type": "TEXT"
    },
    {
      "name": "created_at",
      "type": "TEXT"
    },
    {
      "name": "updated_at",
      "type": "TEXT"
    }
  ],
  "receivables": [
    {
      "name": "id",
      "type": "INTEGER"
    },
    {
      "name": "company_id",
      "type": "INTEGER"
    },
    {
      "name": "company_name",
      "type": "TEXT"
    },
    {
      "name": "entity_type",
      "type": "TEXT"
    },
    {
      "name": "ledger_name",
      "type": "TEXT"
    },
    {
      "name": "normalized_name",
      "type": "TEXT"
    },
    {
      "name": "parent_group",
      "type": "TEXT"
    },
    {
      "name": "from_date",
      "type": "TEXT"
    },
    {
      "name": "to_date",
      "type": "TEXT"
    },
    {
      "name": "opening_balance",
      "type": "TEXT"
    },
    {
      "name": "opening_balance_display",
      "type": "TEXT"
    },
    {
      "name": "closing_balance",
      "type": "TEXT"
    },
    {
      "name": "closing_balance_display",
      "type": "TEXT"
    },
    {
      "name": "tally_guid",
      "type": "TEXT"
    },
    {
      "name": "alter_id",
      "type": "TEXT"
    },
    {
      "name": "external_key",
      "type": "TEXT"
    },
    {
      "name": "last_synced_at",
      "type": "TEXT"
    },
    {
      "name": "created_at",
      "type": "TEXT"
    },
    {
      "name": "updated_at",
      "type": "TEXT"
    }
  ],
  "payables": [
    {
      "name": "id",
      "type": "INTEGER"
    },
    {
      "name": "company_id",
      "type": "INTEGER"
    },
    {
      "name": "company_name",
      "type": "TEXT"
    },
    {
      "name": "entity_type",
      "type": "TEXT"
    },
    {
      "name": "ledger_name",
      "type": "TEXT"
    },
    {
      "name": "normalized_name",
      "type": "TEXT"
    },
    {
      "name": "parent_group",
      "type": "TEXT"
    },
    {
      "name": "from_date",
      "type": "TEXT"
    },
    {
      "name": "to_date",
      "type": "TEXT"
    },
    {
      "name": "opening_balance",
      "type": "TEXT"
    },
    {
      "name": "opening_balance_display",
      "type": "TEXT"
    },
    {
      "name": "closing_balance",
      "type": "TEXT"
    },
    {
      "name": "closing_balance_display",
      "type": "TEXT"
    },
    {
      "name": "tally_guid",
      "type": "TEXT"
    },
    {
      "name": "alter_id",
      "type": "TEXT"
    },
    {
      "name": "external_key",
      "type": "TEXT"
    },
    {
      "name": "last_synced_at",
      "type": "TEXT"
    },
    {
      "name": "created_at",
      "type": "TEXT"
    },
    {
      "name": "updated_at",
      "type": "TEXT"
    }
  ],
  "stock_categories": [
    {
      "name": "id",
      "type": "INTEGER"
    },
    {
      "name": "company_id",
      "type": "INTEGER"
    },
    {
      "name": "company_name",
      "type": "TEXT"
    },
    {
      "name": "entity_type",
      "type": "TEXT"
    },
    {
      "name": "category_name",
      "type": "TEXT"
    },
    {
      "name": "normalized_name",
      "type": "TEXT"
    },
    {
      "name": "parent_group",
      "type": "TEXT"
    },
    {
      "name": "tally_guid",
      "type": "TEXT"
    },
    {
      "name": "tally_master_id",
      "type": "TEXT"
    },
    {
      "name": "alter_id",
      "type": "TEXT"
    },
    {
      "name": "external_key",
      "type": "TEXT"
    },
    {
      "name": "last_synced_at",
      "type": "TEXT"
    },
    {
      "name": "created_at",
      "type": "TEXT"
    },
    {
      "name": "updated_at",
      "type": "TEXT"
    }
  ],
  "units": [
    {
      "name": "id",
      "type": "INTEGER"
    },
    {
      "name": "company_id",
      "type": "INTEGER"
    },
    {
      "name": "company_name",
      "type": "TEXT"
    },
    {
      "name": "entity_type",
      "type": "TEXT"
    },
    {
      "name": "unit_name",
      "type": "TEXT"
    },
    {
      "name": "normalized_name",
      "type": "TEXT"
    },
    {
      "name": "symbol",
      "type": "TEXT"
    },
    {
      "name": "formal_name",
      "type": "TEXT"
    },
    {
      "name": "tally_guid",
      "type": "TEXT"
    },
    {
      "name": "tally_master_id",
      "type": "TEXT"
    },
    {
      "name": "alter_id",
      "type": "TEXT"
    },
    {
      "name": "external_key",
      "type": "TEXT"
    },
    {
      "name": "last_synced_at",
      "type": "TEXT"
    },
    {
      "name": "created_at",
      "type": "TEXT"
    },
    {
      "name": "updated_at",
      "type": "TEXT"
    }
  ],
  "price_levels": [
    {
      "name": "id",
      "type": "INTEGER"
    },
    {
      "name": "company_id",
      "type": "INTEGER"
    },
    {
      "name": "company_name",
      "type": "TEXT"
    },
    {
      "name": "entity_type",
      "type": "TEXT"
    },
    {
      "name": "price_level_name",
      "type": "TEXT"
    },
    {
      "name": "normalized_name",
      "type": "TEXT"
    },
    {
      "name": "tally_guid",
      "type": "TEXT"
    },
    {
      "name": "tally_master_id",
      "type": "TEXT"
    },
    {
      "name": "alter_id",
      "type": "TEXT"
    },
    {
      "name": "external_key",
      "type": "TEXT"
    },
    {
      "name": "last_synced_at",
      "type": "TEXT"
    },
    {
      "name": "created_at",
      "type": "TEXT"
    },
    {
      "name": "updated_at",
      "type": "TEXT"
    }
  ],
  "item_price_levels": [
    {
      "name": "id",
      "type": "INTEGER"
    },
    {
      "name": "company_id",
      "type": "INTEGER"
    },
    {
      "name": "company_name",
      "type": "TEXT"
    },
    {
      "name": "item_name",
      "type": "TEXT"
    },
    {
      "name": "normalized_item_name",
      "type": "TEXT"
    },
    {
      "name": "price_level_name",
      "type": "TEXT"
    },
    {
      "name": "normalized_price_level_name",
      "type": "TEXT"
    },
    {
      "name": "rate",
      "type": "REAL"
    },
    {
      "name": "as_of_date",
      "type": "TEXT"
    },
    {
      "name": "external_key",
      "type": "TEXT"
    },
    {
      "name": "last_synced_at",
      "type": "TEXT"
    },
    {
      "name": "created_at",
      "type": "TEXT"
    },
    {
      "name": "updated_at",
      "type": "TEXT"
    }
  ],
  "cost_centres": [
    {
      "name": "id",
      "type": "INTEGER"
    },
    {
      "name": "company_id",
      "type": "INTEGER"
    },
    {
      "name": "company_name",
      "type": "TEXT"
    },
    {
      "name": "entity_type",
      "type": "TEXT"
    },
    {
      "name": "cost_centre_name",
      "type": "TEXT"
    },
    {
      "name": "normalized_name",
      "type": "TEXT"
    },
    {
      "name": "parent_group",
      "type": "TEXT"
    },
    {
      "name": "category",
      "type": "TEXT"
    },
    {
      "name": "tally_guid",
      "type": "TEXT"
    },
    {
      "name": "tally_master_id",
      "type": "TEXT"
    },
    {
      "name": "alter_id",
      "type": "TEXT"
    },
    {
      "name": "external_key",
      "type": "TEXT"
    },
    {
      "name": "last_synced_at",
      "type": "TEXT"
    },
    {
      "name": "created_at",
      "type": "TEXT"
    },
    {
      "name": "updated_at",
      "type": "TEXT"
    }
  ],
  "cost_categories": [
    {
      "name": "id",
      "type": "INTEGER"
    },
    {
      "name": "company_id",
      "type": "INTEGER"
    },
    {
      "name": "company_name",
      "type": "TEXT"
    },
    {
      "name": "entity_type",
      "type": "TEXT"
    },
    {
      "name": "category_name",
      "type": "TEXT"
    },
    {
      "name": "normalized_name",
      "type": "TEXT"
    },
    {
      "name": "allocated_in",
      "type": "TEXT"
    },
    {
      "name": "revenue_led_for_opbal",
      "type": "TEXT"
    },
    {
      "name": "tally_guid",
      "type": "TEXT"
    },
    {
      "name": "tally_master_id",
      "type": "TEXT"
    },
    {
      "name": "alter_id",
      "type": "TEXT"
    },
    {
      "name": "external_key",
      "type": "TEXT"
    },
    {
      "name": "last_synced_at",
      "type": "TEXT"
    },
    {
      "name": "created_at",
      "type": "TEXT"
    },
    {
      "name": "updated_at",
      "type": "TEXT"
    }
  ],
  "purchase_orders": [
    {
      "name": "id",
      "type": "INTEGER"
    },
    {
      "name": "company_id",
      "type": "INTEGER"
    },
    {
      "name": "company_name",
      "type": "TEXT"
    },
    {
      "name": "entity_type",
      "type": "TEXT"
    },
    {
      "name": "order_number",
      "type": "TEXT"
    },
    {
      "name": "order_date",
      "type": "TEXT"
    },
    {
      "name": "party_ledger_name",
      "type": "TEXT"
    },
    {
      "name": "amount",
      "type": "TEXT"
    },
    {
      "name": "narration",
      "type": "TEXT"
    },
    {
      "name": "is_optional",
      "type": "TEXT"
    },
    {
      "name": "is_cancelled",
      "type": "TEXT"
    },
    {
      "name": "tally_guid",
      "type": "TEXT"
    },
    {
      "name": "tally_master_id",
      "type": "TEXT"
    },
    {
      "name": "alter_id",
      "type": "TEXT"
    },
    {
      "name": "external_key",
      "type": "TEXT"
    },
    {
      "name": "last_synced_at",
      "type": "TEXT"
    },
    {
      "name": "created_at",
      "type": "TEXT"
    },
    {
      "name": "updated_at",
      "type": "TEXT"
    }
  ],
  "purchase_order_items": [
    {
      "name": "id",
      "type": "INTEGER"
    },
    {
      "name": "company_id",
      "type": "INTEGER"
    },
    {
      "name": "company_name",
      "type": "TEXT"
    },
    {
      "name": "entity_type",
      "type": "TEXT"
    },
    {
      "name": "purchase_order_external_key",
      "type": "TEXT"
    },
    {
      "name": "order_number",
      "type": "TEXT"
    },
    {
      "name": "item_name",
      "type": "TEXT"
    },
    {
      "name": "quantity",
      "type": "TEXT"
    },
    {
      "name": "unit",
      "type": "TEXT"
    },
    {
      "name": "rate",
      "type": "TEXT"
    },
    {
      "name": "amount",
      "type": "TEXT"
    },
    {
      "name": "line_index",
      "type": "INTEGER"
    },
    {
      "name": "external_key",
      "type": "TEXT"
    },
    {
      "name": "tally_guid",
      "type": "TEXT"
    },
    {
      "name": "tally_master_id",
      "type": "TEXT"
    },
    {
      "name": "alter_id",
      "type": "TEXT"
    },
    {
      "name": "last_synced_at",
      "type": "TEXT"
    },
    {
      "name": "created_at",
      "type": "TEXT"
    },
    {
      "name": "updated_at",
      "type": "TEXT"
    }
  ],
  "budgets": [
    {
      "name": "id",
      "type": "INTEGER"
    },
    {
      "name": "company_id",
      "type": "INTEGER"
    },
    {
      "name": "company_name",
      "type": "TEXT"
    },
    {
      "name": "entity_type",
      "type": "TEXT"
    },
    {
      "name": "budget_name",
      "type": "TEXT"
    },
    {
      "name": "normalized_name",
      "type": "TEXT"
    },
    {
      "name": "parent_group",
      "type": "TEXT"
    },
    {
      "name": "period",
      "type": "TEXT"
    },
    {
      "name": "tally_guid",
      "type": "TEXT"
    },
    {
      "name": "tally_master_id",
      "type": "TEXT"
    },
    {
      "name": "alter_id",
      "type": "TEXT"
    },
    {
      "name": "external_key",
      "type": "TEXT"
    },
    {
      "name": "last_synced_at",
      "type": "TEXT"
    },
    {
      "name": "created_at",
      "type": "TEXT"
    },
    {
      "name": "updated_at",
      "type": "TEXT"
    }
  ]
});
export const HOT_TABLES = Object.freeze([...NORMALIZED_HOT_TABLES]);
export const HOT_TABLE_COLUMNS = Object.freeze({ ...NORMALIZED_HOT_TABLE_COLUMNS });
export const HOT_SCHEMA_FINGERPRINT = 'd0c0c7b0964e1634aea45ec16e7054e5e00edf8a35d44df89787024f8208a060';
