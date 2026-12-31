# Market Tracker

A web app that shows the S&P 500 as a heatmap (box size = each company's
share of the index's market value, colour = price gain or loss, grouped by
sector) over 1 day, 1 week, 1, 3 and 6 months, 1, 5 and 10 years, plus a
strategy simulator (lump sum, dollar-cost averaging, buying dips; in RMB,
using past index levels and past exchange rates) and a compound interest
calculator. The repository is public and holds code only; the page built
from real data is shared by a private link.

## Working with the owner

- The owner does not write code. Explain choices in plain English and define
  finance and engineering terms the first time they come up.
- The owner is learning about investing as the app is built. When a test or a
  bug reveals how something works (a share split, a dividend, an exchange
  rate effect), explain it.
- Larger steps follow an approved plan. Commit after each step once the
  tests pass.
- Get an independent Codex review of each step that changes a screen or a
  calculation.

## Not advice

- The heatmap and the simulator show: "Based on past data. Not investment
  advice. Past results do not predict future results."
- The compound interest screen shows its own note instead: it is arithmetic
  on the numbers entered, not a forecast and not advice. It uses no market
  data and shows no market-data date.
- No forecasts, no buy or sell suggestions, no "best strategy" label. Word
  results as what happened in a stated past period.
- State the limits wherever results appear: no taxes, no fees, no inflation,
  waiting cash earns nothing, reference exchange rates, a hypothetical index
  investment, and that long-period heatmaps show only today's index members.

## Data rules

- **No paid or per-use services, no API keys, no new accounts.** If a
  source stops working, report to the owner; a new source is the owner's
  decision.
- **The browser never calls a data service.** `npm run data` (the refresh
  script) downloads, checks and writes a snapshot; the app reads only the
  snapshot.
- **Sources** (each behind its own module in `scripts/sources/`, replaceable;
  terms recorded in `docs/data-sources.md`, re-read when a source changes):
  - Prices and the S&P 500 index: Yahoo Finance chart feed (unofficial; its
    terms do not permit script downloads or passing the data on; accepted by
    the owner on 2026-12-24 for personal, educational use).
  - Weights: State Street's daily SPY holdings file.
  - Company list and sectors: the open `datasets/s-and-p-500-companies` list.
  - RMB per US dollar: Frankfurter version 1 (European Central Bank
    reference rates).
- **Code only in the repository.** Downloaded data, snapshots, built pages
  and screenshots of real figures live in ignored folders (`data/`,
  `dist/`, `snapshots/`) and are **never committed or pushed**. The built
  page goes to one place only: the link-only page named under "Deploy". It
  is never put on GitHub Pages or anywhere open to everyone or to search
  engines, without the owner's decision and a fresh reading of the data
  terms.
- **Takedown:** if a data owner objects to anything in the repository, it is
  removed.
- **Be a polite client:** one request at a time, pauses between requests, a
  generic client name with no personal details, retries with waiting, stop
  after repeated refusals. Refresh at most once per trading day.
- **A snapshot is accepted only if every gate passes** (weights total, no
  duplicate tickers, one completed trading day across sources, missing
  weight under 0.5% with the 50 largest all priced, a sector for every
  company, no future dates). Otherwise keep the last good snapshot and
  report why. The index cross-check is a warning, not a gate.
- **A damaged price download:** for one or two companies, they are shown as
  "no data" with a warning, if every gate still passes; three or more, a date
  in the future inside a damaged answer, or a damaged index download stop the
  refresh and keep the last good snapshot.
- The page always shows the market day of its data and the refresh time.
- A missing price is shown as "no data", never estimated.

## Calculation rules

- All money and return calculations live in `src/calc/`, free of screen
  code, and are the only place such maths is done. Screens never recompute.
- `docs/calculations.md` defines every rule in plain English with a
  hand-worked example, and each example has a matching test. Change the
  document and the test together, never one alone.
- Every strategy runs in one account that starts with the same money; value
  = index holding in RMB + unspent RMB cash; the yearly rate is the growth
  rate of the whole account.
- A strategy may only use prices known before it acts: a signal at one close
  is acted on at the next trading day's close.
- Heatmap changes are price changes adjusted for share splits, dividends not
  counted. The simulator uses the index with dividends reinvested by default
  and labels which index is in use.
- Exchange rates are RMB per US dollar: divide to buy dollars, multiply to
  value in RMB, using the last rate published on or before the day.
- Invalid or out-of-range input gives a clear message, never a number.
- Tests use small invented sample data in `tests/fixtures/`, never
  downloaded data.

## Stack

- TypeScript + React + Vite; Vitest for tests; a linter. Node version in
  `.nvmrc`. Dependency versions pinned exactly.
- Charts: Apache ECharts, only the parts in use. (`d3-hierarchy` with our
  own SVG drawing is the agreed fallback for the heatmap if ECharts cannot
  meet a stated requirement.)
- The app is built as one HTML file with the snapshot inside it, and must
  open offline.

## Commands

- `npm test` — run the tests
- `npm run lint` — check the code for mistakes
- `npm run build` — build the one-file page at `dist/market-tracker.html`
- `npm run data` — refresh the data snapshot (about 20 minutes)

## Release checks

- `npm test`, `npm run lint` and `npm run build` pass, output seen.
- The privacy check, before every push and every republish:
  - commit authors show only the GitHub no-reply address;
  - `git ls-files` lists nothing from `data/`, `dist/` or `snapshots/`,
    no local tool or team folders, and no `.env` file;
  - no personal text (name, email, phone number, home folder path, session
    link, private request text) and no key-like text in the files, the
    commit messages, the history about to be pushed, or the built page;
  - no downloaded data, snapshot, built page or screenshot of real figures
    in the repository.
- The built page opens with the network off; the heatmap and simulator show the past-data note, and the compound screen shows its own note.
- After a data refresh: the script's report is read, warnings are followed
  up, and the market day on the page matches the report.
- The automatic run does not repeat the checks done by hand (the privacy check
  and opening the page offline). The privacy check made when the code was
  pushed stands, because the run changes no file, and the program's own data
  checks and fingerprint check apply. At the next session the lead reads the
  run's status, follows up warnings and checks the page.

## Deploy

- **The page:** republish the claude.ai page "Market Tracker" from
  `dist/market-tracker.html` after every release and every data refresh, and
  confirm the new market day or version shows. Link: added when the page is
  created. The owner alone decides who receives the link.
- **The repository:** `market-tracker` on GitHub, public, code only. GitHub
  Pages stays off. Push after the release checks pass.
- **Automatic run:** a weekly timed run, approved by the owner, may republish
  the page with nobody present. It uploads only the file that `npm run auto`
  hands over after the result PUBLISH, and changes nothing else about the page
  (link, title, sharing).

## Accessibility

- The heatmap never relies on colour alone: the sign and the number are in
  the label, the details, or the list.
- Every company can be found by search and in a sortable list, by keyboard
  and on a phone.
