# Simulator and compound interest screens

Both screens only show numbers that come from `src/calc/` (rules and worked examples in
`docs/calculations.md`); they never do money maths themselves. Their job is to read the input,
call the engine, and show the answer, or, when the input is wrong, a plain message and no number.

## Simulator (tab "Simulator")

- **Layout:** a settings panel at the left (three groups: Settings, Dollar-cost averaging, Buying dips), the results at the right. Below 700 pixels the panel sits above the results and is folded into one line, "Edit settings · amount · from date", closed at first so the results come first. The phone's own opening or closing is remembered when the screen is turned wide and back; if a field inside has focus when the screen becomes narrow, the panel stays open.
- **First on screen:** the heading (amount, period, index), a grey line saying the results run to the US market close of the last data day, not live, and which index level is used; three figures in one quiet row (each card has the labelled "Final value" as its large figure, then gain or loss and yearly rate, for each strategy, always in the same order, each with its line pattern: solid, dashed, dotted); directly under them a short summary of limits; then one chart without a box (its height follows the window width, also when the phone is turned). When the input is wrong, a plain message replaces the figures and the chart, and the one-line limits, the "Limits" disclosure and "Learn more: how it works" stay.
- **Behind a click:** "Compare all figures" (the ten-row table), "In words", "Tier signals", "Purchases", "Limits" (the nine full sentences; the last is "We price purchases triggered by dip signals at the next trading day's close, and a real fund purchase could get a different price.") and "Learn more: how it works" (the intro and hint sentences, word for word, and a passage "What the plan knows, and when" with a small example: the high shown is the highest close in the selected window through today and never uses a later price; the plan looks once per trading day after the close; if dip money remains and there is another trading day, the signal fixes the RMB amount that evening, and at the next trading close the selected index level and that day's exchange rate determine how many units it buys; the page has one price per day, so it cannot show a buyer watching prices during the day or buying at the next morning's opening price. The Simple and Tiers texts both say "highest close so far").

