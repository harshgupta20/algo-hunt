# Equity — stock strategies (`/equity`)

Strategies for **NSE cash stocks** (and **BSE** stocks in the screener), separate from F&O (`/v2`): their own builder,
engine, backtester, screener / scanner, watchlists, database tables and API. **Equity** in the sidebar. Every control and number on the page has a tooltip, and
every stock in the trades, by-stock, signals-not-taken and screener lists has a **TradingView chart link** (NSE, on the
strategy's daily / weekly candles; TradingView has no date link, so the tooltip says which dates to scroll to).

> Related: [status.md](status.md) · [database.md](database.md) · [api.md](api.md) · [v2-architecture.md](v2-architecture.md)

## 1. Tabs

| Tab | What it does |
| --- | --- |
| **Strategies** | Saved strategies (edit, backtest, screen, duplicate, delete) and the template gallery — the trader's three strategies first, then classic setups (52-week breakout, golden cross, Supertrend, uptrend pullback, volume breakout). Opens the builder |
| **Backtest** | A strategy (saved, or the builder's unsaved one) on a stock list / indices / watchlist / picked stocks and indices, over any period (quick: **1D · 1W · 1M · 3M · 6M · 1Y · 2Y · 3Y · 5Y · 10Y**, ending on the latest finished trading day — the platform-wide lookbacks, `client/components/periods.ts`), with a starting capital (or none) and an optional maximum of stocks held. Runs in the background (progress, time left, cancel; survives tab switches). Results: final capital, return, CAGR, max drawdown, **money in trades** (the most at once with the stocks held then, and the average). With **no starting capital** every signal is taken and return, CAGR, drawdown, the monthly returns and the NIFTY 50 comparison are measured on the **most money in trades at once** — ₹1 lakh a buy with 8 stocks held together at the busiest = ₹8 lakh, the money you'd have needed — as if the account started with it (since 2026-12-06; older history lines show P&L only); then win rate, profit factor, trades, NIFTY 50 bought-and-held comparison, account value + drawdown chart, monthly returns, each trade with **every order and why** (indicator values at the signal), by stock with data notes, signals not taken, CSVs. **Backtest history**: every finished backtest is kept — when it ran, which strategy (and version), stocks, period, money and its figures; filter by strategy, open one exactly as it was, run it again, delete it. **Compare exits** (2026-12-06): the same strategy, stocks, period and money once per way of closing a trade. **Exits to compare**, just above the Backtest button: 20 exits, each one click **ON / OFF** — ON opens its numbers to change, **+** adds the same exit again with other numbers: no trailing, trailing stop %, close below SMA / EMA, fast SMA / EMA crosses below slow, weekly close below a weekly SMA, RSI below a level (daily, weekly, monthly), RSI below its own average, MACD below signal / below 0, ROC below a level, +DI below −DI, ADX below a level, Supertrend (daily / weekly) turns down, close below the N-day low, close below the lower Bollinger band, sell after N days. On to start: no trailing, trailing 20 %, 50 DMA, 21 EMA, RSI(14) below 60, Supertrend (10, 3), 20-day low; All on / All off / Defaults; at most 60 on; kept in the browser (`EqExitOption`, `EQ_EXIT_KINDS`, `defaultExitOptions()`, `exitPlan` — a copy that closes trades like an earlier row is shown once; weekly options are hidden on a weekly strategy). Your own exit is always the first row; each exit runs with and without the target (the stop-loss stays). ~48 backtests in ~16 s on NIFTY 500 (each stock's entry is worked out once; `engine/exits.ts`, `shared/equity/exits.ts`). One sortable table: return (on the most money in trades), CAGR, drawdown, ₹ P&L and money needed, win rate, PF, average trade, holding, each year and the worst year, how trades closed; "Backtest" a row (full backtest, into the history) or "Use" it (the exit goes into the builder — Update strategy to keep it; alerts' paper trades follow the saved strategy). Every row equals that variant's own backtest (`tests/equity/exits.test.ts`). **How far it rises** (2026-12-07, button next to Compare exits): every time the strategy's entry rules turned true on a stock in the period — every trigger, even while the stock was still held or the money would have run out (“Fresh buys only” = what a backtest buys) — bought at the next open, then the highest rise, lowest fall, day of the peak and last close within 1W · 2W · 1M · 3M · 6M (5 · 10 · 21 · 63 · 126 trading days, whatever the exits say) and until your own exit (the backtest's simulator, trigger by trigger — overlapping triggers in rounds). Summary per window: median / average rise, share that reached +5 · 10 · 15 · 20 · 30 · 50 %, median fall, peak day, ended up; how often your target and stop-loss were touched; it sums up whatever the trigger list is filtered to. Every trigger in a sortable table (CSV); click one for its **chart** — candles with the trigger, the buy, the trade shaded until your exit, its peak and sale, the best point in the longest window, the 1W … 6M lines and buy / target / stop levels (`engine/rise.ts`, `shared/equity/rise.ts`, `RiseStudy.tsx`, `RiseChart.tsx`; `tests/equity/rise.test.ts`: triggers = every turn to true, window figures, trades = the backtest's). Memory only, ~3 s on NIFTY 500 once the candles are in |
| **Screener** | **Scan with: My rules** (default) — a Chartink-style scanner: build legs right there (the Simple / Advanced conditions editor, each leg on Daily / Weekly / Monthly candles; example: *RSI (14) crosses above 60 on daily, weekly and monthly*), name it, scan, download the list; nothing is saved unless you click **Save as a strategy** (a new strategy, exits start at a 20 % target). The rules and name stay in this browser between visits. **A strategy** — a saved strategy's (or the builder's unsaved) buy conditions. The stock list can be narrowed by **exchange** (NSE · BSE · NSE + BSE) and a **minimum market cap** (₹ crore, any number; quick picks 100 · 500 · 1,000 · 5,000 · 20,000), with how many were left out. Each stock at its last completed check: entry true / **fresh signal** (true now, not at the check before) / exit true (column hidden when nothing has exits), market cap, a BSE tag for BSE listings, every condition's two values; CSV with exchange and market cap |
| **Alerts** | A saved strategy or scan (the Screener's **Alert me** saves the scan and opens this with its stock list) on a stock list (exchange / market-cap filters re-applied at every check), **Alert** or **Alert + paper trade**, Telegram / email (the chats and recipients of Futures & Options → Settings; **Send a test**). Checked within a minute of each close (15:40 IST) while the app runs and Kite is logged in; the stocks whose buy conditions are true at that close and weren't at the one before are sent once, with each condition's values (one message per alert per close; long lists cut at Telegram's limit). Closes missed while the app was off are caught up (the last 10) and marked *found later*. **Signals**: every check that found stocks, with delivery ✓ / ✗. **Paper trades**: each signal bought at the next open and run with the strategy's exits by the backtest engine (`engine/paper.ts`: the backtest with entries only at the signalled closes; same candles and order rules); pending / open (valued at the last close, current stop) / closed with exit reason; totals; CSV; a message when paper trades buy or sell. Paper trades need ₹ or shares per buy (not % of an account) |
| **Returns** | How much each stock / index moved over **1D · 1W · 1M · 3M · 6M · 1Y · 2Y · 3Y** to its last finished close, on any stock list, indices, watchlist or picked stocks. Every lookback is a sortable, filterable column (e.g. 3M > 20 % and 1W < 0 %); above the table, per lookback, how many rose / fell and the median move (following the filters); each number's tooltip shows the two closes; CSV. Rules: 1D = vs the previous trading day's close; 1W = vs the close on or before the date 7 days earlier (a holiday falls back); months / years = calendar months, the day clamped to the month's end (3M on 31 May → 28 / 29 Feb). No close that far back (listed later) → no number, never a guess. Price moves, not total returns. Runs in the background like the screener, over the same ~1,900-day Kite window — one request per stock, and either run leaves the candles in memory for the other that day |
| **Watchlists** | Your own stock lists; start from an index list (NIFTY 50 / Next 50 / 100 / Midcap 150 / Smallcap 250 / 500, F&O) or pick stocks |

## 2. The strategy

| Part | Options |
| --- | --- |
| Checked on | **Daily close** or **Weekly close** (when the week completes, on its last trading day) — chosen **once**: every buy condition, exit condition and the pyramiding MA use those candles |
| Buy when | Conditions in nested ALL / ANY groups. A value is a price field (open / high / low / close / volume), an indicator (SMA, EMA, WMA, RSI, MACD, Bollinger, ATR, Supertrend, ADX, DMI, highest / lowest of the previous N, ROC) or a number. Each value can be read N days / weeks ago, × a multiplier; RSI / ATR / ADX / ROC can take a **moving average of themselves** (RSI(14) with SMA(9) = TradingView's "RSI-based MA"). Operators: crosses above / below, >, ≥, <, ≤. **Buy on**: conditions true, or only when they turn true |
| Leg timeframe | Each condition reads **Daily**, **Weekly** or **Monthly** candles (default: the strategy's). A longer leg on a daily check reads the week / month **so far** (the forming candle, like Chartink); a crossing compares it with the previous week / month; *N weeks ago* = completed weeks. A shorter leg on a weekly check reads the week's last day. Shown as "Weekly RSI(14) crosses above 60 (previous week …)" |
| Simple view (legs) | **Buy when** and the **exit conditions** open as one line per leg: `Leg 1 [indicator (settings)] [comparison] [Number / Indicator] [value]` — e.g. `RSI (14) · Crosses above · Indicator · RSI-based MA (RSI 14, MA 9)`. The AND / OR in each gap is clickable (AND joins first: *Leg 1 AND Leg 2 OR Leg 3* = *(Leg 1 AND Leg 2) OR Leg 3*); **All legs / Any leg** sets every gap. Each leg's checks show under it. **Advanced** is the full editor — conditions using a value some candles back, a multiplier, an indicator on another field (e.g. SMA of high), a moving average of ATR / ADX / ROC, or nested groups open there and say why (the Volume breakout template does) |
| Sell when (first of) | Target % · stop-loss % · trailing stop % (below the highest high since the first buy) · exit conditions (a group) · time exit (N checks) · the pyramiding stop. Target and stop-loss measured from the average price (moves with adds) or the first buy |
| Pyramiding | When the MA (SMA / EMA / WMA, period N, on the strategy's timeframe) **rises to the last buy price** and the close is at or above it → buy one more lot; **the stop for ALL lots becomes that MA value**. Repeats until a stop or any other exit sells everything. Optional max adds |
| Money per buy | ₹ per buy (whole shares) · shares per buy · % of the account's value. The same for the first buy and every add |
| Orders | **Not a choice** — the same for every strategy (`EQ_ORDER_RULES`): fill at the **next trading day's open** (what an end-of-day alert lets you do), stops on **any day's low** (a stop-loss order), and — **for now — no charges and no slippage**, so every price is the candle's own, like TradingView's strategy tester (commission 0, slippage 0) and each trade matches its chart. The builder shows them in one line |

## 3. Exact rules (the engine follows these — `src/server/equity/engine/`)

- **Checks.** Daily: every trading day's close. Weekly: the last trading day of each completed week (Monday–Sunday,
  IST); the last week counts only when no weekday of it is left in the data. A condition reads the strategy's
  candles unless it picks its own (Daily / Weekly / Monthly, `EqCondition.tf`): a **longer** one at each check reads
  that week's / month's candle so far — the completed weeks / months are run through the indicator, then the
  period-to-date candle is added (`engine/stream.ts`: streaming indicators that equal the column ones, cloned per
  check, so it costs O(days)); its crossings compare with the previous week / month; *N back* reads completed ones.
  Monthly warm-up is capped at 3,800 days (two Kite requests).
- **Old saved strategies** (from when a value could pick its own daily / weekly candles, and orders were set per
  strategy) are upgraded as they're read and on their next save (`shared/equity/normalize.ts`): when every entry
  value read one timeframe, the strategy takes it (a Daily strategy with "weekly close crosses above weekly SMA(20)"
  becomes Weekly, so its exits and pyramiding MA turn weekly too); the old order settings are dropped.
- **Crossings** compare this check with the previous one: *crosses above* = above now **and** at or below before
  (TradingView `ta.crossover`).
- **Equal** = within 1 part in 10⁹ — in conditions and in the price rules (stops, targets, pyramiding), so
  floating-point noise never decides a signal (a flat stock's RSI equals its own SMA).
- **Too little history** → the condition is unknown → it neither buys nor sells.
- **Warm-up = TradingView's values.** Recursive indicators (EMA, Wilder's RSI / ATR / DMI / ADX, MACD, Supertrend)
  carry their starting point forward. The history fetched before the period (`settleBars` → `historyFrom`) is long
  enough for that start to fade below 1 part in 10⁷ — so values equal TradingView's, which start at the stock's
  first candle — stretched to fill Kite's request window (free) and never before 2000 (Kite's first day; a note says
  when a strategy would need older data). Backtest and screener use the same rule.
- **Gaps in a series** (e.g. ROC of a zero-volume day) are skipped by every average, as TradingView does — one gap
  never breaks the values after it. DMI keeps its last values over a stretch with no price range (`fixnan`).
- **Indicator maths** = the app's indicator library (Wilder RSI / ATR / ADX, EMA seeded with an SMA) — the tests
  compare every indicator candle by candle.
- **Each day, in order:** (1) orders signalled at the previous check fill at today's open — sells, then adds, then
  buys (alphabetical when cash is short); (2) stops and targets during the day — a gap through the stop sells at the
  open, otherwise at the stop when the low reaches it; a target sells at the target when the high reaches it (at the
  open on a gap up); **both in one day → the stop counts**; the trailing high is updated after; (3) at a check's close:
  exits, then pyramid adds, then new buys (a stock sold earlier that day — at the open or by a stop — can buy
  again at the next open; only a sale at that same close blocks a re-buy at it); (4) the account is valued at
  the close.
- **Stop** = the highest of stop-loss %, trailing stop and the pyramiding stop.
- **Fill prices are whole paise:** buys rounded up, sales down (after slippage); a target is a limit at its price
  rounded up to the paisa. So shares × price always equals the money shown.
- **Real-market limits:** a next-open order is a day order — if the stock doesn't trade on the market's next day
  (NIFTY 50's calendar + the stocks') it lapses. A **zero-volume** candle trades nothing (buys lapse, sales wait, no
  stop or target fills). A candle at one price all day that moved from the previous close is **locked at a
  circuit**: no buy at the upper circuit (it lapses), no sale at the lower one (a queued sale waits for the next
  candle; stops don't fill) — except inside stretches of Kite's rounded (coarse) history, where one-price days are
  rounding, not locks. An add whose next open is at or below the stop it would set isn't bought. Orders over 10 % of
  the day's traded volume are noted per stock (filled as usual — a real order that size would fill worse).
- **Gaps in Kite's data (2026-10-21):** Kite's NIFTY 50 has 46 days that Kite's stock histories mostly lack —
  every special session before 2019 (Budget Saturdays, Muhurat, Saturday test sessions) and 24 May – 22 Jun 2004
  (`engine/kiteGaps.ts`; found against 32 liquid stocks, only RELIANCE / ADANIENT have them). They aren't days the
  stock didn't trade: an order due on one waits for the stock's next candle (as TradingView would). Before this, such
  orders lapsed. MARUTI's weekly RSI-60 strategy lost its 24 Mar 2014, 5 Nov 2013 and 30 Apr 2012 orders this way.
  Illiquid stocks' real no-trade days still lapse. A stock missing the 2004 month gets a data note.
- **Start:** a backtest starts with no position on its first day; TradingView's tester runs from the first candle,
  so its list can show a position bought before the start (noted in every result).
- **Indices** (NIFTY 50, BANKNIFTY, SENSEX…) are tested on their own values, as if one unit could be bought at the
  index level (TradingView's strategy tester on an index chart). Kite reports **no volume** for indices (always 0)
  and they have no circuits, so none of the rules above apply: every index candle trades. Index candles on days NSE
  was shut (NIFTY BANK's base value on 2000-01-01, a bond index's weekends) are dropped — only NIFTY 50's days are
  kept. Notes per index: stretches where Kite has **only closing values** (open = high = low = close for 5+ candles —
  NIFTY BANK until 2005, NIFTY FIN SERVICE until 2012, NIFTY SMLCAP 250 until 2019: next-open fills there are the
  day's close, stops / targets see only the close, high/low indicators aren't real), and volume conditions (always 0).
- **Max stocks held** counts stocks held, minus those already being sold at the next open, plus buys already queued.
- **Skipped** (and listed): a buy the free cash can't cover, 0 shares for the money, over the max stocks held, a
  lapsed order, a circuit lock, an add below its own stop, a buy or add signalled at the last check (it would fill
  after the period), a signal on a stock that then stopped trading.
- **End of the period:** positions still held are valued at the last close (reason END, sell charges counted).
- **Only finished sessions:** today's candle counts after 15:40 IST on a weekday; Kite's forming candle is dropped.
- **Charges and slippage are OFF for now** (`EQ_ORDER_RULES`, 21 Oct 2026 — to match TradingView's strategy tester).
  The engine still models both; turning them back on is `charges: true, slippagePct: 0.1` there. When on:
- **Charges (Zerodha, per order — `engine/charges.ts`):** delivery: STT 0.1 % on buys and sells, exchange
  0.00307 %, SEBI ₹10 / crore, stamp 0.015 % on buys, GST 18 % on exchange + SEBI, DP ₹15.34 per sell (GST already
  included — ₹3.50 CDSL + ₹9.50 Zerodha + ₹2.34 GST). **A lot bought and sold the same day is intraday** (Zerodha
  treats a same-day CNC square-off as intraday): brokerage 0.03 % or ₹20 per order, STT 0.025 % on the sell, stamp
  0.003 % on the buy, no DP. Slippage worsens buys, adds, stop and signal sells — not target limit orders — and each
  order's text shows the price before it (e.g. "bought at the next open (₹13,740.00 + 0.1% slippage)").
- **Survivorship bias:** stock lists are today's members.
- **NIFTY 50 comparison** is the price index (dividends not included, ≈1–1.5 % a year less than total return).

## 4. Data

- **Stocks:** every NSE equity-series stock from Kite's NSE instrument list (≈3,050; REITs `-RR`, trade-for-trade
  `-BE` and bond series are left out), refreshed daily, kept in memory and in `data/equity-instruments.json` (never
  the database). Index lists and sectors from NSE's constituent files (via the market module); F&O = stocks with
  futures (from the F&O catalogue). Both are passed in by `server/api/context.ts`.
- **Liquid stocks** (2026-12-07; the stock-list dropdown, right after NIFTY 50 and F&O): `LIQ100` · `LIQ50` · `LIQ25` ·
  `LIQ10` = NSE stocks with at least ₹100 / 50 / 25 / 10 crore traded on a typical day — the median of close × volume
  over the last 63 sessions (`EQ_LIQUID_DAYS`, `EQ_LIQUID_TIERS`) of the candles stored on this computer
  (`data/liquidity.ts`; ≥ 20 sessions needed; a one-day block deal doesn't count). Worked out once per finished
  session (~2 s over every stored stock, then from memory); `EqStock.turnoverCr` carries the figure. Stocks not
  stored yet aren't in the lists — the list says how many are measured while fewer than 60 % are. On 2026-12-04:
  208 · 335 · 510 · 832 stocks. Today's liquidity, so a long backtest on it has survivorship bias (like index lists).
- **BSE stocks** (screener): Kite's BSE list, equity scrip codes 500000–549999 with a company name, no ETFs / funds /
  REITs / InvITs (≈4,950); key `SYMBOL.BSE` (`RAFL.BSE`; TradingView `BSE:RAFL`). A BSE listing of a company also on
  NSE (≈2,300) is its **twin**: matched by AMFI's list (symbols can differ: BSE `GVTD` = NSE `GVT&D`), else by the
  same symbol when AMFI gives that NSE symbol to no other company. A twin takes the NSE stock's name, sector, lists
  (NIFTY 50 on BSE = those companies' BSE listings — 49: BSE Ltd itself is only on NSE) and market cap. NSE + BSE =
  NSE stocks + BSE-only companies. Backtests and watchlists stay NSE; Pick finds BSE-only companies too.
- **Market cap** (`data/marketCap.ts`, never the database — memory + `data/equity-mcap.json`): **NSE stocks** = NSE's
  daily list (`mcapDDMMYYYY.csv` in the PR zip on nsearchives: shares outstanding × that day's close), looked for
  once a day (the saved one is used meanwhile; a failed look retries in 30 min). **BSE-only companies** (and an NSE
  stock missing from NSE's list) = AMFI's half-year *Average Market Capitalisation* list (portal.amfiindia.com,
  every listed company with its BSE and NSE symbols; a 6-month average, so approximate). Read with our own small
  zip / xlsx reader (`data/archive.ts`, Node's zlib). A stock in neither list fails a minimum market cap. The
  screen's notes say which lists (and dates) were used.
- **Indices:** every index in Kite's NSE and BSE lists (136 + 76; segment `INDICES`), except HANGSENG BEES-NAV (an
  ETF's NAV, no candles). Key: an NSE index by Kite's symbol (`NIFTY BANK`), a BSE index `BSE:<symbol>`
  (`BSE:SENSEX`) — never a stock symbol. `shared/equity/indices.ts` gives each its group (broad / sector / theme /
  strategy / other / BSE → the IDX_* lists), a readable name, its F&O name (searchable: BANKNIFTY, FINNIFTY…) and its
  TradingView symbol (checked against TradingView's symbol search, 2026-10-21; 7 BSE indices have none → no chart
  link). An index Kite adds later still loads (group other / BSE, Kite's name).
- **Stored candles** (`data/candleStore.ts` + `data/candles.ts` + `data/refresh.ts`, `data/equity-candles/<token>.bin`, never the database or git): every stock's daily candles kept on this computer so a scan asks Kite nothing — one small binary file per stock (prices as whole paise, ≈28 bytes a candle; all NSE + BSE ≈ 0.5 GB). Window: three Kite requests (5,700 days — what a scan with monthly legs reads). Trusted for the session they were compared with Kite in; after the next close an update asks Kite for the last 3 weeks only and compares them with what's stored — a difference (Kite re-adjusted old prices after a split / bonus, or corrected a candle) fetches the whole history again. The **background refresh** (every minute while the app runs and Kite is logged in) brings every stock up to date after each close — alerts' stocks, NIFTY 500, other NSE, indices, BSE-only, BSE twins — waiting while a backtest / scan / alert check runs and taking at most ~1 request a second in market hours (the F&O live worker shares Kite's ~3/s). First fill ≈ 2½ h, then ≈ 50 min each evening. The Screener shows how many are ready. **Speed (2026-12-06):** the screener evaluates only the last two checks (values still over the whole history), weekly / monthly candles are built only when a leg needs them, and week keys are memoised: 0.09 ms a stock for a daily condition, 0.35 ms for a Daily + Weekly + Monthly scan (was 5.5 / 19 ms) — all NSE ≈ 1 s once stored.
- **Candles:** daily candles from Kite (one request per stock covers ~1,900 days; history from 2003 for most stocks, 2000 for a few), weekly
  built from them, through the app's shared Kite queue (~3 requests a second). One data end per job (fixed before
  fetching). Kept in memory for the session they were fetched in (re-runs that day ask Kite for nothing) and fetched
  again after the next session finishes — which also picks up Kite's later corrections. Never in the database.
- **Backtest history** (`eq_backtests`): every backtest that finishes is saved — a small line (when, how long, the
  strategy's name / version / timeframe, how the stocks were chosen and how many, period, capital, max stocks, the
  headline figures), what's needed to run it again (the strategy's definition as it was, the stocks, period, money)
  and the full result as gzipped JSON (a typical run ≈ 50 KB, a busy 10-year run on 136 stocks ≈ 2.3 MB; over
  25 MB isn't kept — the line still is). Deleting a strategy keeps its backtests. A failed save never fails the
  backtest (it's noted in its result).
- **Bad ticks** (an open / close outside the high–low, a high below the low — real in Kite's data for illiquid
  stocks) are repaired: high = the largest of the four prices, low = the smallest.
- **What Kite's history is (measured against independent data, Oct 2026):** back-adjusted for splits, bonuses,
  rights issues and large dividends (≈ 2 %+, e.g. COALINDIA Nov 2024, BAJAJ-AUTO Jun 2025) — so those don't show as
  false gaps — but **not** for every demerger (RELIANCE / Jio Financial, 20 Jul 2023, shows a −4.75 % gap). Adjusted
  prices are **rounded**: long before a big split, prices move in coarse steps (Bajaj Finance 2012: ₹0.50 steps on a
  ₹7 price; 1,800 of its candles are affected). The backtest notes those stretches per stock ("Kite's prices …
  move in coarse steps", `coarseMask`) and doesn't read their one-price days as circuit locks. TradingView adjusts
  for splits only by default, so old prices of dividend-heavy stocks can sit a few % apart from TradingView's chart
  while signals agree.

## 5. Code and boundaries

| Where | What |
| --- | --- |
| `src/shared/equity/` | Types, catalog, zod schemas, validation (units, bounds, history), plain-language text, templates |
| `src/server/equity/engine/` | `bars` (daily → weekly / monthly), `indicators` (whole columns), `stream` (the same indicators candle by candle, for forming weekly / monthly legs), `evaluate` (conditions per check, audit text), `simulate` (the portfolio day by day), `charges`, `stats`, `backtest`, `screen`, `returns` (lookback dates in `shared/equity/returns.ts`) — pure, no I/O |
| `src/server/equity/` | `alerts/` (`EquityAlerts`: alerts, the daily check, paper book; `message`: Telegram / email text), `data/candleStore` + `data/refresh` (stored candles, background update), `data/universe` (NSE + BSE stocks, twins, presets, exchange filter), `data/marketCap` + `data/archive` (market-cap lists), `data/candles` (Kite + cache), `store/` (Pg / memory), `jobs` (background runs), `EquityService` |
| `src/client/equity/` | `EquityHub`, the builder (`strategies/`), `backtest/` (form, results, charts), `screener/`, `returns/`, `watchlists/`, `StockPicker`, `help.ts` |
| API | `src/server/api/controllers/equityController.ts`, routes under `/api/equity` (see [api.md](api.md)) |
| Database | `eq_strategies`, `eq_watchlists` (migration 012), the backtest history `eq_backtests` (014), and `eq_alerts` / `eq_alert_runs` (016: alerts with their state; each check that found stocks, with the strategy as it was — paper trades are computed from these) — strategies, watchlists and history lines read once per process, then served from memory; a history entry's packed result is read only when it's opened |

`tests/v2/boundary.test.ts` enforces the separation: Equity never imports F&O (V2) code and V2 never imports Equity;
`shared/equity` depends only on itself and zod; `server/equity` reaches outside itself only for the indicator maths,
logger, database pool and config.

## 6. Tests

`tests/equity/`: indicators vs the library (candle by candle) and hand-checked; the engine on hand-built candles
(crossings, fills at close / next open, the app's order rules with slippage in the order text, stop / target / gaps /
same-day, trailing stop, the pyramiding example with exact prices, max adds, any-exit-closes-all, weekly candles,
shared cash, max stocks held, charges, slippage, time exit, END, figures); the service (stock list filter, presets,
checks before saving, upgrading old strategies, watchlists, jobs, cache, cancel, finished sessions, screener, returns);
returns' lookback dates and base closes (`returns.test.ts`); the simple legs (`simpleLegs.test.ts`); leg timeframes —
streaming = column indicators for every operand, forming weekly / monthly values against a brute-force recompute, a
hand-worked weekly crossing (`legTimeframe.test.ts`); the scanner's lists — zip / xlsx reading, NSE's and AMFI's
files, the refresh cache, BSE stocks and twins, exchange / market-cap filters, a scan's rows (`scanner.test.ts`); stored
candles (file format, the overlap update, a re-adjusted history, offline fallback), the background refresh, the
two-check screen = the full evaluation, alerts (Kite first, once per close, catch-up "found later", messages) and paper
trades (pending → bought at the next open → sold at the target) (`alerts.test.ts`);
TradingView links (`format.test.ts`).

**`npm run verify:equity`** (`scripts/equity-verify/`, see its README) proves the engine against an independent
reference implementation written from `SPEC.md` alone: thousands of random strategies covering every builder input
must give identical trades, orders, charges, skipped signals and daily values; plus invariants (money adds up, real
prices, Zerodha charges), every results-page figure recomputed, and every indicator value candle by candle. Run it
after any engine change; change `SPEC.md` and the reference with any rule change.

## 7. Next

- Live (intraday) scans during market hours from Kite quotes (today's forming candle), like Chartink.
- Desktop notifications for Equity alerts while the app is open.
