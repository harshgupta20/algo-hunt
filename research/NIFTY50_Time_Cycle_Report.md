# NIFTY 50: Time-Cycle, Lunar & Seasonal Research Report
**Data:** NIFTY 50 (^NSEI) daily, 17 Sep 2007 to 11 Dec 2026, 4,719 sessions (Yahoo Finance)
**Last close:** 25,670.35 (11 Dec 2026)
**Method:** Every timing idea was turned into a rule and tested against a random baseline. Backtest period: 2007–2020. Forward test (out-of-sample) period: 2021–2026.
**Files:** `data/nifty50_daily.csv` (raw data), `analysis.js` (code, re-run with `node analysis.js data/nifty50_daily.csv`), `results.json` (all statistics)

---

## 1. Where the market is now

| Item | Value | Read |
|---|---|---|
| Close | 25,670 | 2.7% below the all-time high |
| All-time high | 26,373 (5 Jan 2026, intraday) | Key resistance |
| 20-DMA / 50-DMA / 200-DMA | 25,665 / 24,183 / 24,007 | Price above the rising 50 and 200 DMA: primary trend up |
| RSI(14) | 47.8 | Neutral. Momentum has cooled after the rally |
| From the 8 Oct 2026 low (22,232) | +15.5% in 2 months | Strong impulse up |
| Last 3 weeks | 25,350 – 26,150 | Sideways consolidation under the high |
| 1-year change | −1.4% | Still inside a large range |
| 20-day volatility | 16% annualised | Normal |
| Global cue | S&P 500 fell 2.9% in the last US session | Short-term risk-off backdrop |

**Big picture:** since Sep 2024 NIFTY has traded in a **22,100–26,400 range** for more than two years.
- The bottom of the range has held three times: Apr 2025 at 22,162, Mar 2026 at 22,331 and Oct 2026 at 22,232. That is a triple-bottom base.
- The top of the range has been tested twice: Sep 2024 at 26,216 and Jan 2026 at 26,329.
- Price is now pressing the top of the range for a third time.

**Major swing pivots (10% ZigZag, recent):**
H 26-Sep-2024 26,216 → L 04-Mar-2025 22,083 → H 02-Jan-2026 26,329 → L 30-Mar-2026 22,331 → H 03-Aug-2026 24,774 → L 08-Oct-2026 22,232 → (current up-leg)

---

## 2. Research results: what works and what doesn't

### 2.1 Time analysis (Gann / Fibonacci counts between pivots)
| Test | Hit rate | Random-set baseline | p-value | Verdict |
|---|---|---|---|---|
| Gann calendar counts (30/45/60/90/120/144/180/240/270/360 days ±4), major pivots | 31.7% | 25.2% | **0.048** | Weak but real edge |
| Same, minor pivots | 32.0% | 27.5% | 0.069 | Borderline |
| Fibonacci trading-day counts (13/21/34/55/89/144/233 ±2) | 16–23% | 17–25% | 0.57–0.86 | **No edge** |

Median swing length: **46 trading days** for major swings and **17 trading days** for minor swings.
Gann calendar counts deserve a small weight as time windows. Fibonacci bar counts don't.

### 2.2 Anniversary dates
For each major top or bottom, I checked whether another turning point happened within ±5 or ±10 days of that date in later years.
| Window | Hit rate | Random dates | p | Verdict |
|---|---|---|---|---|
| ±5 days | 13.8% | 15.7% | 0.17 | **No edge** (slightly worse than random) |
| ±10 days | 28.8% | 28.4% | 0.83 | **No edge** |

Turning points are spread evenly across calendar months. Anniversary dates have **no predictive value** on NIFTY.

### 2.3 Lunar cycle and new moon vs full moon
| Test | Result | p | Verdict |
|---|---|---|---|
| Waxing half (new moon → full moon), avg per half-cycle | +0.13%, up 54% of the time | | |
| Waning half (full moon → new moon), avg per half-cycle | +0.56%, up 60% of the time | 0.26 (difference) | Not significant |
| 5 days after full moon | +0.59% vs +0.18% normal | 0.03 | Isolated. Fails multiple-testing correction |
| Turning points within ±2 days of a new moon | 24.2% vs 25.2% random | 0.77 | **No edge** |
| Turning points within ±2 days of a full moon | 25.5% vs 25.2% random | 0.94 | **No edge** |
| **Backtest: long waxing only** | Train +5.4% CAGR → **Test −2.4% CAGR** | | Flips sign |
| **Backtest: long waning only** | Train +3.3% CAGR → Test +12.0% CAGR | | Flips sign |

