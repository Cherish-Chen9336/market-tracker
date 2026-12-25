# Calculation rules, with worked examples

This document defines every calculation in the app in plain English. Each
rule has a hand-worked example (inputs, steps, expected result). Each example
has a matching test in `tests/` (the test name starts with the example's
number, for example "E3a"). The code is in `src/calc/`. **Change this document
and the test together, never one alone.**

Terms used:

- **Trading day**: a day the US market was open and has a published close.
  The data is a list of trading days; a weekend or holiday is simply absent.
- **Close**: the index level at the end of a trading day.
- **Index level**: the S&P 500 number, in US dollars per "unit" of the index.
  Buying "units" of the index is a hypothetical investment in the index
  itself, not in a fund.
- **RMB per USD** (the exchange rate, "rate"): how many Chinese yuan one US
  dollar costs. 7.0 means 1 USD = 7.0 RMB.
- **Account**: the single pot of money a strategy uses. At every date,
  account value = value of the index holding in RMB + RMB cash not yet
  invested.

## 0. General conventions

- Dates are `YYYY-MM-DD`. A date that does not exist (for example
  `2022-02-30`) is an error.
- **Money is in RMB** unless called USD. Purchase amounts are whole cents
  (0.01 RMB). Reported values are rounded to 8 decimal places to remove
  computer arithmetic dust, so that "exactly 100,000" really prints as exactly
  100,000. Where the computer's own number spacing is already 0.00000001 or
  wider (from about 67 million up), there is no dust below that spacing, so the
  value is left exactly as it is (rounding there could change a value that is
  already whole cents). Screens round for display; the calculation code does not round
  more.
- **Rate on a day** = the last published rate on or before that day. If no
  rate exists on or before a trading day, that is an error (never a guess).
- **Bad input is an error with a clear message, never a number.** See section 9.
- **Years** (for the yearly rate) = calendar days between the start day and
  the last day, divided by 365. (A 365-day period is exactly one year; the
  difference to 365.25 is 0.07 percent of the length and is accepted for
  simplicity.)

## 1. Start day

The user gives a start date. The **start day** is the first trading day on or
after it. If the start date is before the first day of the data, or after the
last day of the data, that is an error ("start date outside the data").
Every strategy starts with the same money on the start day and values its
account until the last day of the data.

**E1a.** Data: trading days 2022-01-03 (Mon), 2022-01-04, 2022-01-05, with
2022-01-01 and 2022-01-02 a weekend. Start date 2022-01-01 is before the
data: error. Start date 2022-01-02 is also before the data (first day is
2022-01-03): error. Start date 2022-01-06 is after the last day: error. Start
date 2022-01-03 gives start day 2022-01-03.
**E1b.** Data has trading days Mon 2022-01-03 and Wed 2022-01-05 (Tuesday
missing). Start date Tue 2022-01-04 gives start day 2022-01-05.

## 2. Buying and valuing

A purchase of `M` RMB on a trading day `b` with index close `L_b` and rate
`R_b`:

- US dollars bought = `M / R_b` (divide RMB by the rate).
- Index units bought = (`M / R_b`) / `L_b`.

Value of that purchase in RMB on a later day `t` with close `L_t` and rate
`R_t` = units x `L_t` x `R_t` = `M x (L_t / L_b) x (R_t / R_b)`.
(The code uses the second form, so flat prices give back exactly `M`.)

**Account value on day t** = sum of the values of all purchases made on or
before day `t` + cash left (amount minus all purchases so far).

**E2a. Flat prices, flat rate.** Level 100 and rate 7.0 on every day. Any
purchase of `M` is worth `M x 1 x 1 = M` on every day. So every strategy
ends with exactly the starting amount: **100,000**.

**E2b. Rate moves 7.0 to 7.5, level flat at 100.** Amount 700 RMB, lump sum
on day 1 (rate 7.0): dollars bought = 700 / 7.0 = **100 USD**. On day 2
(rate 7.5): value = 100 x 7.5 = **750 RMB** (check: 700 x 1 x 7.5/7.0 = 750).
Cash is not a dollar holding, so it does not change with the rate: with the
dips strategy on a flat index, nothing is bought and the account stays
**700 RMB** on both days.

## 3. Final value, gain, yearly rate, deepest fall

For one strategy on the last data day:

- **Final value** = account value on the last day.
- **Gain** = final value - starting amount.
- **Yearly rate of return** = `(final / start) ^ (1 / years) - 1`, where
  years is defined in section 0. If years is 0 (start day is the last day) the
  yearly rate is not defined and the result carries no yearly rate (`null`),
  not zero. The rate is rounded to 8 decimals like the other results (whole
  numbers, however large, are returned as they are, so a huge finite rate never
  overflows to infinity; a lump
  sum that grows 10% a year gives exactly 0.1).
- **Deepest fall** = the largest drop of the whole account's daily RMB value
  from an earlier high: for each day, `(highest value so far - value) /
  highest value so far`; the deepest fall is the biggest of these (0 if the
  account never fell). The starting amount counts as the first high.
- **Cash left** = starting amount - all purchases.
- **Invested** = sum of all purchases.
- **US-dollar figure** = final value / rate on the last day.
- **Fixed-exchange-rate result** = the result if the rate had stayed at its
  start-day value: every purchase and the final valuation use the start-day
  rate. Result = cash + sum of `M x L_last / L_b`.
- **Exchange-rate effect** = final value - fixed-exchange-rate result.

