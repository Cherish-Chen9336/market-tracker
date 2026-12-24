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

- Keep `high` = the highest signal-index close since the start day (the start
  day's own close is the first high) and `k` = the number of dip levels
  already triggered since `high` was last set (0 at the start).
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

**E9.** One test per row of the table.
