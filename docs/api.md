# REST API reference

All endpoints are served by the same Next.js app under `/api`. The app shell uses them through
[src/client/lib/api.ts](../src/client/lib/api.ts), V2 through [src/client/v2/api.ts](../src/client/v2/api.ts); you
can call them with `curl` too.

> Related: [architecture.md](architecture.md) · [v2-architecture.md](v2-architecture.md) · V2 types in
> [src/shared/v2/types.ts](../src/shared/v2/types.ts)

---

## 1. API architecture

| Piece | File | Notes |
| --- | --- | --- |
| Catch-all route | [src/app/api/[...path]/route.ts](../src/app/api/[...path]/route.ts) | `GET/POST/PUT/DELETE`; `maxDuration = 300` s; `dynamic = 'force-dynamic'` |
| Router + dispatch | [src/server/api/http.ts](../src/server/api/http.ts) | Pattern router (`:param` segments); first registered match wins; JSON body parsing |
| Route table | [src/server/api/routes.ts](../src/server/api/routes.ts) | Single source of truth for paths below |
| Controllers | [src/server/api/controllers/](../src/server/api/controllers) | One factory per area, returning handler functions |
| Validation | [src/server/api/schemas.ts](../src/server/api/schemas.ts) | zod schemas; `parse()` throws a 400 |

Three routes live outside the router: `POST /api/auth/login`, `POST /api/auth/logout`, `GET|POST /api/cron/tick`.

**Handler return values:** plain data → `200` JSON; `created(data)` → `201`; `undefined` → `204` (no body); a
`Response` (redirects) is passed through.

---

## 2. Authentication

| Endpoint group | Auth |
| --- | --- |
| Everything under `/api` | Session cookie `ash_session`, checked by [src/proxy.ts](../src/proxy.ts). Missing/invalid → `401 {"error":"Not authenticated"}` |
| `/api/health`, `/api/auth/login` | Public |
| `/api/cron/*` | `Authorization: Bearer <CRON_SECRET>` or `?secret=<CRON_SECRET>` (checked in the route). Allowed without a secret only outside production |

If `APP_PASSWORD` is not set: open in development; every request gets `503` in production.

Get a cookie for `curl`:

```bash
curl -s -c cookies.txt -H 'Content-Type: application/json' \
  -d '{"password":"<APP_PASSWORD>"}' http://localhost:3000/api/auth/login
# → {"ok":true}   (then pass -b cookies.txt on every call)
```

---

## 3. Errors and status codes

Every error body has the same shape:

```json
{ "error": "human-readable message" }
```

| Status | When |
| --- | --- |
| `400` | Invalid JSON body; zod validation (`"productIds: Array must contain at most 500 element(s)"`); V2 validation failures (`{ error, issues: [{ path, message, severity }] }`, e.g. a product lacking a leg the strategy needs) |
| `401` | No valid session cookie (proxy) or wrong password on login; cron call without the right secret |
| `404` | Unknown route, or a resource id that doesn't exist (`"Strategy not found"`, `"Product NSE:XYZ not found — sync products"`) |
| `405` | Route exists but not for this method |
| `409` | Kite is not connected (`KiteNotConnectedError`) — product sync, previews, compare, anything needing live Kite data |
| other 4xx | An Equity / Journal request that can't be done (`EquityError` / `JournalError` carry their status — e.g. `404` unknown stock, `409` a Journal sheet row changed in the app); matched by the error's name, since the services may come from the background loop's copy of the server code |
| `503` | Database tables missing (Postgres `42P01`): `"Database tables are missing — run npm run db:migrate…"`; or `APP_PASSWORD` not configured |
| `500` | Anything unexpected (logged as `unhandled request error`) |

---

## 4. Endpoints

Conventions: `:id` = UUID path parameter.

### 4.1 System