The "better" half of the lunar month switches between periods. This is the classic sign of noise. **The lunar cycle does not time NIFTY.** Use new and full moon dates only as reference markers.

### 2.4 Equinox and solstice: the one signal that held up
Return over the 10 trading days after each event, 2007–2026 (normal 10-day return is +0.36%, up 57% of the time):

| Event | 10-day forward return | Up % | 20-day forward return | Up % | p (10-day) | Verdict |
|---|---|---|---|---|---|---|
| **March equinox** | **+2.83%** | **84%** (16/19) | +3.75% | 84% | **0.008** | **Strong, and held up out-of-sample** |
| **June solstice** | +1.47% | 84% | **+2.66%** | **89%** (17/19) | 0.24 | **Consistent, and held up out-of-sample** |
| September equinox | −0.70% | 45% | −0.49% | 60% | 0.25 | Weak / bearish tilt |
| December solstice | +1.03% | 63% | −0.33% | 53% | 0.47 | **No edge** |

- **Out-of-sample check, 2021–2026:** after the March equinox NIFTY rose in 5 of 6 years. After the June solstice it rose in 6 of 6.
- **Backtest rule:** long for 20 sessions after the March equinox and the June solstice, which is 16% time in market.
  - Train (2007–2020): 6.7% CAGR, max drawdown −13%, Sharpe 0.76. Buy-and-hold had Sharpe 0.57 and max drawdown −45%.
  - **Test (2021–2026): 5.1% CAGR, max drawdown −6.4%, Sharpe 0.89.** Buy-and-hold had Sharpe 0.80 and max drawdown −17%.
- **Caveat:** the March effect overlaps with India's fiscal year-end and new-year inflows in late March and April. The edge may be institutional cash flow rather than the equinox itself. Either way the timing window works.
- Turning points close to equinoxes and solstices in general: 20.8% vs 17.9% random (p = 0.36). These dates are **not** reliable reversal dates. Their value is in direction, for March and June only.

### 2.5 Similar-pattern (analog) search
I compared the last 60 sessions with every 60-session window in the history. These are the top 10 matches (correlation 0.94–0.97):

| Analog end | Corr | +5 days | +20 days | +60 days |
|---|---|---|---|---|
| 05-Jan-2024 | 0.968 | +0.8% | +1.0% | +3.6% |
| 18-Oct-2010 | 0.962 | +0.5% | −1.4% | −5.5% |
| 16-Apr-2014 | 0.954 | +1.6% | +8.4% | +11.0% |
| 28-Feb-2012 | 0.950 | −2.9% | −3.4% | −7.4% |
| 13-May-2009 | 0.950 | +16.1% | +24.7% | +25.6% |
| 24-Jun-2021 | 0.947 | −0.7% | +0.4% | +10.6% |
| 22-Oct-2009 | 0.938 | −4.9% | +1.3% | +4.6% |
| 31-Aug-2018 | 0.938 | −0.8% | −7.3% | −7.1% |
| 08-Dec-2014 | 0.938 | −2.6% | −4.1% | +3.7% |
| 30-Aug-2022 | 0.935 | −0.8% | −5.2% | +4.4% |
| **Median** | | **−0.7%** | **−0.5%** | **+4.0% (7 of 10 up)** |

**Forward test of the analog method (2018–2026, 437 predictions of the 20-day direction):** 48.5% correct. Simply always predicting "up" was right 61.8% of the time. **The analog method has no skill.** I give it minimal weight.

### 2.6 Scorecard
| Technique | Evidence | Weight in forecast |
|---|---|---|
| Trend and structure (DMA, range, pivots) | Standard | **High** |
| March equinox / June solstice windows | p = 0.008, held up out-of-sample | **High (for those windows)** |
| Gann calendar counts | p ≈ 0.05 | Low–medium (timing windows only) |
| September equinox (bearish tilt) | Not significant | Low |
| Lunar, new moon, full moon | Unstable, flips out-of-sample | **None** |
| Anniversary dates | No effect | **None** |
| December solstice | No effect | **None** |
| Pattern analogs | No skill in forward test | Minimal |