**E3a. Yearly rate.** Rows: 2021-01-04 (level 100, rate 7), 2022-01-04
(level 110, rate 7), 2023-01-04 (level 121, rate 7). Lump sum of 100,000 on
2021-01-04: units are worth 100,000 x 121/100 = **121,000** at the end. Days
from 2021-01-04 to 2023-01-04 = 730, so years = 730/365 = 2. Yearly rate =
(121,000/100,000)^(1/2) - 1 = 1.1 - 1 = **0.10 (10%)**. Gain **21,000**.
**E3b. Deepest fall.** Levels 100, 120, 90, 110 (rate 7 throughout), lump sum
100,000 on the first day: values 100,000, 120,000, 90,000, 110,000. Highest
so far on the third day is 120,000, so the fall is (120,000-90,000)/120,000 =
**0.25 (25%)**. The last day's value 110,000 is below the high but the fall
measured there (8.33%) is smaller; the deepest is 25%.
**E3c. Exchange-rate parts.** Two days: day 1 level 100 rate 7.0, day 2 level
110 rate 7.5. Lump sum 100,000. Final value = 100,000 x 1.1 x 7.5/7.0 =
**117,857.142857...**. US-dollar figure = 117,857.142857 / 7.5 =
**15,714.285714...** (check: 100,000/7 = 14,285.71 USD bought, x 1.1). Fixed
exchange rate result = 100,000 x 1.1 = **110,000**. Exchange-rate effect =
117,857.142857 - 110,000 = **7,857.142857...**.
**E3d. Start day is the last day.** One data row. Lump sum buys on it;
final value 100,000; yearly rate `null`; deepest fall 0.

## 4. Lump sum

All the money is spent on the start day at that day's close and rate. One
purchase.

**E4.** Rows as E3a: one purchase on 2021-01-04: 100,000 RMB at rate 7, level
100.

## 5. Dollar-cost averaging (monthly purchases)

Equal monthly purchases. The user may choose a **window** of 12 or 36 months
(any whole number of months >= 1 is accepted), or the whole period (default).

**Purchase dates.** Let `d` be the day of the month of the user's start date.
For month number `k = 0, 1, 2, ...` after the start month:

