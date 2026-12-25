# Heatmap screen

What it shows: the S&P 500 as a treemap (a picture of nested rectangles). Each company is a box
sized by its share of the index (`share` in the snapshot), grouped by sector, coloured green for a gain and red for a loss. The
brighter the colour, the bigger the move. Grey means no data (never a guessed number). Everything on the
page describes what happened in a stated past period. It is not advice and not a forecast, and the page
says so under the map ("Based on past data. Not investment advice. Past results do not predict future results.").

## What is on the screen, top to bottom

1. **Headline.** The title "S&P 500", then one large figure: how much the index itself moved over the
   selected period, with the words "price only". "Price only" means the index without dividends (the
   money companies pay out to shareholders); it is the plain index level, not the dividends-reinvested
   level the simulator uses by default. The rule is in `docs/calculations.md`, section 12 (change = the
   index level on the market day divided by its level on the period's start day, minus 1; "n/a" and never
   a number when a level is missing). The start day is the same one every company's change uses.
2. **Date line.** "US market close · <weekday and date> · not live", then a grey line "<period> price
   change, from <start day>". The page is never live: it shows the close of one trading day (the
   "market day") from a file refreshed once a day. The top bar also gives the refresh time. If the
   market day is four or more calendar days (counted in New York) before today, a small pill says
   "This file may be out of date." (three days is a normal weekend, so it does not trigger).
3. **Toolbar.** The eight periods (1D, 1W, 1M, 3M, 6M, 1Y, 5Y, 10Y) as one strip, a "Sector" drop-down
   and the "Search or browse" field. Under 360 pixels the periods form two rows of four.
4. **The map**, framed, with sector names in a band above each sector and a small "›" after a name (it
   opens, that is zooms to, the sector). On a laptop it is as tall as the window allows (at least 430
   pixels); on a phone it is 480 pixels.
5. **Key strip** under the map: seven steps from the full-colour loss to the full-colour gain with their
   numbers, and "no data" in grey. It is drawn with the map's own colour function, so key and map agree.
   Next to it: "Box size = share of the index · colour = <period> price change".
6. **Details**: a side panel at 1300 pixels wide or more, or a card below the map on narrower screens.
7. **Under the map**: the not-advice note; on 5Y and 10Y a one-line caption that those views show only
   today's members of the index; a closed "Learn more: how to read this map"; the sources line.

## Facts and rules

- **Share, precisely:** `weight` in the snapshot is the percent of the whole SPY fund as published
  (the fund also holds a little cash, so the weights add to a bit under 100). `share` is that weight
  rescaled so the companies add to exactly 100; it is the number the page shows and sorts by. The
  page calls it "Share of the S&P 500 (from SPY fund weights, as of <date>; sums to 100%)" and never
  "the SPY fund weight". It is a stand-in for the official index weight, which is not published freely.
- **Colour scale** (full colour at this move or bigger; `src/heatmap/colors.ts`): 1D 3%, 1W 5%,
  1M 10%, 3M 15%, 6M 20%, 1Y 40%, 5Y 150%, 10Y 400%. A bigger move is shown at the same full colour.
  The tile colours are the same in the light and the dark look.
- **Labels** (ticker and signed change) are drawn by the page over the chart, sized to each box and
  left out when they would not fit (the words "no data" are wider than a number, so a small box that
  fits a number may hide them). A move too small to show at two decimals reads "+<0.01%" or
  "-<0.01%"; "0.00%" means exactly zero.
- **Colour is never the only signal:** the sign and the number are in each label that fits, in the
  details, in the "Largest gains and losses" lists and in every row of the "Search or browse" panel.
- **Sector captions** sit in an 18-pixel band at the top of each sector (reserved by the chart on the
  sector itself, so company boxes never start under a caption). On narrow screens a long name is
  cut with "..." to the sector's width; the full name is on the sector button.
- **Sector zoom:** tap a sector name in the map or use the Sector drop-down (it is also the way back
  out). Zoom and picking a company are independent: picking a company never changes the zoom, and
  zooming never changes who is picked. A picked company in another sector shows its details but is not
  on the zoomed map.

## Details