---

## 3. Forecast

### 3.1 Swing view (next 2–8 weeks)
**Bias: neutral to slightly cautious in the near term. Buy dips while above 24,950.**

- Price is consolidating under the high after a +15% impulse, with RSI neutral and a global risk-off cue. A shallow pullback or sideways move is more likely than an immediate breakout.
- **Time window 20–26 Dec 2026.** Several timing markers fall in this window:
  - December solstice on 22 Dec (IST)
  - Full moon on 24 Dec
  - 144 days from the 3 Aug top and 270 days from the 30 Mar low, both on 25 Dec
  - The only one with statistical support is the Gann count, which is weak.
  - Expect a **minor swing low in this window if the market dips into it**.
- **Time window 2–8 Jan 2027.**
  - 90 days from the 8 Oct low falls on 6 Jan (Gann count).
  - It is also the one-year mark of the Jan 2026 all-time high and has a new moon on 8 Jan, but those markers showed no edge.
  - Watch for a **retest of 26,150–26,375**. This will decide between a double top and a breakout.
- **Feb 2027** has 120 days from the Oct low on 5 Feb, and the Union Budget lands around 1 Feb. That is a real event-risk window.

| Level | Type |
|---|---|
| 26,330 – 26,375 | **Major resistance** (double-top zone / ATH) |
| 26,150 | Near resistance (30 Nov high) |
| 25,350 | First support (23 Nov low) |
| 24,950 – 25,050 | **Key swing support** (breakout area of 6–9 Nov) |
| 24,000 – 24,180 | 50/200-DMA cluster: trend support |
| 22,100 – 22,330 | Multi-year floor (triple bottom) |

**Triggers:**
- A daily close above 26,400 confirms a breakout.
- A daily close below 24,950 opens 24,000–24,200.

### 3.2 Positional view (2027)
| Scenario | Probability | Path | Target zone |
|---|---|---|---|
| **Bull: range breakout** | **50%** | Breakout above 26,400 in Q1–Q2 2027, helped by the late-Mar/Apr and late-Jun seasonal windows | 27,500 – 28,500 in 2027. The full range-height projection is ~30,500, but that is a longer-term target |
| Range continues | 30% | 22,200 – 26,400 persists, with the top rejected a third time | Mean-reversion trades |
| Bear: range breakdown | 20% | Weekly close below 22,100 | 20,500 – 21,000 |

**2027 seasonal and time windows to act on:**

| Window | Use | Evidence |
|---|---|---|
| **20 Mar – 5 Apr 2027** (equinox 21 Mar IST, 10–20 sessions after) | **Best long window of the year.** Accumulate on dips in early to mid March | Strong: 84% up, held up out-of-sample |
| 1–9 Mar 2027 | 144 days from the Oct low on 1 Mar. Look for a pre-equinox low | Gann count: weak |
| **21 Jun – mid Jul 2027** (solstice) | Second long window | 89% up over 20 sessions, 6 of 6 out-of-sample |
| 23 Sep – Oct 2027 (equinox) | **Caution / hedge window.** Historically weak | The Sep 2024 top and Oct 2026 low also fell here |
| 22 Dec 2027 solstice | No edge, ignore | |

### 3.3 Upcoming astro calendar (for reference)
Dates are in IST.

| Date | Event |
|---|---|
| 22 Dec 2026 | December solstice (20:53 UTC on 21 Dec) |
| 24 Dec 2026 | Full moon |
| 8 Jan 2027 | New moon |
| 22 Jan 2027 | Full moon |
| 6 Feb 2027 | New moon |
| 21 Feb 2027 | Full moon |
| 8 Mar 2027 | New moon |
| **21 Mar 2027** | **March equinox** |
| 22 Mar 2027 | Full moon |
| 7 Apr 2027 | New moon |
| 21 Apr 2027 | Full moon |
| 6 May 2027 | New moon |
| 20 May 2027 | Full moon |
| 5 Jun 2027 | New moon |
| 19 Jun 2027 | Full moon |
| **21 Jun 2027** | **June solstice** |
| 23 Sep 2027 | September equinox |

The full list, including every Gann projection and anniversary date, is in `results.json` → `calendar`.

---

