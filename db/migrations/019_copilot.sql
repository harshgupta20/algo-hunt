-- The Co-pilot: a virtual-money F&O account that trades the alerts of the strategies it manages, sized by the trader's
-- risk rules. Its own account — separate from the strategies' paper trades (v2_paper_trades).
--   copilot_settings  one row: starting capital, managed strategies, product types, risk rules
--   copilot_trades    each trade (a paper trade + its risk), one open trade per connection and strike shift
--   copilot_events    what the co-pilot did and why (opened, closed, skipped) — the page's activity list
CREATE TABLE IF NOT EXISTS copilot_settings (
  id          TEXT PRIMARY KEY DEFAULT 'main',
  data        JSONB NOT NULL,
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS copilot_trades (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  status         TEXT NOT NULL CHECK (status IN ('OPEN', 'CLOSED')),
  strategy_id    TEXT NOT NULL,
  connection_id  TEXT NOT NULL,
  slot           TEXT NOT NULL,
  entry_at       TIMESTAMPTZ NOT NULL,
  exit_at        TIMESTAMPTZ,
  data           JSONB NOT NULL,
  updated_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS copilot_trades_one_open ON copilot_trades (connection_id, slot) WHERE status = 'OPEN';
CREATE INDEX IF NOT EXISTS copilot_trades_entry ON copilot_trades (entry_at DESC);

CREATE TABLE IF NOT EXISTS copilot_events (
  id    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  data  JSONB NOT NULL
);
CREATE INDEX IF NOT EXISTS copilot_events_at ON copilot_events (at DESC);
