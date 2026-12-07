-- The trading journal: the trader's own trades (several accounts), entered in the app or read from a Google Form's
-- responses sheet. Small; read once per process.
--   jr_settings  one row: the accounts (with capital), strategies, setups, the trader's own dropdowns, sheet links
--   jr_orders    each Buy / Sell / stop-loss change. source APP: entered in the app; SHEET: a sheet row (source_id =
--                the sheet link's id, source_key = the row's Timestamp) — mirrored: changed or removed with the sheet
CREATE TABLE IF NOT EXISTS jr_settings (
  id          TEXT PRIMARY KEY DEFAULT 'main',
  data        JSONB NOT NULL,
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS jr_orders (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  source      TEXT NOT NULL CHECK (source IN ('APP', 'SHEET')),
  source_id   TEXT,
  source_key  TEXT,
  source_row  INTEGER,
  data        JSONB NOT NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (source, source_id, source_key)
);