- **Buying dips, two plans (step 6.2):** the group has a switch, **Tiers** (the plan shown when the simulator opens) and **Simple** (today's rule with its two boxes, dip size and number of parts, unchanged). Tiers: a list of 1 to 8 rows, each a fall (percent below the high) and a share (whole percent of the dip money); default 5/10/15/20/30 at 20% each; buttons "Fill: Equal", "Fill: Growing", "Add a tier" and a remove button on each row; a running total of the shares with a message when it is not 100; "Bought on the start day (%)" (default 0); "After a new high" (Buy again, default, or Buy once); "Highest close so far" ("Since the start", default, or "252 trading days"; short option texts so a narrow select does not clip, with the full meaning in the plan line). One line under the settings says what the plan is (also shown in the results on a phone, where the panel is folded); the full sentences are in "Learn more: how it works". Bad tier entries show the engine's own message (`checkTiers`) and no number. The screen only reads the boxes and calls `buyDipTiers` (or, for Simple, the old `buyDips`).
- **Dip charts and tables (step 6.2):** under the value chart, "Falls from the high so far, and the tiers" (grey line: fall below its high so far from `fallFromHigh`, 0% at the top, a day that sets a new high shows 0%; one dashed line per tier labelled with fall and share; one marker per signal day: filled where a signal on that day led to a purchase at the next trading close, hollow where a signal day led to no purchase; under the chart a text line writes out every tier, "Tiers: 5% → 20% of the dip money, 10% → 20%, ...", and labels that would overlap are hidden on the chart) and "Cash waiting" (the dips account's cash, in steps). Each chart has a text description for screen readers. Behind the disclosure "Tier signals": every signal (date, tier, the high so far, close, fall, outcome, purchase date, amount) in a box the keyboard can scroll. Every "Purchases" table has a last column, the cash left after that single purchase (purchases made on one day each show their own balance, from the calculation code), and sits in a box the keyboard can scroll. The results table has a tenth row, "Average share of the account held as cash". The Simple plan draws the same charts and table from the same signal loop.
- **Other dip plans and other start dates (step 6.3):** two more disclosures, closed at first, whose contents are made only while they are open (so typing is not slowed when they are closed; rules in `docs/calculations.md`, section 11). **"The same period with other dip plans"** is a table of nine rows, always in this order and never sorted or marked: lump sum; monthly buying with the screen's window; buying dips as set on the screen; Simple 10% x 4 parts (its label says which high it uses); Equal tiers, buy again; Equal tiers, buy once; Growing tiers, buy again; Growing tiers, buy once; Equal tiers, buy once, 50% on the start day. Each row is its own engine run (`comparePlans`) on the screen's amount, start date (as entered, so monthly buying runs on the same days as the headline, also when the date is a weekend) and index, with the screen's "the high" (the note under the table says: the preset dip plans start with 0% invested, except the final preset, which starts with 50%, and repeats the short limits line); columns: final value, yearly rate, deepest fall, average share held as cash, cash left, purchases; caption "What each plan did in this one past period. Results depend on the period shown." A row that cannot run (for example too small an amount, or one that cannot give every purchase one cent) shows "Not run:" and the engine's message instead of numbers. **"Other start dates"** runs the screen's settings over every five-year window (one per calendar month for which five years fit, each starting on the first trading day in the data for that month, so the first is the first row of the data; 61 on the real data; the intro names the first start date), all three strategies on the same start and end, each window run on the data cut off at its last day (the high starts afresh; a signal on the last day buys nothing). It shows the caption "These N windows overlap heavily. The data on this page (first to last) contains only M separate five-year periods.", a table (lowest, middle, highest final value per strategy; windows ending below lump sum), one count sentence, "Of these N overlapping five-year windows, buying dips ended above lump sum in K." (the only place the word "overlapping" appears), a line chart of each strategy's final value by start date (same colours and patterns as the main chart), a scrollable table of every window, and notes on the cut-off, the limits and that each row is one start date. If no five-year window fits, a plain message replaces all of it. If any window cannot give every purchase one cent (monthly purchases, or the Simple plan's parts), the message replaces the numbers for the whole set. With exactly one window the wording is singular ("1 five-year window"), says nothing about overlap, and the chart draws a marker on its one point. The two scrollable tables of the plans and the summary are named regions reachable by keyboard. All figures come from `src/calc/windows.ts` and `src/calc/plans.ts`; the screen only shows them.
- **Data:** the `index` and `fx` lists of the embedded snapshot (`src/simulator/model.ts`
  joins them with `alignMarket`). Nothing is downloaded by the page.
- **Inputs:** amount (default 100,000 RMB; plain numbers or thousands grouping such as 1,000.50, never a comma used as a decimal point and no spaces inside; at most 2 decimals and at most 1,000,000,000,000 RMB), start date (default
  ten years before the last data date, never before the first data date; 29 February becomes 28
  February), index (S&P 500 with dividends reinvested by default, or price change only),
  dollar-cost-averaging window (whole period by default, 12 or 36 months), dip size (default 10%) and
  number of parts (default 4, at most 100).
- **Output (all of this is on the screen; some of it behind the disclosures above):** one line chart (ECharts) of each account's RMB value, a small marker on each line where it bought (same-day purchases share one marker with a tooltip; a line with more than 24 purchase dates, in practice dollar-cost averaging, has no markers so that its dashed pattern stays clear, and "Purchases" lists every one), all three
  lines starting at the same amount; a results table (final value, gain, yearly rate, deepest fall,
  money invested, cash left, final value in US dollars, the value if the exchange rate had stayed at its
  start value, and the exchange-rate effect); every purchase per strategy (date, RMB spent, rate, index
  level); one sentence per strategy ("In this period (...), lump sum turned 100,000 RMB into ...").
- **Sources line:** the sources line names the four data sources, including the open companies list "from Wikipedia" (credit required by its licence).
- **Never:** a "best strategy" label, a forecast, a recommendation.
- **Limits shown next to the results:** no taxes, no fees, no inflation, waiting cash earns nothing,
  reference exchange rates, China's yearly foreign-exchange quota not modelled, a hypothetical index
  investment, the past does not predict the future, and (in the "Limits" disclosure) that the dip plans are tested only on the period of data in the page. The heatmap and the simulator show the past-data advice note; the compound calculator shows its own note (arithmetic on the numbers entered, not a forecast, not advice) because it uses no market data. Purchases of 0.00 RMB are never listed: an amount too small to split into purchases of at least 0.01 RMB is refused.
- **Messages instead of numbers:** empty or non-numeric fields, an amount of zero or less or with more
  than two decimals, no start date, a start date outside the data (the message names the data range), a
  dip size of 0% or 100% or more, parts that are not a whole number from 1 to 100, a DCA window longer
  than the data.
- **Good to know:** dollar-cost averaging "over the whole period" buys once a month from the start date
  until the data ends, so exactly ten years gives 121 purchases (both end months count). Buying dips can
  buy several parts on the same day (a deep one-day fall) and may buy nothing; unspent money stays as
  cash and is shown as such.

## Compound interest

- **Inputs:** start amount and monthly addition (RMB), yearly rate in percent (negative allowed, above
  -100%), years (whole months, at most 100 years).
- **Number input is strict:** decimals use a dot; commas are accepted only as thousands groups of exactly
  3 digits (1,000.50 is fine, 7,5 is refused); spaces inside a number are refused. RMB amounts take at most
  2 decimals and at most 1,000,000,000,000 RMB. A bad field gives a message instead of a number.
- **Layout:** the same settings panel and "Edit settings" fold as the simulator; three figures in one row, then the one-line limits (same rate every month, no taxes, fees or inflation, arithmetic on the numbers typed, not a forecast), the chart, and the disclosures "Year by year" and "Learn more: how to read this" (the intro sentence and the four full sentences).
- **Output:** three figures (final balance, money paid in, interest earned, shown as negative when lost),
  one line chart with three separate lines that are not stacked (money paid in, balance, and interest
  earned; with a negative rate the interest line is named "Interest (loss)" and runs below zero), and a
  collapsible "Year by year" table (paid in, interest, balance) with one row per full year plus, when the
  run does not end on a year, a final partial row such as "Year 2 (6 months)".
- **Method:** the rate is divided by 12 and applied monthly; additions are made at the end of each month.
  A result too large to be a number gives a message.
- **Note:** the screen shows its own note in the note bar. The full sentence "This is arithmetic on the
  numbers you typed. It is not a forecast and not advice." is the last item of the list in "Learn more: how
  to read this"; the intro sentence does not repeat it.

## Tests

`tests/simulator.test.tsx` and `tests/compound.test.tsx` use invented data (`tests/fixtures/sim-snapshot.ts`)
and check every displayed number against the engine for three fixed scenarios, with hand-checked
results (flat prices end at exactly 100,000; a doubled price gives 200,000; a tripled
dividends-reinvested level gives 300,000).
