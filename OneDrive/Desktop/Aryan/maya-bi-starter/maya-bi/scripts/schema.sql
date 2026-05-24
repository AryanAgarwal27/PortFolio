-- Maya BI demo schema. Read-only data shaped like a small Israeli manufacturer's CRM+ERP.
-- All financial values in agorot (ILS minor unit) to keep arithmetic integer-clean.

DROP TABLE IF EXISTS daily_movements;
DROP TABLE IF EXISTS purchase_orders;
DROP TABLE IF EXISTS inventory;
DROP TABLE IF EXISTS deals;
DROP TABLE IF EXISTS suppliers;
DROP TABLE IF EXISTS accounts;
DROP TABLE IF EXISTS sales_reps;

CREATE TABLE sales_reps (
  rep_id TEXT PRIMARY KEY,
  name_en TEXT NOT NULL,
  name_he TEXT NOT NULL,
  team TEXT NOT NULL,
  quota_quarterly_ils INTEGER NOT NULL
);

CREATE TABLE accounts (
  account_id TEXT PRIMARY KEY,
  name_en TEXT NOT NULL,
  name_he TEXT NOT NULL,
  industry TEXT NOT NULL,
  region TEXT NOT NULL,
  size TEXT NOT NULL  -- small / mid / enterprise
);

CREATE TABLE deals (
  deal_id TEXT PRIMARY KEY,
  account_id TEXT NOT NULL REFERENCES accounts(account_id),
  rep_id TEXT NOT NULL REFERENCES sales_reps(rep_id),
  name_en TEXT NOT NULL,
  stage TEXT NOT NULL,  -- qualified / proposal / negotiation / closing / won / lost
  value_ils INTEGER NOT NULL,
  probability_pct INTEGER NOT NULL,
  created_at TEXT NOT NULL,
  last_activity_at TEXT NOT NULL,
  expected_close_at TEXT NOT NULL,
  notes TEXT
);

CREATE TABLE suppliers (
  supplier_id TEXT PRIMARY KEY,
  name_en TEXT NOT NULL,
  name_he TEXT NOT NULL,
  country TEXT NOT NULL,
  lead_time_days INTEGER NOT NULL,
  otif_pct INTEGER NOT NULL  -- on-time-in-full %
);

CREATE TABLE inventory (
  sku TEXT PRIMARY KEY,
  description_en TEXT NOT NULL,
  description_he TEXT NOT NULL,
  category TEXT NOT NULL,
  on_hand INTEGER NOT NULL,
  reorder_point INTEGER NOT NULL,
  safety_stock INTEGER NOT NULL,
  unit_cost_ils INTEGER NOT NULL,
  primary_supplier_id TEXT NOT NULL REFERENCES suppliers(supplier_id)
);

CREATE TABLE purchase_orders (
  po_id TEXT PRIMARY KEY,
  supplier_id TEXT NOT NULL REFERENCES suppliers(supplier_id),
  sku TEXT NOT NULL REFERENCES inventory(sku),
  quantity INTEGER NOT NULL,
  unit_cost_ils INTEGER NOT NULL,
  status TEXT NOT NULL,  -- pending_approval / approved / shipped / received / late / cancelled
  approver TEXT,
  ordered_at TEXT NOT NULL,
  expected_at TEXT NOT NULL,
  received_at TEXT
);

CREATE TABLE daily_movements (
  movement_id INTEGER PRIMARY KEY AUTOINCREMENT,
  sku TEXT NOT NULL REFERENCES inventory(sku),
  movement_date TEXT NOT NULL,
  units_out INTEGER NOT NULL DEFAULT 0,
  units_in INTEGER NOT NULL DEFAULT 0
);

CREATE INDEX idx_deals_rep ON deals(rep_id);
CREATE INDEX idx_deals_stage ON deals(stage);
CREATE INDEX idx_po_status ON purchase_orders(status);
CREATE INDEX idx_movements_sku_date ON daily_movements(sku, movement_date);