| Method | Path | Description | Response |
| --- | --- | --- | --- |
| GET | `/api/health` | Liveness + Kite state (public) | `{"status":"ok","store":"postgres","kite":"connected"}` |
| POST | `/api/auth/login` | Body `{"password": string}`; sets `ash_session` | `{"ok":true}` · 401 · 503 |
| POST | `/api/auth/logout` | Clears the cookie | `{"ok":true}` |
| GET / POST | `/api/cron/tick` | One V2 scanner cycle (steps aside while the live worker streams). `?force=1` runs outside market hours and ignores the 45 s spacing | `{ v2: { status, skipped?, units, alerts, errors } }` |

```bash
curl -s -H "Authorization: Bearer $CRON_SECRET" https://<domain>/api/cron/tick
```

### 4.2 V2 — Strategy + Product = Alert

Product-agnostic strategies and product connections ([v2-architecture.md](v2-architecture.md)). Served by
[v2Controller.ts](../src/server/api/controllers/v2Controller.ts); types in [src/shared/v2/types.ts](../src/shared/v2/types.ts).
Validation failures return `400` with `{ error, issues: [{ path, message, severity }] }`.

| Method | Path | Params / body | Response |
| --- | --- | --- | --- |
| GET | `/api/v2/status` | — | Markets (NSE, MCX), Kite, instruments / products, strategies, connections, last scan, channels |
| GET | `/api/v2/live` | — | `{ health: { online, covering, uncovered[], crashed, silentMs }, status: LiveStatus \| null, offlineNotifiedAt }` — the live worker's heartbeat row |
| GET | `/api/v2/products` | `search`, `kind` (`INDEX`\|`STOCK`\|`COMMODITY`), `market`, `ids` (comma-separated), `needs` (leg kinds a strategy uses, e.g. `FUT,CE,PE` — only products offering all of them), `limit` (max 5000) | `V2Product[]` (legs available, expiries, strike gap, lot) |
| GET | `/api/v2/products/counts` | `search`, `market`, `needs` | `{ INDEX, STOCK, COMMODITY, total }` — products per type matching the filters (filter-button counts) |
| GET | `/api/v2/products/:id` | — | `V2Product` |
| POST | `/api/v2/products/sync` | — | `{ instruments, products, syncedAt }` (NSE, BSE, NFO, BFO, MCX; needs Kite) |
| GET / POST | `/api/v2/strategies` | POST `{ definition }` (1–4 legs) | list with connection counts · `201` strategy |
| POST | `/api/v2/strategies/validate` | `{ definition }` | `{ issues, valid, summary }` |
| GET / PUT / DELETE | `/api/v2/strategies/:id` | PUT `{ definition }` → new version | strategy · `204` |
| POST | `/api/v2/strategies/:id/duplicate` · GET `/versions` | — | copy · versions |
| POST | `/api/v2/strategies/:id/connections/enable` · `/disable` | — | Switch every connection of the strategy on / off at once: `{ changed, unchanged, failed: [{ connectionId, productId, message }] }` — switching on checks each like a single switch-on; failures stay off |
| GET / POST | `/api/v2/connections` | GET `?strategyId=` · POST `{ strategyId, productIds[] (1–500), config }` | rows with product + strategy name · `201` one connection per product (switched off); `400` if any product is already connected or can’t run the strategy |
| POST | `/api/v2/connections/validate` · `/preview` | `{ strategyId \| definition, productId, config }` | issues · contracts per leg now (units, ATM reference, quotes) |
| POST | `/api/v2/connections/explain` | `{ definition, productId, config? }` | Explain an unsaved strategy on a product now |
| PUT / DELETE | `/api/v2/connections/:id` | PUT `{ config }` | connection · `204` |
| POST | `/api/v2/connections/:id/enable` · `/disable` · `/explain` | — | connection · explain result |
| GET | `/api/v2/connections/:id/units` | — | `UnitState[]` |
| POST | `/api/v2/compare` | `{ strategyId \| definition, products[] (≤ 20), from, to, expiry?, strikeShift?, trigger?, cooldownMinutes? }` | Per product: alerts (with trace), candles, decided (coverage), contracts, notes — sorted by alerts |
| POST | `/api/v2/backtest` | `{ strategyId, products[] (1–20), from, to (IST dates), plan: PaperPlan (cash per trade, rules, exits, costs), capital (≥ 1000 \| null = no limit), expiry?, strikeShift?, trigger?, cooldownMinutes? }` | `BacktestResult { capital, finalCapital, returnOnCapitalPct, lowestCapital, summary: PaperSummary, products: [{ productId, symbol, alerts, trades, skipped, stats, spark, contracts, notes, errors }], trades: PaperTrade[], skipped: [{ productId, at, reason }], requests, notes }` — nothing saved; the period is limited per trigger timeframe as in Compare |
| POST / GET / DELETE | `/api/v2/backtest/jobs`, `/api/v2/backtest/jobs/latest`, `/api/v2/backtest/jobs/:id` | `BacktestRequest` (POST) | `BacktestJob` — the same backtest in the background (DELETE cancels). Data per product (`BacktestProduct.data`): `SPLIT` = index / stock from Kite, every contract from Upstox (NSE / BSE, strategy reads contracts, Upstox logged in), `KITE` = Kite only (MCX, spot-only strategies, no Upstox). `result.source` `KITE` \| `SPLIT` \| `MIXED`; `result.checks` = Kite vs Upstox on the same candles |
| GET | `/api/v2/upstox/status` | — | `OptionsSourceStatus` (configured, connected, who, until when) |
| POST | `/api/v2/upstox/logout` | — | `{ ok: true }` |
| GET | `/api/v2/alerts/feed` | `after` (ISO time, optional), `limit` (≤ 100) | Alerts recorded after `after`, newest first, as `{ id, strategyName, productId, unit, createdAt }` — what the app's alarm polls every 5 s (empty when nothing is new) |
| GET | `/api/v2/alerts/:id` | — | One alert in full, with its condition trace (lists leave the trace out) |
| GET | `/api/v2/alerts` · POST `/alerts/:id/acknowledge` · GET `/signals` | Filters (all optional; lists comma-separated): `strategyId`, `connectionId`, `kinds` (`INDEX,STOCK,COMMODITY`), `markets` (`NSE,MCX`), `search` (symbol contains), `timeframes` (trigger), `from` / `to` (IST dates, inclusive), `groups` (ids of the top-level groups that fired), `limit` (≤ 1000). Alerts also: `active=1`, `statuses` (`SENT,PARTIAL,FAILED,ACKNOWLEDGED`), `sources` (`LIVE_VERIFIED,HISTORICAL,LIVE,LIVE_UNVERIFIED`); signals: `outcomes` | alerts / signals, newest first — without the condition trace (alerts also without the duplicate `evaluation.unit`) |
| POST | `/api/v2/scan` · GET `/scan-runs` | `{ force? }` · `limit` | `{ run, skipped? }` · runs |
| GET / PUT | `/api/v2/settings` · `/calendar` | settings `{ telegramChats: [{ id, name? }] (≤ 20), emailRecipients, emailFrom, requestBudget }` · `{ entries: [{ market, date, kind, … }] }` | saved values |
| GET / PUT | `/api/v2/paper/plans/:strategyId` | PUT a `PaperPlan` `{ enabled, cashPerTrade (≥ 100), rules: [{ group, leg, side }], targetPct, stopPct, squareOff, squareOffNse, squareOffMcx, exitOnOpposite, charges, slippagePct }` | The strategy's paper plan — the defaults its connections use (GET: the preferred defaults, **switched on**, when none is saved; rules matched to its current groups) |
| GET | `/api/v2/paper/settings` | — | `{ plans: { [strategyId]: PaperPlan }, overrides: { [connectionId]: PaperOverride } }` — every strategy's plan and every connection's own values |
| PUT / DELETE | `/api/v2/paper/connections/:id` | PUT `{ override: { enabled?, cashPerTrade?, targetPct?, stopPct?, squareOff?, squareOffNse?, squareOffMcx?, exitOnOpposite?, charges?, slippagePct? } }` (`null` target / stop = none; `{}` or DELETE = follow the strategy) | `{ override }` — a connection's own values over its strategy's plan |
| GET | `/api/v2/paper/summary` | The alert filters (`strategyId`, `connectionId`, `kinds`, `markets`, `search`, `timeframes`, `from` / `to` = trades entered in those IST days, `groups`) plus `sides` (`BUY,SELL`) | `PaperSummary { from, overall, strategies[], connections[], equity[], daily[], reasons[], hours[] }` — stats: trades, open, wins, losses, winRate, gross / charges / net P&L, unrealizedPnl, avg / best / worst, avgWin / avgLoss, profitFactor, todayPnl, capitalPeak (money needed), returnPct, maxDrawdown, overBudget; connections (switched on or with trades) carry their effective paper settings (`paper`, `custom`) and a `spark` of cumulative P&L |
| GET | `/api/v2/paper/trades` | `status` (`OPEN`\|`CLOSED`), the same filters as the summary, `limit` (≤ 5000) | `PaperTrade[]` newest first (open trades carry `openPnl`) |
| POST | `/api/v2/paper/trades/:id/close` | — | Close an open paper trade at the latest price (`404` if already closed) |
| DELETE | `/api/v2/paper/strategies/:id/trades` | — | `{ deleted }` — every paper trade of the strategy (the plan stays) |
| GET | `/api/v2/channels` · POST `/channels/test` | `{ channel }` | status · `{ ok }` |
| GET | `/api/v2/channels/telegram/bot` | — | The bot people should open and press Start on: `{ username, name, verified }` (Telegram `getMe` on the token; else the default @algohuntbot, `verified: false`) |
| GET | `/api/v2/channels/telegram/chats` | — | Chats that recently messaged the bot (Telegram `getUpdates`): `[{ id, name, type, username? }]` — for picking chat ids. `POST /channels/test` returns `{ ok, results: [{ target, ok, error? }] }` (one per Telegram chat) |

