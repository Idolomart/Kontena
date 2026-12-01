-- Transactional email log (one row per email so retries and duplicate webhooks never double-send)
CREATE TABLE email_log (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  order_id TEXT,
  kind TEXT NOT NULL,           -- order_paid | order_failed | escrow_locked
  dedupe TEXT NOT NULL,
  status TEXT NOT NULL,         -- sent | skipped | failed
  created_at INTEGER NOT NULL
);
CREATE UNIQUE INDEX email_log_once ON email_log(order_id, kind, dedupe);

-- Deposit % is decided per order from the supplier's track record and stored, so the contract and the UI agree
ALTER TABLE orders ADD COLUMN deposit_pct INTEGER;