## 4. Risk notes
- These are statistical tendencies, not certainties. An 84% hit rate over 19 years still means about 3 losing years.
- Some tests were significant by chance. About 20 tests were run, so roughly one "significant" result at p < 0.05 is expected from luck alone. The March and June results survive because they also worked out-of-sample.
- The scenario probabilities are analyst judgment built on the evidence above. They are not a model output.
- Use stops: below 24,950 for swing longs and below 22,100 for positional longs.
- This is research, not personalised investment advice.

---

## 5. Addendum: your "7 fixed dates" framework, tested 2000–2026
*Added 11 Dec 2026, after the reference slides were shared. Data for 2000 to Sep 2007 uses SENSEX scaled to NIFTY levels as a proxy. Live version: `dashboard.html`.*

| Claim from the slides / notes | Test result | Verdict |
|---|---|---|
| The seven dates (Jan 21, Mar 21, May 17, Jun 21, Sep 21, Oct 28, Dec 21) mark turning points | A turning point fell within ±5 sessions of a date **32%** of the time. For random dates it was **31%** (p = 0.39). The biggest move in the following 20 sessions averaged 7.1% after the dates vs 7.2% after random dates | ❌ Not special as turn dates |
| The slide tables, where each date shows a "view" and "what happened" | Generated the same way for random dates, the tables look just as convincing: 46% of dates had a pivot nearby vs 40% for random dates, with average moves of 14.3% vs 13.6%. The VIEW column is chosen after the move is known | ⚠️ Hindsight effect |
| Mar 21: major top or bottom | Mostly **bottoms** (7 bottoms vs 3 tops). Over the next 20 sessions: +2.7% average, up 70% of years. Since 2015: up 83% of years | ✅ Bullish window |
| Jun 21 solstice | +2.4% average, up 78% of years. Since 2015: up 92% of years. 6 bottoms and 0 tops nearby | ✅ Bullish window |
| "28 Oct bottom banta hai" (a bottom forms on 28 Oct) | 7 bottoms vs 4 tops. Best average 20-session return of the seven dates (+3.0%, p = 0.03). Held up after 2015 | ✅ Partly confirmed |
| Sep 21: same as March | Weakest date: −0.7% average, up only 48% of years | ⚠️ Caution date, not a bottom |
| Jan 21: big crashes and turns | When a turn happens it is usually a top (6 vs 2). Since 2013 the 20 sessions after it were negative in 9 of 14 years. January is NIFTY's weakest month (up 37% of years) | ⚠️ Mild bearish tilt |
| May 17–18: very powerful | Mostly bottoms (7 vs 2), up 70% of years. But the 2000–14 direction did not repeat after 2015 | Neutral |
| Dec 21 solstice | +0.5% average, up 65% of years | Neutral |
| March is the biggest month | **Yes, by size of move** (6.2% average absolute move, the highest). Its average return is −0.5%: March moves a lot in both directions | ✅ (volatility) |
| December is the quietest month | Second quietest (3.7%). August is the quietest (3.4%) | ✅ roughly |
| Years ending in 9, 0, 1 repeat patterns | Each digit has only 2–3 years of data, too few to test | Untestable |
| Monthly RSI 60 bull phases / RSI range shift | The phases match the slides as a description of the market. Used as **timing rules** they underperformed buy-and-hold: monthly RSI ≥ 60 made 4.9% a year and the weekly range-shift rule 6.9%, vs 11.0% for buy-and-hold over 2000–26 | Use for regime and levels, not exits |
| Correction classes | Matches the slide numbers exactly (e.g. 2024–25: monthly RSI 83.2 → 53.2). **2026 falls in the "reversal" class** (lowest monthly RSI 43.5), like 2010–11 and 2015–16. Over the 12 months after a reversal-class low, NIFTY averaged +26% and was higher 77% of the time | Supports a medium-term bullish view |
| New and full moon affect the mood | No measurable effect (Section 2.3) | ❌ |

**Key levels from the framework (as of 11 Dec 2026):**
- A **month-end close ≥ 26,141** would put monthly RSI back above 60. By the slides' rule, that starts a new bull phase. The current monthly reading is 57.8.
- Weekly RSI is 64 and in a bullish range shift.
  - A weekly close below 25,332 drops it under 60. That is the first test.
  - A weekly close below 22,527 drops it under 40, which would cancel the bullish range shift.
