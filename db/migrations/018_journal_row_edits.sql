-- Journal: the account / strategy changed in the app on a row that came from the Google Sheet. The sheet's own
-- values stay in `data` (so the next read still compares like with like); these win over them on the page.
ALTER TABLE jr_orders ADD COLUMN IF NOT EXISTS overrides JSONB NOT NULL DEFAULT '{}'::jsonb;