`/api/cron/tick` runs the V2 scan and returns `v2: { status, skipped?, units, alerts, errors }`.

### 4.3 Kite Connect

| Method | Path | Description | Response |
| --- | --- | --- | --- |
| GET | `/api/kite/status` | Session state for the UI | `KiteAuthStatus { enabled, state: disabled\|needs-login\|connecting\|connected\|error, needsLogin, lastError?, userId?, userName?, loginTime?, expiresAt? }` |
| GET | `/api/kite/login` | Redirect to the Kite login page | `302` |
| GET | `/api/kite/login-url` | Login URL as JSON | `{ url }` |
| GET | `/api/kite/callback` | Alternative OAuth redirect target (`?request_token=&status=`) | `302` to `/settings?kite=connected` or `?kite=error&message=…` |
| POST | `/api/kite/session` | `{ token }` — a raw `request_token` **or** the full redirected URL | `{ ok: true }` · 400 |
| POST | `/api/kite/logout` | Revoke at Zerodha + delete the stored session | `{ ok: true }` |



### 4.4 Preferences

| Method | Path | Body | Response |
| --- | --- | --- | --- |
| GET | `/api/preferences` | — | `{ theme: 'light'\|'dark', soundEnabled, browserNotifications }` |
| PUT | `/api/preferences` | Full object (all three fields) | Saved object |

