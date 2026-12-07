# Journal — your own trades (`/journal`)

The Journal keeps the trades you take yourself, in NSE / BSE stocks (cash, delivery), across all your accounts. For
each account it shows:

- what you hold now, at today's price;
- what you booked, and the open P&L;
- % return on each account's capital;
- the risk to your stop-losses;
- R and reward : risk;
- which strategy, setup and holding time makes (or loses) the money.

It never places orders. It is separate from Equity and Futures & Options: it uses Equity's stock list for names,
sectors and stored closes, and the Kite login for live prices.

## Entering trades

Every trade is made of **rows**. A row is one of these:

- **Buy**: bought shares. This starts a trade, or adds to one you already hold.
- **Sell**: sold shares, a part or all of what is held. The oldest shares bought are counted as the ones sold
  (first in, first out), as brokers count it.
- **Move stop-loss / target**: a new stop-loss or target for the shares held (trailing). It has no shares or price.

Each row has: date, account, the stock (its symbol or the company's name), quantity, price, and an optional
stop-loss and target. It can also carry a strategy, setups, your own dropdowns and comments.

There are two ways to enter rows:

1. **In the app.** Click **Add trade** (top right). Rows entered here can be changed or deleted on the **Rows** tab.
2. **In a Google Form** (on your phone). The journal reads the Form's responses sheet when the app starts and once a
   day while it runs, or at once when you click **Read now** under **Setup → Paste your Google Sheet link here**.
   - Rows added, changed or deleted in the sheet change here too.
   - The app never writes to the sheet. A sheet row can still be corrected in the journal (see "Fixing a wrong
     entry" below). Delete a row in the sheet.
3. **In a Google Sheet you type in.** A blank Google Sheet with the journal's column titles. **Setup → Column
   titles** copies them, tab-separated, so they paste into A1 one per column. **Sheet template** downloads them as a
   CSV for File → Import. Write one trade per row and add new rows at the bottom, because rows without a Timestamp
   are known by their row number. Link it the same way as the Form's sheet.

A **Google Doc can't be read**: it has no columns. It has to be a Google Sheet.

### Stock names

The sheet's stock column can hold whatever you type: `RIL`, `Rel. Ind.`, `Reliance Ind.`, `R.I.L.`. All of them
become **RELIANCE** in the journal. The journal recognises:

- the **initials** of the name (`RIL`, `SBI`, `HUL`);
- the **start of each word** (`Rel Ind`, `Hind Unilever`);
- **short forms** whose letters appear in order (`Inds`, `Pwr`, `Mtrs`);
- **some of the words** (`Kotak Bank`, `Airtel`);
- the **start of the symbol**.

When more than one company fits, the best-known one wins: NIFTY 50 first, then Next 50 / 100, Midcap 150, NIFTY 500,
then the rest. ETFs and iNAVs come last, and NSE comes before BSE.

A guess counts as that stock at once. It is also listed in **Stock names to confirm** at the top of the journal:

- **Right** keeps the guess.
- **Not this one…** offers the next likely stocks, or a search.
- **Find the stock** is shown when nothing fitted.

Your answer is saved under **Setup → Stock names** ("RIL" → RELIANCE), and the sheets are read again at once. From
then on that way of writing it is always read as that stock and never asked again. Spaces, dots and capitals don't
matter. Change or remove a name in Setup; the sheets are read again when you save.

### Square off, buy more, move the stop

Every open holding (**Holdings** tab) has three buttons. Each opens the Add trade form already filled in.

- **Square off**: a Sell of every share held, at today's price. For a short, it is a Buy. **All** and **Half** set
  the quantity, and the form shows what the Sell books.
- **+ Buy**: adds to the holding, with its stop-loss, target and strategy.
- **SL**: a new stop-loss or target (a Move row).

On the **Rows** tab, every Buy and Sell row of a trade that is still open has a **Square off** button too.

A row entered here must not also be sent in the Google Form, or it counts twice.

### Fixing a wrong entry

Any row can be corrected in the journal: date, account, Buy / Sell, stock, quantity, price, stop-loss, target,
strategy, setups, your dropdowns and comments. Click **✎** on the row, either on the **Rows** tab or in a closed
trade's detail. The form opens with the row's values. Change what was wrong, then click **Save changes**.

- **A row entered in the app** is simply changed.
- **A row from your Google Sheet**: the journal keeps your correction on top of the sheet's value, and the sheet
  itself isn't changed. Later reads of the sheet keep the correction.
  - A field you didn't touch still follows the sheet.
  - If you later make the same fix in the sheet, the journal's correction is dropped, since nothing differs any more.
  - The form shows what was changed ("Qty 10 → 12"), and **Back to the sheet's values** undoes it. On the Rows tab,
    such a row is marked **· changed**.
  - A sheet row can't be deleted here. Delete it in the sheet and the journal follows.

### Changing the account or strategy

The **Account** and **Strategy** cells on **Holdings**, **Closed trades** and **Rows** are dropdowns. **＋ New …**
adds a name to your Setup list on the spot.

- On **Holdings** and **Closed trades**, a change applies to every row of that trade.
- On **Rows**, it applies to that row only.
- A row entered in the app is changed directly.
- A **sheet row** keeps the sheet's value underneath. The app's choice is laid over it, so later reads of the sheet
  don't undo it. An amber dot marks such a cell, and its tooltip shows what the sheet says. Picking the sheet's value
  again removes the change.

### Listed or unlisted, counted or not

Every row has two switches. Both are on **Rows** (per row) and on **Holdings** (every row of a holding at once).

- **Listed / Unlisted** — every row starts **Listed** (an NSE / BSE stock, priced from Kite or the last stored close).
  Click it to make it **Unlisted**: a share not on the exchanges (pre-IPO, a private company). An unlisted share
  keeps the name you wrote, is never matched to a stock or priced (its value is its cost, no open P&L), and the
  journal doesn't ask about its name in "Stock names to confirm".
- **Count** (the tick) — every row starts ticked: it's in every figure (holdings, P&L, % return, risk, strategy
  analysis). Untick it to leave it out of every figure. The row stays in **Rows** (dimmed). Unticked holdings are
  listed under **Not counted** below the Holdings table, where they can be ticked back; unticked closed trades show
  as "+ N not counted" next to Closed trades.
- **Add trade** has the same two as ON / OFF cards: **Unlisted share** (type its name as you like — no stock list)
  and **Count in the figures**.
- On a **sheet row** both are kept as the app's change over the sheet, like any other fix.

### On your phone

1. In the Form (on the computer), click **Send**, open the link tab, tick **Shorten URL** and **Copy**. Send the
   link to yourself (WhatsApp or email).
2. Open the link on the phone and add it to the home screen. On Android (Chrome): **⋮ → Add to Home screen**. On
   iPhone (Safari): **Share → Add to Home Screen**.
3. After each trade, fill in the form and Submit. The row is in the sheet at once. It shows in the journal when the
   app starts and once a day while it runs — click **Read now** (Setup) to see it at once.
4. To square off from the phone, send a **Sell** with all the shares (or a part, to book part of it). For a new
   stop-loss, send **Move stop-loss / target**.
5. Leave the Form's **Settings → Responses → Limit to 1 response** OFF. Otherwise the form asks you to sign in and
   accepts only one answer.

### Setting up the Google Form

The exact question titles and choices are on **Setup → Your Google Form**, with copy buttons. The steps:

1. Go to forms.google.com → **Blank form**.
2. Add the questions: Date, Account, Action, Stock, Quantity, Price, Stop loss, Target, Strategy, Setups, your own
   dropdowns, and Comments. The journal finds each column by its title.
   - Account and Action are **Multiple choice**, which is one tap on a phone.
   - Strategy (Multiple choice) and Setups (Checkboxes) have an **"Other"** option, so a new name can be typed on the
     phone. A name that isn't in your list shows under Setup → names to add.
3. **Responses → Link to Sheets.**
4. In the sheet: **Share → General access "Anyone with the link" (Viewer) → Copy link.**
   - Alternatively, use **File → Share → Publish to web**: pick the responses tab and **Comma-separated values
     (.csv)**, then Publish.
5. Paste the link at the top of **Setup** (**Paste your Google Sheet link here**). Click **Check the link**, then
   **Save Setup**.

Things to know:

- Anyone who has the link can read the sheet. Keep the link to yourself.
- Google refreshes a published sheet every few minutes.

How the sheet is read:

- **Column titles:** the guide's titles or common other names — `Stock Name`, `Buy or Sell`, `Qty`, `SL`, `Notes` and
  the like. Words in brackets don't count (`Stop loss (optional)`). **Check the link** shows what each column was
  read as.

- **Dates:** Google writes dates in the sheet's own format. A US-format sheet writes 7 Dec as `12/7/2026`, an Indian one
  as `07/12/2026`. The journal works out which in this order:
  1. a 13th–31st in any date;
  2. the Form's Timestamps (the moment each row was sent). The wrong reading puts a row in the future, rows out of the
     order they were sent in, or the rows just sent months away from today;
  3. the setting in Setup.

  **Check the link** and the sheet's status say how the dates were read. An empty Date takes the Timestamp's day.
- **The link:** a sheet's link without a tab (`…/edit?usp=sharing`) reads the first tab. A Form's sheet numbers its
  responses tab itself, so the link must not assume tab 0.
- **Stocks:** the symbol (`RELIANCE`, `NSE:RELIANCE-EQ`) or the company's name (`Reliance Industries Ltd`) is taken
  as written. Anything else is a **guess**, which you confirm once (see "Stock names" below).
- **Numbers:** `₹` and commas are fine.
- **Rows it can't use:** a missing quantity, price or stock, or an action it doesn't know. These are skipped and
  listed with the row number.
- **Rows it takes with a doubt:** a future date, a fractional quantity, or a stock it can't find. These are listed to
  check.
- **Missing columns:** if a needed column is missing (for example, the Stock question was renamed), nothing is
  changed in the journal.

## Your lists (Setup)

- **Accounts:** a name, a broker (optional) and the **capital**, which is the money in the account.
  - % return, free cash and open-risk % divide by the capital.
  - Change the capital when you add or withdraw money.
- **Strategies** and **Setups / tags:** the Form's choices.
  - **My Equity strategies** adds the names of the strategies saved in Equity.
- **Your own dropdowns:** any other question, such as "Market trend: Up / Sideways / Down". Each one becomes a column,
  a filter and a breakdown in Analysis.

Renaming an item keeps its old name, so earlier rows and sheet answers still match. Hiding an item takes it off the
lists, but its trades still count.

If a row uses a name that isn't in your lists, it is counted as written. It is listed under **Rows to check** with
one-click **Add to your list** buttons in Setup.

## What the figures mean

**Trades.** For each account and stock, a trade runs from the first Buy until the shares held are back to 0. Rows on
the same day are taken Buys first, then stop-loss changes, then Sells. A Sell with nothing held becomes a "short" and
is listed to check; usually a Buy from before the journal started is missing.

| Figure | Meaning |
| --- | --- |
| Booked P&L | Profit on the Sells in the period, including parts sold of trades still open |
| Open P&L | (today's price − avg cost of the shares held) × shares |
| Total / % return | booked in the period + open P&L now; % = ÷ the capital of the accounts shown |
| Money in trades / free cash | what the shares held cost; capital + everything booked − every charge paid − money in trades (shown exact, ₹ and paise) |
| Closed trades: gross → charges → net | (Overview) the trades closed in the period: gross profit, the charges of all their buys and sells, net profit after charges — exact ₹ and % return on the capital or on the money put in them (their buys), per account and in all. Charges already paid on holdings still open are shown apart; they count when those are sold |
| Initial risk | Σ (buy price − the stop-loss at that buy) × shares |
| R | the trade's P&L ÷ its initial risk (+2R = made twice what it risked). Trades without a stop-loss have no R |
| Planned R:R | (first target − first buy) ÷ (first buy − first stop-loss) |
| Open risk | what's lost from today's prices if every stop-loss is hit (holdings without one are counted apart) |
| If stop hit | the holdings' P&L at their stop-losses (positive = profit locked in by trailing) |
| Profit factor / expectancy | money made on winners ÷ money lost on losers; average P&L of a closed trade |

**Filters.** The filters are accounts (one-click buttons), strategy, setup and period. The period options are:

- All time
- This FY / Last FY (from 1 April)
- 1D … 3Y
- From / to dates

The period picks what was booked and closed in it. Holdings are always today's.

**Prices** come from Kite while it is logged in. Otherwise they are the last daily close stored on this computer
(marked "close"). The page refreshes every minute.

## Charges

Each Buy and Sell's charges are worked out from the rows the way a contract note does, and shown on the **Charges**
tab: per account and in all, with each rate, the turnover, and the booked P&L after charges. They are also on
**Closed trades** (Charges and Net P&L per trade), **Rows** (per row; hover for each charge) and as one line under the
**Overview** cards.

| Charge | Rate | Who sets it |
| --- | --- | --- |
| STT | 0.1% of every delivery buy and sell; same-day: 0.025% of the sell. Also on buybacks | same at every broker |
| Stamp duty | 0.015% of delivery buys; same-day: 0.003% | same at every broker |
| Exchange transaction charges | NSE 0.00307%, BSE 0.00375% of the order value | same at every broker |
| SEBI charges | ₹10 per crore | same at every broker |
| IPFT charges | ₹0 (nothing on the brokers' statements) | same at every broker |
| GST | 18% of brokerage + exchange + SEBI + IPFT + DP charges | same at every broker |
| CDSL DP charges | ₹3.50 per stock sold (per stock per day); some accounts pay ₹3.25 | per account |
| Brokerage | Zerodha: ₹0 delivery, same-day 0.03% up to ₹20. Groww: 0.1% up to ₹20, at least ₹5, per order | per account |
| Broker's DP charges | Zerodha ₹9.50, Groww ₹16.50 per stock sold | per account |
| Buyback DP charges | Groww ₹13.50 per buyback (Zerodha: taken as ₹13) | per account |

- **Setup → Accounts** shows each account's brokerage and DP rates. They're filled in from the broker's name (Zerodha,
  Groww). Click a broker's button or type your own if your plan differs. An account with an unknown broker and no rates
  gets the statutory charges only (the Charges tab says so).
- Shares bought and sold the same day in an account are netted as intraday: intraday STT, stamp duty and brokerage, no
  DP charge.
- **IPO allotment** (a Buy) costs nothing. **Buyback** (a Sell of shares tendered) pays STT and the buyback DP charge
  only. Switch them on in Add trade (one-click cards); Rows shows an "IPO" / "buyback" tag.
- Unlisted shares, rows switched off and stop-loss moves cost nothing.
- "Booked after charges" = booked in the period − every charge in it, the buys of holdings still open included (as a
  broker's P&L statement counts them).
- Checked against a Groww P&L statement (Apr–Dec 2026, ₹50 L turnover): ₹8,882 worked out vs ₹8,910 on the statement.
  Brokerage matched exactly; the rest is rounding and one DP debit the statement has beyond the sells listed.

## Heatmaps and trades vs their index (Analysis)

Below the breakdown on **Analysis**:

- **Month by month.** A year × month heatmap of booked P&L: green for profit, red for loss, five steps each way from
  grey ("traded, nothing booked"), with a scale legend. Each cell shows its value, and its tooltip gives booked,
  charges, net, % of capital and trades closed / won. Choose ₹ or % of capital, and gross or net of charges (a month's
  net takes off the charges of every buy and sell that month, as a contract note does). The best (▲) and worst (▼)
  months are marked. The cards give the best month, worst month, months in profit (of the months with any activity),
  the average month, and the best and worst day.
- **Day by day.** A calendar of the year: columns are weeks, rows are Mon–Fri, and one square per day. Only days with
  something sold are coloured. Days with only buys are grey, and their charges are in the tooltip. The darkest step is
  the top tenth of days, so one huge day doesn't wash out the rest. You can pick the year.
- **By weekday.** Closed trades by the weekday bought (or sold): trades, win rate, P&L, average % (heat-coloured) and
  days held.
- **% return spread.** Closed trades by % return band (P&L ÷ money put in), with the P&L of each band.
- **Trades vs their index.** Each trade (closed in the period, or still open; listed longs only) is compared with an
  index over the same days. The index is measured from its close on the day bought to its close on the day sold, or
  the last close if the trade is still open. You can compare with:
  - **its size index**: Nifty 50, Next 50, Midcap 150 or Smallcap 250 by NSE's lists, or Nifty MicroCap 250 for a
    stock outside the Nifty 500;
  - **its sector index**: by its NSE sector (sectors exist for Nifty 500 stocks only);
  - **Nifty 50** or **Nifty 500**.

  The cards show how many trades beat the index, your money-weighted return against the index's on the same money,
  the extra ₹ over the index, and the average beat in % points. A table per index and one per trade follow (CSV).
  Index closes come from the Equity section's daily candles: stored on this computer, else Kite. The server keeps them
  30 minutes, and an index it can't read is listed and tried again after 5 minutes.

## Hide figures

The **Hide figures** button (eye) in the Journal header shows every ₹ amount, quantity and price as `****`,
including capital, P&L, money in trades, charges, prices, the curve's axis and the tooltips. % returns, win rates, R,
counts and dates stay. Number boxes are blurred until you click into one, so you can still type. The heatmaps switch
to % of capital. The setting is kept in the browser on this computer until you click again, and CSV downloads still
have the figures. Broker rates (₹20 per order, DP ₹16.50) stay visible: they are price lists, not your money.

## Tabs

| Tab | What it shows |
| --- | --- |
| **Overview** | Capital, P&L, % return, today's move, money in trades, free cash, open risk, win rate. Closed trades: gross → charges → net (₹ and % on capital or on the money put in, per account). Also: every account side by side (click one to show only it), what needs a look (near or below the stop-loss, past the target, no stop-loss), biggest holdings, the booked P&L curve with its drawdown (% of capital), and months |
| **Holdings** | Each position with cost, price, P&L, today, booked part, stop-loss and target with their distance, if-stop-hit, risk now, R and weight; plus where the money is (by sector / strategy / account / setup). CSV |
| **Closed trades** | P&L, %, R, planned R:R, stop-loss, target and days for each trade. Click a trade for its rows and comments. CSV |
| **Analysis** | A breakdown by strategy, account, setup, stock, sector, month, holding time or your own dropdowns (win rate, profit factor, avg R, per trade, open money). Also the R spread, and "Plan kept?": stop-loss and target given, losses beyond 1R, winners at target, planned vs done, holding time of winners vs losers, and streaks. Then the heatmaps (month by month, day by day, by weekday, % return spread) and trades vs their index (above) |
| **Charges** | Brokerage, DP charges (broker's, CDSL, buyback), and taxes and other charges (STT, exchange, SEBI, stamp duty, IPFT, GST) per account, with each rate, % of turnover, the turnover, booked P&L and booked after charges. CSV |
| **Rows** | Every row (app or sheet row number), the rows to check, change / delete for app rows. CSV with the Form's columns |
| **Setup** | Lists, date order, the Form guide, and sheet links (check, read now, last read, skipped rows, columns found) |

## Code

| Part | Where |
| --- | --- |
| Types, sheet reader, analysis (pure, tested) | `src/shared/journal/` (`types.ts`, `sheet.ts`, `names.ts`, `stocks.ts`, `analyze.ts`, `charges.ts`, `heat.ts` — by day / month / weekday, `bench.ts` — each stock's index and trades vs it, `schema.ts`, `defaults.ts`) |
| Service: lists, app rows, sheet mirroring, prices, index closes (`benchmarks`) | `src/server/journal/JournalService.ts`; store (Neon, read once per process, plus memory) in `store.ts` |
| API | `src/server/api/controllers/journalController.ts`, routes `/api/journal/*` ([api.md](api.md) §4.7) |
| Background read of the sheets (every minute; each link at start, then once a day) | `src/server/background.ts` |
| Page | `src/client/journal/` (`JournalHub`, `Overview`, `Holdings`, `ClosedTrades`, `Analysis`, `Heatmaps`, `VsIndex`, `Rows`, `Setup`, `OrderForm`, `help.ts`; `hide.ts` — Hide figures and the ₹ / quantity / price formatters every tab uses) |
| Tables | `jr_settings`, `jr_orders` (migration 017, [database.md](database.md)) |
| Tests | `tests/journal/` (sheet reading, trades / R / summaries, sheet mirroring, prices) |