- Target date: day `d` of that month. For `k = 0` this is the start day.
- If the month (inside the data) has **no trading rows at all**, it has no
  purchase, whatever `d` is; this is checked before any other rule below, so
  the next-trading-day rule never moves a purchase out of an empty month. This
  includes the **start month** (`k = 0`). Reconciling with section 1: the start
  *day* still moves to the next trading day (so lump sum and the other
  strategies start there), but DCA first asks whether the calendar month of
  the start *date* has any rows (before or after the start date). If it has
  none, month 0 has no purchase (skipped in the whole period; "window exceeds
  data" with a fixed window). If it has rows, all of them before the start date
  (a rollover), the purchase is on the start day in the next month, as before.
- If the month has no day `d` (for example day 31 in a 30-day month, or day
  29-31 in February), the purchase happens on **the last trading day of that
  month** (on or before the month's last calendar day).
- If the data ends inside that month, the data's last day counts as the
  month's last trading day (the data cannot say more).
- Otherwise the purchase happens on the **first trading day on or after the
  target date** (this may fall in the next month; the dates stay in order).

**Number of purchases `N`.**
- With a window of `W` months: `N = W`, purchases `k = 0 ... W-1`. If any of
  these dates is after the last day of the data, that is an error ("the data
  ends before the window does"), not a quietly smaller number. If the data goes
  on after the window, the money stays in the index until the last day.
- With the whole period: `N` = the number of purchases `k = 0, 1, 2...` whose
  purchase date is on or before the last day of the data. Scanning continues
  through the last month of the data. A month inside the data that has no
  trading rows at all (so no "last trading day of the month" exists) is
  skipped: it gets no purchase and does not end the scan. Only a month that
  starts after the last data day ends it. (With a fixed window, such a missing
  month is an error, "window exceeds data", never a quietly smaller number.)

**Amounts.** Work in cents. Each purchase is `floor(total cents / N)` cents;
the **last purchase takes the remainder**, so the purchases add up to the
total exactly.

**E5a. Start on the 31st.** Weekday-only data (no holidays) from Mon
2022-01-31 to Fri 2022-04-29, flat level and rate. Day `d` = 31. Whole period.
- k=0: 2022-01-31 (Mon), a trading day.
- k=1: February has no day 31: last trading day of February = Mon 2022-02-28.
- k=2: 2022-03-31 (Thu).
- k=3: April has no day 31: last trading day of April. 2022-04-30 is a
  Saturday, so Fri **2022-04-29**.
- k=4: 2022-05-31 is after the last data day: not counted.
So N = 4, each purchase 25,000.00, on those four dates.
**E5d. A month with no rows inside the data.** Rows only on 2022-01-31,
2022-03-31 and 2022-04-29 (none in February), flat level, whole period, amount
100,000. k=0: 2022-01-31. k=1: February has no rows: skipped. k=2: 2022-03-31.
k=3: April has no day 31, last trading day 2022-04-29. k=4: May starts after
the data: stop. N = 3: 33,333.33, 33,333.33 and **33,333.34** on those dates.
**E5b. Holiday on the purchase day, window ends before the data does,
remainder.** Weekday data from Tue 2022-03-15 to Thu 2022-06-30 with 2022-04-15
(Fri) a market holiday. Level is 100 from the start, 110 from 2022-04-18, 120
from 2022-05-16; rate 7 throughout. Window 3 months, amount 100,000.
- d = 15. k=0: 2022-03-15 (Tue). k=1: target 2022-04-15 is a holiday; first
  trading day on or after is Mon **2022-04-18**. k=2: target 2022-05-15 is a
  Sunday; Mon **2022-05-16**.
- Remainder: 10,000,000 cents / 3 = 3,333,333 cents (33,333.33 RMB) each,
  remainder 1 cent: purchases are 33,333.33, 33,333.33 and **33,333.34**.
- The data goes on to 2022-06-30; purchases stop after the window.
- Final value on 2022-06-30 (level 120):
  33,333.33 x 120/100 = 39,999.996;
  33,333.33 x 120/110 = 36,363.632727...;
  33,333.34 x 120/120 = 33,333.34.
  Total **109,696.968727...** Cash left 0.
**E5e. Empty February, target day 15.** Rows only on 2022-01-15 and
2022-03-15, flat level, whole period, amount 100,000. k=0: 2022-01-15. k=1:
February has no rows: skipped (not moved to 2022-03-15). k=2: 2022-03-15. N = 2:
50,000.00 on each date (March 15 is bought once, not twice).
**E5f. Same data, window 2 months.** Purchase 2 would fall in February, which
has no rows: error "window exceeds data".
**E5g. Empty start month.** Rows only on 2022-01-15 and 2022-03-15, flat level,
start date 2022-02-15 (start day 2022-03-15), whole period, amount 100,000.
k=0: February has no rows: skipped. k=1: 2022-03-15. N = 1: 100,000.00 on
2022-03-15 (not two purchases of 50,000 on that date).
**E5h. Same data, window 1 month.** Purchase 1 is in the empty February: error
"window exceeds data".
**E5i. Rollover stays.** Rows only on 2022-01-10 and 2022-02-15, start date
2022-01-20 (start day 2022-02-15), window 1: January has rows (before the
start date), so the purchase is on 2022-02-15.
**E4b. Large amount.** Lump sum of 30,000,000,000,000.04 RMB on flat prices
and rate: final value is exactly 30,000,000,000,000.04, gain 0 (rounding to 8
decimals is skipped at that size).
**E5c. Window longer than the data.** The data of E5a (about 3 months)
with a window of 12: error "window exceeds data".

## 6. Buying dips

The money is split into `P` equal parts (default 4), in cents, the last part
taking any remainder (as in section 5). The dip size is `X` (default 10%).

**The signal** uses the price-only index (the user's choice of "dividends
reinvested" or "price only" affects valuation only, not this signal). It is
checked at each close starting with the day after the start day:

- Keep `high` = the highest signal-index close so far, counted from the start
  day up to the day being checked (the start day's own close is the first
  high; a later close is never used) and `k` = the number of dip levels
  already triggered since `high` was last set (0 at the start). The order on
  each day: first compare today's close with the highest EARLIER close in the
  window (all closes from the start day to yesterday; the Simple headline uses all
  closes from its start through yesterday, and the Simple comparison preset uses the screen's high setting). A strictly higher close sets a new high and shows a 0%
  fall; otherwise the levels below are checked against that earlier high.
- While some parts are still unspent and the close is **at or below**
  `high x (1 - (k+1) x X)`: that is a signal for one more part; add 1 to `k`.
  (A fall through several levels in one day therefore gives several signals
  on that day.)
- If the close is **above** `high`, it is a new high: `high` = close and
  `k` = 0 (the levels start again from X, for the parts still unspent).
  A rebound that stays at or below the old high changes nothing.

**The purchase** for each signal happens at the **next trading day's close**
(and that day's rate), one part per signal. A signal on the last day buys
nothing. Money not bought stays as cash (and is reported as "cash left").
Comparisons allow a relative tolerance of 1e-9 of the threshold, so that a
close that equals a threshold exactly counts, even though computers store
0.9 x 100 slightly inexactly. The tolerance applies only to the close comparison, not to the stop test. A
threshold at or below zero (for example the
4th level of a 25% dip, or the 2nd level of a 50% dip) can never be reached
and is ignored: it never gives a signal, whatever the close.

All examples: P = 4, X = 10%, amount 100,000 (part = 25,000), rate 7.0 flat,
days consecutive trading days D0, D1, D2...; level (for valuation) equals
price index.

**E6a. Exactly one purchase.** Closes 100, 89, 90, 81, 85.
D0 high = 100. D1 89 <= 100 x 0.9 = 90: signal 1 (k=1). D2 90 is not at or
below 100 x 0.8 = 80, nothing. D3 81 is not at or below 80: nothing (the
rebound to 90 did not re-arm anything). D4 85: nothing. One purchase: bought
at D2's close (level 90), 25,000 RMB. Final value (D4, level 85) =
25,000 x 85/90 = 23,611.111111 plus cash 75,000 = **98,611.111111...**
**E6b. A fall through two levels at once.** Closes 100, 79, 90, 81, 85.
D1 79 <= 90 and 79 <= 80: the 79 close crosses both the 90 and the 80 levels,
so two signals at once (k=2). D2 90, D3 81 (not <= 70), D4: nothing. Two parts
are spent, both at the next close (D2, level 90), 25,000 each. Final (level
85) = 50,000 x 85/90 = 47,222.222222 + cash 50,000 = **97,222.222222...**
**E6i. Tiny positive threshold.** Parts 1, dip 0.9999999995, closes 100,
0.00000001, 0.00000001. The threshold is 100 x 0.0000000005 = 5e-8, above zero,
so it is reachable: D1 (1e-8) is below it, one signal, bought at D2.
**E6h. Zero threshold.** Dip 50%, closes 100, 0.00000005, 0.00000005. D1 is at
or below the 50 level: one signal. The next level is 100 x (1 - 2 x 0.5) = 0,
which is ignored (no tolerance can make it reachable). One purchase of 25,000
at D2.
**E6c. At or below 90, then at or below 80.** Closes 100, 90, 85, 80, 95.
D1 90 <= 90 (exactly at the threshold counts): signal 1, bought D2 close
(level 85). D2 85 > 80: nothing. D3 80 <= 80: signal 2, bought D4 close
(level 95). Final (D4, level 95) = 25,000 x 95/85 + 25,000 x 95/95 + cash
50,000 = 27,941.176471 + 25,000 + 50,000 = **102,941.176471...**
**E6d. A new high re-arms the levels.** Closes 100, 90, 110, 98, 97, 100.
D1 90 <= 90: signal 1 (k=1), bought D2 close (level 110). D2 110 > 100: new
high 110, k=0. D3 98 <= 110 x 0.9 = 99: signal (k=1), bought D4 close (level
97). (Without re-arming the next level would be 100 x 0.8 = 80 and nothing
would have happened.) D4 97 is not <= 110 x 0.8 = 88; D5 100: nothing. Final
(D5, level 100) = 25,000 x 100/110 + 25,000 x 100/97 + cash 50,000 =
22,727.2727 + 25,773.1959 + 50,000 = **98,500.4686...**
**E6e. A signal on the last day buys nothing.** Closes 100, 95, 90 (D2 is the
last day). D2 90 <= 90: a signal, but there is no next day. No purchases;
final value 100,000, cash left 100,000.
**E6f. The signal uses the price-only index.** Valuation levels (dividends
reinvested) 100, 100, 100 but price-only closes 100, 85, 85: the signal fires
on D1 from the price index, and the purchase at D2 at the valuation level
100. Result: one purchase of 25,000 at level 100.
**E6g. All parts spent.** With P = 1, X = 10%, closes 100, 90, 80, 70: signal
on D1; the only part is bought at D2 (level 80); later falls buy nothing more.
One purchase of 100,000.

## 7. Invariants (every strategy, every time)

1. Holdings value + cash on the last day = the reported final value.
2. The purchases listed add up to the invested amount, and invested + cash
   left = the starting amount (to the cent).
3. The first ledger row is the start day and its value equals the starting
   amount.

**E7.** Checked on lump sum, DCA (whole period and window) and dips with the
data of E5b and E6d: tests assert 1-3 for each.

## 8. Compound interest calculator

Inputs: start amount `S` (>= 0), monthly addition `A` (>= 0), yearly rate `y`
(any number greater than -100%, a negative rate is allowed), number of years
(>= 0, a whole number of months, so `years x 12` is a whole number `n`).

Monthly rate `r = y / 12` (a yearly rate compounded monthly). Each month: first
interest is added to the balance, then the addition is made at the **end of
the month**: `balance(m) = balance(m-1) x (1 + r) + A`, with
`balance(0) = S`. Money paid in after `m` months = `S + A x m`; interest earned
= balance - paid in.

**E8a.** S = 1,000, A = 100, y = 12% (r = 1%), 3 months:
m1: 1,000 x 1.01 + 100 = **1,110**;
m2: 1,110 x 1.01 + 100 = 1,121.1 + 100 = **1,221.10**;
m3: 1,221.10 x 1.01 + 100 = 1,233.311 + 100 = **1,333.311**.
Paid in = 1,300; interest = **33.311**.
**E8b. Zero rate.** S = 1,000, A = 100, y = 0, 2 years (24 months): balance
= 1,000 + 24 x 100 = **3,400**; interest 0.
**E8c. Negative rate.** S = 1,000, A = 0, y = -12% (r = -1%), 2 months:
1,000 x 0.99 = 990; 990 x 0.99 = **980.10**.
**E8d. Zero years.** Balance = S, paid in = S.
**E8e. Start amount 0, additions only.** S = 0, A = 100, y = 0, 12 months:
balance 1,200.

## 9. Errors (a clear message, never a number)

| Situation | Error code |
|---|---|
| Start date outside the data (section 1), or not a real date | `start-outside-data` / `invalid-input` |
| Window longer than the data (E5c) | `window-exceeds-data` |
| A trading day without any rate on or before it | `missing-rate` |
| Data not in date order, a repeated date, a level or rate that is not a positive number | `bad-data` |
| Amount not a positive number; dip parts not a whole number >= 1; dip size not strictly between 0 and 1; window not a whole number >= 1 | `invalid-input` |
| Compound interest: negative start amount, negative addition, yearly rate <= -100%, years negative or not a whole number of months, any non-finite number | `invalid-input` |
| No data at all | `bad-data` |
| Tiered dips: no tiers or more than 8; a fall of 0% or of 100% or more; falls not increasing; a share that is not a whole number of 1 or more; shares not adding to 100; start-day percent not a whole number from 0 to 100; dip money above zero but under 1 RMB (section 10) | `invalid-input` |

**E9.** One test per row of the table.

## 10. Tiered dips

A **tier** is one rung of a ladder: a fall below the high (for example 15%)
plus the share of the dip money bought when the price gets there. The Simple
plan of section 6 is a separate setting and stays exactly as section 6 says;
this section adds the Tiers plan. Everything here describes what a rule does
with past prices. It is not advice and not a forecast.

### Settings

| Setting | Meaning | Default |
|---|---|---|
| Tier list | 1 to 8 tiers. Each has a **fall** (above 0% and below 100%, each larger than the one before) and a **share** (a whole number of percent, 1 or more). The shares add up to exactly 100. | 5 / 10 / 15 / 20 / 30, 20% each ("Equal") |
| Bought on the start day | A whole percent from 0 to 100 of the money, bought at once at the start day's close. The rest is the **dip money**. | 0% |
| After a new high | **Buy again**: every tier may buy again from whatever dip money is left. **Buy once**: each tier buys at most once in the whole run. | Buy again |
| The high | **Since the start**: the highest close so far, counted from the start day up to today (never a later close). **Last 252 trading days**: the highest close so far among today and up to 251 earlier closes, never before the start day. | Since the start |

A second ready-made list, **Growing**, has the same falls and shares
10 / 15 / 20 / 25 / 30%.

### The rule, step by step

1. **Start day.** Buy "bought on the start day" percent of the money at the
   start day's close: total cents x percent / 100, rounded down to a cent (0%
   buys nothing). The rest is the dip money. Cut the dip money into **100
   equal parts** of whole cents; the 100th part takes the remainder (the
   rule of section 5). Parts are handed out in order, 1 to 100. A tier with
   a share of 20% takes 20 parts.
2. **Each later close**, on the price-only index (as in section 6):
   - **Earlier high** = the highest close so far, that is the highest of the
     earlier closes in the window (never a later one): all
     closes from the start day to yesterday; or, with the 252-day setting,
     the up-to-251 closes before today, never before the start day.
   - **New-high day**: today's close is strictly above the earlier high (a
     tie is not a new high). No signal today; the fall of the day is 0%. With
     "buy again", every tier becomes available again. With "buy once",
     nothing changes. Purchases already scheduled for today still happen.
   - **Otherwise** go through the tiers from the smallest fall to the
     largest, skipping tiers that are not available. An available tier
     **signals** if today's close is at or below earlier high x (1 - fall).
     It then becomes unavailable (until the next new-high day; for good with
     "buy once") and takes the next parts in order: as many as its share, or
     as many as are left. Stop at the first available tier that is not
     reached. The comparison uses the tolerance of section 6 (close <=
     threshold x (1 + one billionth)), so a close exactly on a tier counts.
3. **Purchase.** A signal that took at least one part buys at the **next
   trading day's close**, at that day's rate: one purchase per tier signal.
   The cash leaves the account on the purchase day, not the signal day.
   Several tiers reached on one day give several purchases on the next day.
4. **Every signal is recorded** with one of four outcomes: "bought" (the
   full share), "bought, part of the share" (fewer parts were left), "no
   money left" (no parts left), "data ended" (a signal on the last day: there
   is no next close, nothing is bought, whether or not money was left).
5. **Unspent money** stays as cash in the account and is reported.

**The Simple plan through the same loop.** The Simple plan is this loop with
the dip money cut into `P` parts instead of 100, one tier at each of X, 2X,
... up to `P` levels (a level whose threshold is zero or below is left out),
one part per tier, "buy again", "since the start", 0% on the start day. It
keeps its own cut into `P` parts: 100.04 RMB in 4 parts is 25.01 each (the cents
split directly), where a cut into 100 parts first would give 25.00, 25.00,
25.00, 25.04. The code keeps the
original function for the Simple plan and tests that the shared loop
reproduces it purchase by purchase (E10k).

**What is known when.** The plan looks once per trading day, after the close.
Each day's close is compared with the highest EARLIER close in the selected
window (since the start, or the last 252 trading days: today plus at most 251
earlier closes, never before the start day), so it never uses a later price.
A strictly higher close sets a new high and shows a 0% fall. If dip money remains and there is another trading day, the signal fixes the
RMB amount that evening. At the next trading close, the selected index level
and that day's exchange rate determine how many units it buys.
Invented numbers: suppose 5% is the first available tier, dip money remains, and
tomorrow is another trading day. Closes 100, 96, 92, 97, 88; the highest close so far is 100
on each of those days. On the 3rd day (92) the 5% level (95) is reached: the
amount is fixed that evening and the purchase is made at the next close, 97.
Touching 94 during a day and closing at 97 gives no 5% signal, because only
closes are compared. The page has one price per day, so it does not show what
a buyer watching prices during the day, or buying at the next morning's
opening price, would have got; a real fund purchase could also get a different
price from the next close.

**Fall from the high.** For charts, the same earlier-high rule gives the fall
on each day: (earlier high - close) / earlier high, and 0 on the start day
and on new-high days.

**Average cash share** (every strategy's result): the average, over every
trading day from the start day to the last day (both included), of cash
divided by account value at that day's close, after that day's purchases.

### Edge cases, decided

- A fall through several tiers in one day: all of them signal that day.
- A rebound before the purchase: the purchase still happens at the next
  close, even if that close is a new high. The rule never cancels.
- A rebound that stays below the high changes nothing; a tier does not
  signal twice in the same fall.
- With the 252-day high, after about a year the old peak leaves the window
  and the earlier high comes down without a new high. Falls are then
  measured from the lower figure; tiers do not become available again just
  because of that.
- A tier never reached: with "buy once" its share is cash for the whole run;
  with "buy again" other tiers may spend it.
- 100% on the start day: no dip money, no tier ever buys; the same as lump
  sum. Allowed, not an error.
- Dip money above zero but under 1 RMB (a part would be 0 cents): an
  `invalid-input` message.
- Bad settings: a message, never a number (section 9).

All examples: amount 100,000, rate 7.0 flat, consecutive trading days D0, D1,
D2 ...; valuation level = price level. "Final" is the value on the last day.

**E10a. Five tiers, equal.** Closes 100, 94, 96, 89, 84, 79, 69, 75. Tiers
5/10/15/20/30, 20% each (a part is 1,000; a tier takes 20,000). Signals on D1
(94 <= 95), D3 (89 <= 90), D4 (84 <= 85), D5 (79 <= 80), D6 (69 <= 70);
purchases of 20,000 at 96 (D2), 84, 79, 69, 75. Final (level 75) = 15,625 +
17,857.142857 + 18,987.341772 + 21,739.130435 + 20,000 = **94,208.615064**.
**E10b. Growing shares** 10/15/20/25/30, same closes: purchases of 10,000,
15,000, 20,000, 25,000, 30,000: 7,812.5 + 13,392.857143 + 18,987.341772 +
27,173.913043 + 30,000 = **97,366.611958**.
**E10c. Three tiers in one day.** Closes 100, 84, 90, 95. D1 reaches 95, 90
and 85 but not 80: three purchases of 20,000 at D2 (90). Final = 60,000 x
95/90 + 40,000 cash = **103,333.333333**. Average cash share = (1 + 1 + 0.4 +
40,000/103,333.333333) / 4 = **0.696774**.
**E10d. Buy again against buy once.** Closes 100, 95, 101, 95, 90, 100. D1:
the 5% tier, bought at 101 (D2). D2: new high 101. D3: 95 <= 95.95.
*Buy again:* the 5% tier signals again, bought at D4 (90); D4: 90 <= 90.9,
the 10% tier, bought at D5 (100). Final = 19,801.980198 + 22,222.222222 +
20,000 + 40,000 = **102,024.202420**. *Buy once:* D3 nothing (the 5% tier is
used); D4 the 10% tier, bought at D5. Final = 19,801.980198 + 20,000 +
60,000 = **99,801.980198**.
**E10e. Reached with no money left.** Tiers 5/10, shares 50/50, buy again.
Closes 100, 95, 101, 95, 90, 95. 50,000 bought at D2 (101), 50,000 at D4
(90); on D4 the 10% tier is reached and finds nothing: recorded "no money
left", no purchase. Final = 47,029.702970 + 52,777.777778 =
**99,807.480748**.
(D1: the 5% tier takes 50 parts, bought at D2. D3: the 5% tier signals again and takes the other 50, bought at D4. D4: 90 <= 101 x 0.9 = 90.9, the 10% tier is reached with nothing left.)
**E10f. Half on the start day.** Closes 100, 94, 96, 110; equal tiers. 50,000
at D0; the 5% tier takes 20% of the 50,000 dip money = 10,000 at D2 (96).
Final = 55,000 + 11,458.333333 + 40,000 = **106,458.333333**.
**E10g. The rolling high.** Tiers 5/10, shares 30/70, buy again, closes 100,
94, 93, 92, 93.5, 88, 90, 99. *Window of 3 days (today and the 2 before):* D1
the 5% tier (30,000 at D2, 93). D3: the 100 has left the window, earlier high
94, no new high, no signal. D4: 93.5 is above 93 and 92: new high, tiers
available again. D5: 88 <= 93.5 x 0.95 = 88.825: the 5% tier again (30,000 at
D6, 90). Final (99) = 31,935.483871 + 33,000 + 40,000 = **104,935.483871**.
*Since the start:* D4 is not a new high; D5 88 <= 90: the 10% tier (70,000 at
D6). Final = 31,935.483871 + 77,000 = **108,935.483871**. (The 3-day window
is a test setting of the code; the screen offers only 252.)
**E10h. Never triggered.** One tier at 40%, closes 100, 95, 90, 70, 80: no
purchase; final **100,000**, cash 100,000, average cash share 1.
**E10i. Rebound before the purchase.** Closes 100, 80, 99, equal tiers: four
tiers signal on D1 and buy 80,000 at D2 (99). Final **100,000**.
**E10j. Part of a share.** Tiers 5/10, shares 60/40, buy again, closes 100,
95, 101, 95, 96: 60,000 at D2; new high; the 5% tier signals again on D3 and
only 40 parts are left: 40,000 at D4, outcome "bought, part of the share".
Final (96) = 60,000 x 96/101 + 40,000 = **97,029.702970**.
**E10k. Same as before.** For the Simple plan, on the data of E6a-E6i and on
odd amounts (101.03 RMB in 4 parts, and 100,000.01 RMB in 3 parts), the shared
loop gives every purchase date and amount, every ledger row and the summary
equal to the original function's (recorded from the unchanged code before the
change: 25.25, 25.25, 25.25, 25.28 and 33,333.33, 33,333.33, 33,333.35). 100%
on the start day equals lump sum on the data of E3a.
**E10n. A later price changes nothing earlier.** Invented closes 100, 96, 92,
97, 88, 85, 90, 80, 84, 95, 110, 70, 75, 72; tiers 5/10/20 with shares
30/30/40, amount 100,000. Take any day D and replace the closes after D with
very different values: first D+1 alone (1,000, or 1, or D's own close), then
all later days (a run far above every earlier close, a crash, an up-and-down
run, a flat run). Then: every signal dated up to and including D is the same
(date, tier, high, close, fall, outcome, purchase date, RMB); every "fall from
the high" figure up to and including D is the same; every account row up to
and including D is the same; the purchases up to and including D+1 have the
same dates and RMB amounts (the price paid and the units bought on D+1 may
differ: they belong to D+1's close). Worked case, D = the 5th day (close 88,
2022-01-07): the signal on the 3rd day (92 <= 95) buys 30,000 RMB at 97 on the
4th day; on D, 88 <= 90 (high 100): the 10% tier signals, 30,000 RMB. The
sixth-day purchase is 30,000 RMB whether that day closes at 85 (bought at 85)
or at 1,000 (bought at 1,000); the signal itself is identical. Run for the
Tiers plan with both highs (the rolling one with a 4-day window, a setting of
the code, so that a peak really leaves the window), buy again and buy once,
and for the Simple plan through both code paths (`buyDips` and
`buyDipsWithSignals`). It guards against one specific mistake (reading a later
close); it is not a proof about everything.
**E10l. Small cases.** A tie with the high is not a new high; a peak leaving
the 252-day window lowers the high without making tiers available; a close
just inside and just outside the tolerance; a signal on the last day, with
and without money left ("data ended" both times, nothing bought); dip money
of 0 (allowed) and of 0.50 RMB (message).
**E10m. Errors.** One test per bad setting in the table of section 9.

## 11. Windows

The simulator can run the same strategies again from many different start days, to show how much the start day moved the
result. Each run is a **window**: a start day and an end day a whole number of years later. Everything here describes what a
rule did with past prices. It is not advice and not a forecast.

### Which windows exist

1. **Start.** A window starts on the first trading day in the data of each calendar month. (The first month of the data
   counts from its first row, even when that row is not the first trading day of the real month; the data cannot tell
   better.) Every window of one run has the same length, `N` years.
2. **Counted only if it fits.** A window is counted only if its start date + `N` years is on or before the last data day.
   The same calendar date `N` years later is used; 29 February becomes 28 February when that year has no 29 February.
3. **End.** A window ends on the last trading day on or before start date + `N` years. That day can be a weekend's
   Friday or a holiday's day before; it is never later than the date.
4. **No window fits** (the data is shorter than `N` years from its first month): the list is empty and the screen says so in
   a plain message, not an empty chart.
5. **Separate periods.** The number of windows of `N` years that fit one after the other without overlapping, counted
   from the first data day: the largest `k` with first data day + `k` x `N` years on or before the last data day. (Ten
   years of data hold two separate five-year periods.) The screen uses it to say how little the many overlapping windows
   add.

### What a window's result is

All three strategies use the **same start and the same end**, the same amount and the same index. A window's result is
**exactly the same strategy run on the data cut off at the window's last day**, starting on the window's first day:

- the high starts afresh at the window's first day (the highest close so far within that window, whether since the start or over
  the last 252 trading days, never looks before it);
- a dip signal on the window's last day buys nothing (outcome "data ended"), as in section 10, even if the next day in
  the full data would have been a purchase day;
- dollar-cost averaging is section 5 run on the cut data, from the window's first trading day (that is the start date it
  uses, so its day of the month is that day's): with the whole period it buys once a month until the last day of the
  window; with the fixed 12 or 36 months it buys exactly that many times, and a window that cannot hold them is an error
  (the screen then shows the message instead of numbers). After the final purchase, the full amount stays invested until the window ends;
- every run must also meet the one-cent rule of section 10 (**E10m**): the amount, in whole cents, must cover the most
  purchases the run can make, which for dollar-cost averaging is its number of monthly purchases in that window, and for
  the Simple dip plan also its number of parts. If any window fails it, the whole set fails with the engine's message and no
  window shows a number;
- the yearly rate, deepest fall and every other figure are those of section 3 for that cut run.

Nothing is looked up from the later data, so a window's result never depends on what happened after its end.

### Summary over the windows

For each strategy: the **lowest**, the **middle** (median: the middle final value when the number of windows is odd, the
mean of the two middle values when it is even) and the **highest** final value, and for dollar-cost averaging and the dip
plan, **in how many windows the strategy ended below lump sum** (its final value strictly lower than lump sum's in that
window; a tie counts as neither below nor above). The count of windows in which buying dips ended **above** lump sum is
given the same way. Lump sum has no "below lump sum" count.

### The other dip plans, same period

The table "The same period with other dip plans" runs nine plans on one period, each its own engine run with the screen's
amount, start day and index: lump sum; monthly buying with the screen's window; the dip plan as set on the screen;
Simple 10% x 4; Equal tiers (5/10/15/20/30, 20% each) buy again; Equal tiers buy once; Growing tiers
(10/15/20/25/30) buy again; Growing tiers buy once; Equal tiers buy once with 50% bought on the start day. The preset rows
use 0% on the start day except the last, and the screen's "the high" setting. A row whose settings cannot be run (for
example an amount too small to cut into 100 parts, or too small to give every purchase one cent: monthly buying needs one
cent per monthly purchase, Simple 10% x 4 needs 4 cents) shows the engine's message instead of numbers. The row "the dip
plan as set on the screen" equals the screen's own result exactly.

**Start date.** Every row is run from the start date **as entered**; each engine moves it to the first trading day
itself (section 1). Monthly buying keeps the entered day of the month (section 5), exactly as the headline does, so the
plans table and the headline show the same purchase days and the same final value even when the entered date falls on a
weekend. (A window, by contrast, starts on a trading day, so its day of the month is that trading day's.)

All examples: amount 100,000, rate 7.0 flat, valuation level = price level, 1-year windows, whole-period monthly buying and
the Equal tiers (buy again, since the start).

**E11a. Three windows.** Rows 2020-01-06 (100), 2021-01-06 (110), 2022-01-06 (121), 2023-01-06 (133.1), one row in each
month shown. The 2020, 2021 and 2022 rows each start a window (their date + 1 year, 2021-01-06, 2022-01-06 and
2023-01-06, is on or before the last data day); the 2023 row cannot (2024-01-06 is after the data). Windows end on
2021-01-06, 2022-01-06 and 2023-01-06. **Lump sum** ends at 110,000 in each: 100,000 x 110/100, 100,000 x 121/110 and
100,000 x 133.1/121, each 1.1 times the money. **Dollar-cost averaging** buys 50,000 on the first and 50,000 on the last
day of each window (the months in between have no rows in the data and are skipped): 50,000 x 110/100 + 50,000 =
**105,000**, and the same 105,000 in the other two. **Buying dips** never sees a fall: **100,000** in each, all of it
cash. Separate periods: the first day + 1 year is 2021-01-06, + 2 years 2022-01-06, + 3 years 2023-01-06, all on or before
the last day, + 4 years is after it: **3**.
**E11b. A signal on the window's last day.** Rows 2020-01-06 (100), 2020-07-01 (110), 2021-01-06 (104), 2021-01-07 (120).
Only the window starting 2020-01-06 fits (2020-07-01 + 1 year is after the last day); it ends on 2021-01-06. There 104 is
5.45% below the high of 110: the 5% tier signals on the window's last day, nothing is bought, and buying dips ends at
**100,000**; lump sum ends at **104,000**. Run on all the data, the same plan would buy 20,000 at 120 on 2021-01-07.
**E11c. Window ends.** (Invented rows.) With weekday-only rows, the window starting on Friday 2022-07-01 would end on
Saturday 2023-07-01, so it ends on Friday **2023-06-30**.
**E11c-1. A 29 February start, with a row on the anniversary.** Invented rows 2020-02-29 (100), 2020-12-01 (105),
2021-02-26 (108), 2021-02-28 (110) and 2021-03-01 (120); the 2020-02-29 and 2021-02-28 rows are weekend days (a Saturday
and a Sunday) that this invented data happens to contain. The anniversary of 29 February 2020 is **28 February** 2021, and
there is a row on that very day, so the window runs 2020-02-29 to **2021-02-28** (the last row on or before the
anniversary); the 1 March row is outside it.
**E11c-2. The same, with no row on the anniversary.** The same rows without 2021-02-28: 2020-02-29 (100), 2020-12-01
(105), 2021-02-26 (108) and 2021-03-01 (120). The anniversary, 28 February 2021, is a Sunday with no row, so the window
ends on the last trading close on or before it, Friday **2021-02-26**, never on the anniversary itself, and the 1 March row
is not part of it.
**E11d. No window.** Two years of data and 5-year windows: no window, the list is empty.
**E11e. The plans table.** Each of the nine rows equals the engine run for that plan on its own; the row for the dip plan
as set equals the screen's own result. **Hand-worked preset example**, with these explicit settings: amount 100,000, rate
7.0 flat, valuation level = price level, whole-period monthly buying, the Simple dip plan as set (4 parts, 10%), the high
since the start, and four rows, 2022-01-03 (100), 2022-01-04 (94), 2022-01-05 (94), 2022-01-06 (100). On 2022-01-04 the
close is 6% below the high of 100: at the 5% tier, not yet at the 10% level. A signal at one close is acted on at the
next trading day's close, so the 5% tier buys on 2022-01-05 at 94. Rows:

- Lump sum: 100,000 x 100/100 = **100,000** (one purchase).
- Monthly buying, whole period: one month, so one purchase on the start day: **100,000**.
- Simple 10% x 4 (and the screen's Simple plan): no fall reached 10%, nothing bought: **100,000**, all of it cash.
- Equal tiers, buy again, and Equal tiers, buy once (0% on the start day): the 5% tier is 20% of 100,000 = 20,000, bought
  at 94: 20,000 x 100/94 + 80,000 cash = **101,276.59574468**, cash left 80,000.
- Growing tiers, again or once: the 5% tier is 10% of 100,000 = 10,000: 10,000 x 100/94 + 90,000 = **100,638.29787234**,
  cash left 90,000.
- Equal tiers, buy once, 50% on the start day: 50,000 bought on the start day (it stays 50,000 at 100); the dip money is
  the other 50,000 and the 5% tier is 20% of that = 10,000 bought at 94: 50,000 + 10,000 x 100/94 + 40,000 cash =
  **100,638.29787234**, cash left 40,000, two purchases.

## 12. The index's own price change (the heatmap headline)

The heatmap's headline shows one figure: how much the S&P 500 index itself moved, on **price only**, over the selected
period. It describes what happened in a stated past period. It is not advice and not a forecast.

**Rule.** Change = (price-only index level on the market day) / (price-only index level on the period's start day) - 1,
shown as a signed percentage. The start day is exactly the one the page already uses for every company's change in that
period (for 1D the trading day before the market day; for the others the trading day on or just before the calendar date
that far back). The price-only level is the index without dividends (the same series the dip signals use), never the
dividends-reinvested level that the simulator values by default, so this figure is not the simulator's return.

**Limits.** Only the percentage is shown, not the level. No dividends, taxes, fees or inflation. If the start day is
missing, or the index has no level (or no positive level) on the start day or on the market day, the page shows "n/a",
never a number. The same applies if the division, or the percentage made from it, is too large to be a finite number (for example a start
level of 1 and a market-day level of 1e307).

**E12.** (Invented numbers.) The price-only level is 7,000.00 on the start day and 7,070.00 on the market day:
7,070 / 7,000 - 1 = 0.01, so the figure is **+1.00%**. With a level of 6,930.00 on the market day the figure is
6,930 / 7,000 - 1 = -0.01, **-1.00%**. With no level on the start day, or no start day: **n/a**.