### 4.5 Market — eagle view (read-only)

Everything is cached in memory on the server (seconds while NSE is open, minutes when closed); nothing touches the
database. Shapes: `src/shared/market/types.ts`. Details: [market.md](market.md).

| Method | Path | Query | Response |
| --- | --- | --- | --- |
| GET | `/api/market/overview` | — | `MarketOverview`: session, headline indices (+ intraday line), every NSE index, 52-week highs / lows count, FII / DII (latest + history), participant OI (5 days), pivots, index futures premium, source health |
| GET | `/api/market/map` | `universe` = `nifty50` \| `nifty100` \| `nifty500` (default) \| `midcap150` \| `smallcap250` \| `fno` | `MarketMap`: `source` (`kite` \| `nse`), `note`, `stocks[]` (price, %, OHLC, value, volume, sector, index membership, F&O, circuit, your alerts today) |
| GET | `/api/market/movers` | — | `MoversData`: 52-week highs / lows, volume shockers, most active, OI build-up, bulk / block deals, pre-open (09:00–09:15 only) |
| GET | `/api/market/options` | — | `OptionsData`: Nifty / Bank Nifty chains (PCR, max pain, walls, straddle, OI by strike) — `available: false` + `reason` without a Kite session |
| GET | `/api/market/global` | — | `GlobalData`: world indices, commodities, currencies, rates, crypto |
| GET | `/api/market/news` | — | `NewsData`: up to 240 headlines, newest first, tagged with symbols and sectors |
| GET | `/api/market/calendar` | — | `CalendarData`: events (next 21 days), corporate actions, latest announcements |
| GET | `/api/market/company/:symbol` | — | `CompanyData`: quote, 52-week range, intraday line, news (7 days), NSE filings (30 days), events — `400` for a malformed symbol |

