# Heatmap screen

What it shows: the S&P 500 as a treemap (a picture of nested rectangles). Each company is a box
sized by its share of the index (`share` in the snapshot: the SPY fund weight, rescaled so the
companies add to 100), grouped by sector, coloured green for a gain and red for a loss. The
brighter the colour, the bigger the move. Grey means no data (never a guessed number).

- **Periods:** 1D, 1W, 1M, 3M, 6M, 1Y, 5Y, 10Y. Each button changes the title ("S&P 500 - 1-Day
  Performance") and the colours.
- **Colour scale** (full colour at this move or bigger; `src/heatmap/colors.ts`): 1D 3%, 1W 5%,
  1M 10%, 3M 15%, 6M 20%, 1Y 40%, 5Y 150%, 10Y 400%. A bigger move is shown at the same full colour.
- **Labels** (ticker and signed change) are drawn by the page over the chart, sized to each box and
  left out when they would not fit. Colour is never the only signal: the signed number is also in the
  details panel and the list.
- **Details:** hover or tap a box, a search result or a list row: company, sector, share, and the
  change for all eight periods.
- **Sector zoom:** tap a sector name in the map or use the sector buttons.
- **Search and list:** the search box finds any company by ticker or name; the list shows all
  companies and sorts by weight, change or name. Both work by keyboard and on a phone.
- **Under the map:** what size and colour mean, the market day and refresh time, and that the 5Y and
  10Y views show only today's members of the index.

## How the data gets into the page

`npm run build` embeds `data/snapshot.json` in the one HTML file. If that file does not exist (a
fresh clone), a small invented sample (`tests/fixtures/sample-heatmap.json`) is embedded instead and
the page shows a red "SAMPLE DATA - not real figures" banner. The page never makes a network call.
