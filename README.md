# market-tracker

A web app that shows the S&P 500 as a market-size heatmap (box size = market size, colour = gain or loss, grouped by sector) with price performance over 1 day, 1 week, 1 month, 3 months, 6 months, 1 year, 5 years and 10 years, plus a compound-interest and investment-strategy simulator (lump sum, dollar-cost averaging, buying dips; example: 100,000 RMB in the S&P 500 ten years ago) with clear charts.


## What it is

A one-page web app with three screens: the S&P 500 heatmap, a strategy
simulator (what a past lump sum, monthly buying, or buying after dips would
have done, in RMB, using past index levels and past exchange rates), and a
compound interest calculator. The app reads one local data snapshot; the
browser never calls a data service. It is built as a single HTML file that
opens offline.

The look is white, calm and minimal, with a dark theme that follows the device's own setting (no switch, nothing stored). The heatmap has a headline figure (the index's own price-only change), a framed map with a colour key, a details panel, "Largest gains / losses" lists, and a "Search or browse" panel that finds any company by ticker or name and lists all of them in a sortable list. The simulator and compound screens have their settings on top, three large headline figures, one short line of limits, and a chart (the simulator's three main charts are shown one at a time behind a switch), with the long tables and explanations behind closed headings.

## How to run

Use the Node version in `.nvmrc`.

```
npm install
npm run data     # download and check the data, write a local snapshot (about 20 minutes)
npm run build    # build the one-file page at dist/market-tracker.html
```

`npm test` runs the tests and `npm run lint` checks the code.

## Data sources and credit

- Prices and the S&P 500 index: Yahoo Finance chart feed
- Index weights: State Street's daily SPY holdings file
- Company list and sectors: the open `datasets/s-and-p-500-companies` list
- RMB per US dollar: European Central Bank reference rates, via Frankfurter

## Please read

This is for personal, educational use. It shows past data, not investment
advice. It has no affiliation with Yahoo, State Street, S&P or any data
owner. The repository holds code only, with no data files: each person runs
the refresh themselves and must check each source's terms. Yahoo's terms do
not permit automated downloads without permission; see
[docs/data-sources.md](docs/data-sources.md).

If a data owner objects to anything here, open an issue and it will be
removed.