### 4.6 Equity — NSE cash-stock strategies

Independent of V2. Shapes: `src/shared/equity/types.ts`. Details: [equity.md](equity.md). Service errors return
`{ error, issues? }` (`issues` = validation messages with paths). Backtests, screens and returns run as background jobs:
`POST` returns the job (`status: RUNNING`); poll `GET …/:id` until `DONE` (then `result`), `FAILED` or `CANCELLED`.

| Method | Path | Body / query | Response |
| --- | --- | --- | --- |
| GET | `/api/equity/stocks` | `search`, `preset` (`NIFTY50` \| `NIFTYNEXT50` \| `NIFTY100` \| `MIDCAP150` \| `SMALLCAP250` \| `NIFTY500` \| `FNO` \| `LIQ100` \| `LIQ50` \| `LIQ25` \| `LIQ10` \| `ALL`), `symbols` (comma list), `limit` (≤ 10000, default 200), `exchange` (`NSE` default \| `BSE` \| `BOTH`) | `{ total, stocks: EqStock[] }` (with `exchange`, `twin`, `mcapCr`, `turnoverCr`) |
| GET | `/api/equity/presets` | `exchange` | `EqPresetInfo[]` (count per list on that exchange; `note` when NSE's lists can't be read) |
| GET | `/api/equity/templates` | — | `EqTemplate[]` |
| GET / POST | `/api/equity/strategies` | POST: `EqStrategyDefinition` | `EqStrategy[]` / `201 EqStrategy` (`400` with `issues` when invalid) |
| POST | `/api/equity/strategies/validate` | `EqStrategyDefinition` | `ValidationIssue[]` |
| GET / PUT / DELETE | `/api/equity/strategies/:id` | PUT: `EqStrategyDefinition` | `EqStrategy` (version + 1 on PUT) / `204` |
| POST | `/api/equity/strategies/:id/duplicate` | — | `201 EqStrategy` |
| GET / POST | `/api/equity/watchlists` | POST: `{ name, symbols[] }` | `EqWatchlist[]` / `201` (`400` for non-NSE symbols) |
| PUT / DELETE | `/api/equity/watchlists/:id` | PUT: `{ name, symbols[] }` | `EqWatchlist` / `204` |
| POST | `/api/equity/backtests` | `EqBacktestRequest` (`strategyId` or `definition`, `symbols`, `from`, `to`, `capital` \| null, `maxPositions` \| null, optional `stocksLabel` and `source` for the history) | `EqBacktestJob` — `409` without a Kite login; when it finishes it's saved to the history |
| GET | `/api/equity/backtests/latest` | — | the latest job (finished within the hour) or `null` |
| GET / DELETE | `/api/equity/backtests/:id` | — | `EqBacktestJob` (DELETE cancels) — `404` once it's gone from memory |
| POST | `/api/equity/exit-comparisons` | `EqExitRequest` = a backtest request + optional `exits: EqExitOption[]` (`{ id, kind, on, params }` — kinds and number ranges in `EQ_EXIT_KINDS`; only the ones `on` run; absent = `defaultExitOptions()`; `400` with the reason for numbers outside the range or more than 60 on) | `EqExitJob` — the strategy once per exit that is on (and its own) with and without its target; result `EqExitResult` (`rows: EqExitRow[]`). Memory only, not in the history |
| GET | `/api/equity/exit-comparisons/latest` | — | the latest comparison (finished within the hour) or `null` |
| GET / DELETE | `/api/equity/exit-comparisons/:id` | — | `EqExitJob` (DELETE cancels) |
| POST | `/api/equity/rise-studies` | `EqBacktestRequest` (capital / max stocks ignored — every trigger counts) | `EqRiseJob` — how far it rises after the trigger: every close where the entry rules turned true on the stocks in the period (overlapping ones too), the buy at the next open, the highest high / lowest low / last close within 1W · 2W · 1M · 3M · 6M (5 · 10 · 21 · 63 · 126 trading days) and the trade until the strategy's own exit (the backtest's simulator); result `EqRiseResult` (`triggers: EqRiseTrigger[]`; `riseSummary()` sums them up). Memory only |
| GET | `/api/equity/rise-studies/latest` · `/api/equity/rise-studies/:id` | — | `EqRiseJob` (latest: or `null`) |
| DELETE | `/api/equity/rise-studies/:id` | — | `EqRiseJob` cancelled |
| GET | `/api/equity/candles?symbol=&from=&to=` | — | `EqCandleRow[]` — one stock's daily candles for a chart (memory / this computer's store / Kite) |
| GET | `/api/equity/backtest-history` | — | `EqBacktestRun[]` — every finished backtest, newest first (the lines: when, strategy name / version, stocks, period, money, figures) |
| GET / DELETE | `/api/equity/backtest-history/:id` | — | `EqBacktestRecord { run, request, result }` (`result` null when it was too large to keep) / `204` — `404` when it isn't in the history |
| POST | `/api/equity/screens` | `EqScreenRequest` (`strategyId` or `definition`, `symbols`) | `EqScreenJob` |
| GET | `/api/equity/screens/latest` | — | latest screen job or `null` |
| GET / DELETE | `/api/equity/screens/:id` | — | `EqScreenJob` (DELETE cancels) |
| POST | `/api/equity/returns` | `EqReturnsRequest` (`symbols`, optional `stocksLabel`) | `EqReturnsJob` — each row's close and % move over 1D · 1W · 1M · 3M · 6M · 1Y · 2Y · 3Y (`moves[period] = { pct, from, base }`, `pct` null when listed later); `409` without a Kite login |
| GET | `/api/equity/returns/latest` | — | latest returns job or `null` |
| GET / DELETE | `/api/equity/returns/:id` | — | `EqReturnsJob` (DELETE cancels) |
| GET | `/api/equity/candles/status` | — | `EqCandleStatus` — stocks / indices / BSE stocks whose candles are on this computer for the last close, and the background update |
| GET / POST | `/api/equity/alerts` | POST: `EqAlertInput` (`name`, `strategyId`, `source`, `stocksLabel`, `channels`, `paper`, `enabled`) | `EqAlert[]` (with `strategyName`, `state`) / `201 EqAlert` (`400` when the strategy / stocks are missing, or paper trades with % sizing) |
| PUT / DELETE | `/api/equity/alerts/:id` | PUT: `EqAlertInput` | `EqAlert` / `204` (also deletes its signals and paper trades) |
| GET | `/api/equity/alerts/runs` | — | `EqAlertRun[]` — checks that found stocks, newest first (hits with values, deliveries) |
| GET | `/api/equity/alerts/channels` | — | `EqNotifyStatus` (Telegram / email set up in Futures & Options → Settings) |
| POST | `/api/equity/alerts/test` | — | `EqDelivery[]` — a test message to every set-up channel |
| GET | `/api/equity/paper` | — | `EqPaperBook` — every alert's paper trades (pending / open / closed) and totals |

