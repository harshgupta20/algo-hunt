-- Equity alerts: a saved strategy (or a scan saved as one) on a stock list, checked at every daily close — the
-- stocks whose buy conditions just became true go to Telegram / email and, when asked, into paper trades that
-- follow the strategy's exits (computed from the signals with the backtest engine; nothing else is stored for them).
--   config  the stock source and its label, channels, paper on / off, enabled
--   state   the last session checked, when, how many stocks it found, why it couldn't run
CREATE TABLE IF NOT EXISTS eq_alerts (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  strategy_id  UUID REFERENCES eq_strategies(id) ON DELETE SET NULL,  -- NULL: the strategy was deleted (the alert stops)
  name         TEXT NOT NULL,
  config       JSONB NOT NULL,
  state        JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Each check that found stocks: the stocks with their values, what was sent where (run), and the strategy as it
-- was (definition — its paper trades keep following it after the strategy is edited). Small; read once per process.
CREATE TABLE IF NOT EXISTS eq_alert_runs (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  alert_id     UUID NOT NULL REFERENCES eq_alerts(id) ON DELETE CASCADE,
  check_date   DATE NOT NULL,
  run          JSONB NOT NULL,
  definition   JSONB NOT NULL,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS eq_alert_runs_alert_idx ON eq_alert_runs (alert_id, check_date DESC);
