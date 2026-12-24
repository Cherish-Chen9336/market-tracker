# Heatmap screen

What it shows: the S&P 500 as a treemap (a picture of nested rectangles). Each company is a box
sized by its share of the index (`share` in the snapshot), grouped by sector, coloured green for a gain and red for a loss. The
brighter the colour, the bigger the move. Grey means no data (never a guessed number).

- **Share, precisely:** `weight` in the snapshot is the percent of the whole SPY fund as published
  (the fund also holds a little cash, so the weights add to a bit under 100). `share` is that weight
  rescaled so the companies add to exactly 100; it is the number the page shows and sorts by. The
  page calls it "Share of the S&P 500 (from SPY fund weights, as of <date>; sums to 100%)" and never
  "the SPY fund weight". It is a stand-in for the official index weight, which is not published freely.
- **Periods:** 1D, 1W, 1M, 3M, 6M, 1Y, 5Y, 10Y. Each button changes the title ("S&P 500 - 1-Day
  Performance") and the colours.
- **Colour scale** (full colour at this move or bigger; `src/heatmap/colors.ts`): 1D 3%, 1W 5%,
  1M 10%, 3M 15%, 6M 20%, 1Y 40%, 5Y 150%, 10Y 400%. A bigger move is shown at the same full colour.
- **Labels** (ticker and signed change) are drawn by the page over the chart, sized to each box and
  left out when they would not fit (the words "no data" are wider than a number, so a small box that fits a number may hide them). Colour is never the only signal: the signed number is also in the
  details panel and the list. A move too small to show at two decimals reads "+<0.01%" or "-<0.01%";
  "0.00%" means exactly zero.
- **Layout (redesign R2):** one toolbar (the eight periods as a joined strip, a "Sector" drop-down,
  a search box), then the line "US market close · <day> · not live" with, in grey, "<period> price
  change, from <start day> · box size = share of the index" and a seven-step colour key with its
  numbers (drawn with the map's own colour function, so key and map agree), then the map (as tall as
  the window allows on a laptop, 480 pixels on a phone), then one details row. The list of all
  companies and the long explanations sit behind two closed headings ("All companies (503)",
  "Learn more: how to read this map"). Sector names in the map carry a small "›" (they open the sector).
  The map's own name for screen readers is the old title ("S&P 500 - 1-Day Performance").
- **Details:** hover or tap a box, a search result or a list row: company, sector, share, and the
  change for all eight periods (one row of eight headed cells; two tables of four on a phone, so the
  page never scrolls sideways). The map's height leaves room for the details row's real height (it
  can wrap taller) and for whatever sits above the map, measured again whenever those change, with a
  430-pixel floor on a laptop and a fixed 480 on a phone. Picking a company (search, list, keyboard, tap) always wins over an
  earlier hover; hovering only shows details while nothing is picked.
- **Sector captions** sit in an 18-pixel band at the top of each sector (reserved by the chart on the
  sector itself, so company boxes never start under a caption). On narrow screens a long name is
  cut with "..." to the sector's width; the full name is on the sector button.
- **Sector zoom:** tap a sector name in the map or use the Sector drop-down.
- **Search and list:** the search box finds any company by ticker or name; the list shows all
  companies and sorts by its column headings (Company, Share, Change). Both work by keyboard and on a phone.
  The result list closes on Escape or when focus or a press leaves the search area; Enter picks the
  first match only while the list is open; picking a result returns focus to the box. A polite status
  line announces "N companies found." or "No companies found." while typing. On a phone the list shows
  each company's full name, small, under its ticker. Where the eight period buttons cannot fit one row
  (under 360 px) they form two even rows of four. Search and drop-down borders are at least 3 to 1
  against the page and white.
- **Sources:** the sources line at the bottom names the four data sources, including the companies list "from Wikipedia" (credit required by its licence).
- **Under the map:** the advice note, and whenever 5Y or 10Y is selected a one-line caption that those
  views show only today's members of the index (also at the top of the opened list). What size and
  colour mean, the market day and refresh time, and the full members sentence are in "Learn more".

## How the data gets into the page

`npm run build` embeds `data/snapshot.json` in the one HTML file (as JSON in which every `<` and the
line separators U+2028/U+2029 are written as one unicode escape each, so the data can never close the
script tag; `scripts/embed.ts`). If that file does not exist (a
fresh clone), a small invented sample (`tests/fixtures/sample-heatmap.json`) is embedded instead and
the page shows a red "SAMPLE DATA - not real figures" banner. The page never makes a network call.