### 4.7 Journal — your own trades

Independent of Equity and F&O (it borrows the Equity stock list and the Kite session for prices). Shapes:
`src/shared/journal/types.ts`. Details: [journal.md](journal.md). Errors: `{ error }`. The figures (trades, P&L, R,
breakdowns) are worked out on the page from the rows (`src/shared/journal/analyze.ts`).

| Method | Path | Body / query | Response |
| --- | --- | --- | --- |
| GET | `/api/journal` | — | `JrState` — `{ settings, orders, sources }` (`sources`: each sheet link's last read — rows, changes, skipped rows, columns found; memory only) |
| PUT | `/api/journal/settings` | `JrSettings` | `JrState`. `stockNames` (`[{ text, symbol }]`, one per way of writing it — the last given wins) is the trader's own stock names. An account's `charges` (`{ delivery, intraday: { pct, max, min }, dp, cdsl, buybackDp }`, ₹ before GST; null / absent = its broker's published rates) is what its broker charges; when they change, the saved sheet links are read again before the answer. A renamed account / strategy / setup / dropdown keeps its old name in `aliases`; a removed sheet link deletes its `SHEET` rows; `400` for a link that isn't `https://docs.google.com/spreadsheets/…` |
| POST | `/api/journal/orders` | `JrOrderInput` | `201` + `JrOrder` (`source: APP`). The stock must be an NSE / BSE stock (symbol or company name; stored as the symbol) — else `400`. With `listed: false` (an unlisted share) the name is kept as written (upper-cased), never looked up. `counted: false` leaves the row out of every figure. `via: 'IPO'` (a Buy allotted in an IPO) / `'BUYBACK'` (a Sell tendered in a buyback) — not exchange orders, for the charges |
| PUT | `/api/journal/orders/:id` | `JrOrderInput` | `JrOrder`. An `APP` row is changed. A `SHEET` row keeps the sheet's values, and the fields that differ from them are laid over it (`edited`, with the sheet's row in `sheet`). Later reads keep these, and a field the sheet comes to agree with is dropped. Sending the sheet's own values removes the changes. `404` unknown id |
| POST | `/api/journal/orders/edit` | `{ ids: string[], account?: string, strategy?: string \| null, listed?: boolean, counted?: boolean }` (at least one) | `JrOrder[]`. Changes the account / strategy / listed / counted of these rows (a trade's rows together). An `APP` row is changed directly. A `SHEET` row gets the change laid over the sheet's value (`edited`, with the sheet's in `sheet`), and later sheet reads keep it. Setting it back to the sheet's value removes the change. `404` when an id is gone |
| DELETE | `/api/journal/orders/:id` | — | `204`. `409` for a sheet row (delete it in the sheet) |
| POST | `/api/journal/sources/preview` | `{ url }` | `JrSheetPreview` — reads the sheet without saving (columns found, last 20 orders, skipped rows). `400` not a Google Sheet link; `403` Google asked to sign in (not published / shared); `404` no such sheet |
| POST | `/api/journal/sources/:id/sync` | — | `JrSourceStatus` — reads a saved link now and mirrors it (rows added / changed / removed). A sheet without the needed columns changes nothing (`error` set). `guesses`: the stock names it had to guess (`symbol` = the guess, `others` = the next likely) or couldn't find (`symbol: null`), with their sheet rows — `JrSheetPreview` has them too |
| GET | `/api/journal/quotes` | `symbols` (comma list, ≤ 1000) | `JrQuote[]` — Kite's last price + previous close while logged in (kept 30 s), else the last stored daily close (`from: CLOSE`, `at` = its date), else `from: NONE` |
| GET | `/api/journal/benchmarks` | `symbols` (comma list, ≤ 1000), `from` (YYYY-MM-DD, the first buy) | `JrBenchmarks` — each stock's size and sector index (`stocks`), the daily closes of those and Nifty 50 / 500 from a week before `from` to today (`indices`, kept 30 min; from the Equity candles, stored else Kite), and the indices that couldn't be read (`missing`, retried after 5 min) |