Hover or tap a box, or pick a company from a list: the company, its sector, its share, and its change
for all eight periods (one row of eight headed cells; two tables of four on a phone, so the page never
scrolls sideways), each with a small bar. A picked company always wins over an earlier hover; hovering
only shows details while nothing is picked. A "Back" link clears the pick. The map's height leaves
room for the details card's real height where it sits below the map.

## "Largest gains" and "Largest losses"

Shown in the details area while nothing is picked, for the selected period, over the whole index
(whatever the map is zoomed to). 5 companies each on a laptop, 3 on a phone. A gain is a change above
zero, a loss a change below zero; companies at exactly 0.00% or with no data are left out. Equal
changes are ordered by the larger share, then by ticker. If some companies have no data for the
period, a line says how many are left out. Each row picks that company (focus then moves to the
details, and "Back" returns focus to the first row). A link "Browse all N companies" opens the
"Search or browse" panel. The page only picks and orders figures it already has (`largestMoves`).

## "Search or browse"

A field-shaped button in the toolbar. Nothing opens until it is pressed.

- **What it lists:** every company of the index (not only the zoomed sector), each with ticker, full
  name, sector, share and the change for the selected period. Typing in its field narrows the list: the
  text is looked for in ticker and name, ignoring case; an exact ticker is always first, then tickers
  that start with the text, then names that start with it, then the rest.
- **Sort choices:** Share (largest first at the start), Change for the selected period, and A to Z.
  Pressing the active one reverses it; the buttons say the direction to a screen reader.
- **Keyboard:** the field is focused on opening. Enter picks the first match while typing; the down
  arrow moves to the rows, the up and down arrows move between them, Escape closes. Tab and Shift+Tab
  stay inside the panel. Enter or a click on a row picks the company and closes the panel. Key presses
  that belong to an input method composing text (for example Chinese or Japanese input) do not count
  as Enter, Escape or arrows. A polite status line says "N companies found.", "No companies found." or
  "N companies listed.".
- **It is a modal:** while open, the rest of the page is inert (cannot be reached or pressed) and cannot
  scroll; a dimmed backdrop covers it. On a computer it is a card under the field; on a phone, or in a
  short window, it fills the visible screen (also with the on-screen keyboard open). When it closes,
  focus goes back to whatever opened it (the field, or the "Browse all" link).

## Every company findable, by keyboard and phone

The rule: every company can be found by search and in a sortable list, by keyboard and on a phone.
It is met by the "Search or browse" panel: it is both the search and the sortable list, it is reachable
by Tab, works with the keys above, and fills the phone screen with large rows. The earlier "All companies (503)" table was removed from the page on purpose: its
jobs (find a company, see all of them, sort them) now live in one place, the "Search or browse"
panel, which opens a clean sortable list only when asked, and a short "Largest gains / losses" panel
sits beside the map. The sorting moved into the panel; nothing it could do was lost.

## Dark theme

The page follows the device's own light or dark setting (`prefers-color-scheme`). There is no switch
on the page and the page stores nothing. If the device changes the setting while the page is open, the
page, the map's ground and captions and all charts change at once, without a reload, and the picked
company, period and inputs stay. Map tile colours do not change.

## Data and refresh

The page shows no live prices. `npm run data` downloads and checks the data once per trading day and
writes a snapshot; `npm run build` embeds it in the one HTML file (as JSON in which every `<` and the
line separators U+2028/U+2029 are written as one unicode escape each, so the data can never close the
script tag; `scripts/embed.ts`). The page then makes no network call. If `data/snapshot.json` does not
exist (a fresh clone), a small invented sample (`tests/fixtures/sample-heatmap.json`) is embedded
instead and the page shows a red "SAMPLE DATA - not real figures" banner.

## Members, sources and notes

- **5Y and 10Y:** in those views the company boxes show only today's members of the index, including how they did before
  they joined it. They do not show how the index itself did (the headline figure is the index's own price-only change). A one-line caption says so under the map
  and at the top of the "Search or browse" panel; the full sentence is in "Learn more".
- **Sources:** the sources line at the bottom names the four data sources, including the companies list
  "from Wikipedia" (credit required by its licence).
- **"Learn more: how to read this map"** explains what size and colour mean, the market day and refresh
  time, and the members sentence.
- **Accessibility:** the map's own name for screen readers is the title ("S&P 500 - 1-Day
  Performance"); search and drop-down borders are at least 3 to 1 against the page; the focus ring is
  visible in both looks.
