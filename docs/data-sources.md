# Data sources: terms as read, what we take, how often

Written 2026-12-24 for the refresh script (`npm run data`).
The terms below were read on that day, from the pages named. Re-read them when a
source changes or after any change of use (see "Use and sharing" at the end).
Each source lives behind one module in `scripts/sources/`, so any of them can be replaced.

All downloads are polite: one request at a time, a pause (0.8 seconds) after each,
the client name `market-tracker-personal/1.0` (no personal details), and these rules for
trouble:

- A request that fails (server error, timeout, "too many requests") is tried up to 4 times in all: the first try and three retries, after waits of 5, 20 and 60 seconds.
- If a "too many requests" answer (429) says how long to wait (`Retry-After`), that wait is used instead, but never more than 120 seconds.
- If that answer comes on the last try of a download, the wait (same 120-second limit) is kept before the next download, whichever it is.
- An explicit "no access" answer (403 or 451) stops the whole run at once: no retry, no further request.
- A "not found" (404) is not retried and is not counted as a failure.
- Three requests in a row that fail even after their retries stop the whole run.

A refresh runs at most once per trading day unless forced (`npm run data -- --force`):
it is skipped when the saved snapshot's market day is already the most recent completed
US weekday session (a weekend run therefore does not download Friday again). Market holidays
are not known to the script, so on one a second refresh is simply allowed.
The exchange rates are requested from 10 days before the first index day, so the first day
always has a published rate on or before it.

The report (`data/last-refresh-report.txt`) says "ACCEPTED and saved" only after the new snapshot is live; until then it says "publishing not yet confirmed" (which stays true if the final write fails after publishing).
If a refresh is interrupted in between, the next run first rewrites that report: to "saved" if the new snapshot did go live, otherwise to "interrupted before publishing", with the market day and refresh time of the snapshot that is live.
If that rewrite is not possible (the disk will not write, or `snapshot.json` exists but cannot be read), the run stops before downloading anything. To recover, fix the file or disk problem, or delete the unfinished report `data/last-refresh-report.txt`, then run again.

## The automatic run (`npm run auto`)

`npm run auto -- --shown-day=YYYY-MM-DD` is made for a run that nobody is watching. The day is
the market day the page already shows. The owner has approved a weekly timetable for it (Saturdays,
after Friday's US close).

It ends in one of three ways, written with the reason to `dist/auto/status.txt`:

- **PUBLISH:** there was a newer trading day, it passed every check, and the page is ready at `dist/auto/market-tracker.html`.
- **NOTHING NEW:** the page already shows the latest completed trading day. No full download, no page.
- **STOPPED:** something did not pass. No page.

**Nothing new** is decided by one request: the last ten days of the S&P 500 from Yahoo, through
the same polite client (a temporary fault is retried). The latest day with a price that is
completely over in New York is compared with the shown day. If it is earlier than the shown day,
the two disagree and the run stops. It also stops if the data folder already holds a snapshot
for that day, so nothing is downloaded twice.

**The gate.** If the day is newer, the ordinary refresh runs with all its checks. A page is made
ready only if the refresh saved, the saved snapshot is for that day and from this run, the build
succeeded, and the mark in the built page (a hidden line saying which data it was built from)
appears exactly once and matches that snapshot's day, refresh time and fingerprint (sha256: two
files with the same fingerprint are the same).

If `--shown-day` is missing or is not a real date, the command prints why and does nothing at
all, so files from an earlier run stay where they are.

## 1. Prices and the S&P 500: Yahoo Finance chart feed

- **Module:** `scripts/sources/prices.ts`
- **Address:** `https://query1.finance.yahoo.com/v8/finance/chart/<ticker>` (unofficial: not a documented product).
- **What we take:** daily closing prices, from 10 years and 14 days before the market day, for each company in the fund file (about 500), for `^GSPC` (S&P 500, price only) and for `^SP500TR` (S&P 500 with dividends reinvested). We read the `close` field (adjusted for share splits, dividends not removed). We do not use `adjclose` (dividend-adjusted) or any other field.
- **How often:** once per trading day, at most; about 505 requests, about 20 minutes.
- **Damaged answers:** if the price answers for one or two companies arrive but cannot be read as expected, nothing from them is used, those companies are shown as "no data" and the report warns about them; three or more in one run stop the refresh and keep the previous snapshot. It also stops if a damaged answer holds a date in the future, or if the answer for either S&P 500 series is damaged. The missing-price checks still apply, counting these companies together with all others without a price.
- **Terms (Yahoo Terms of Service, https://legal.yahoo.com/us/en/yahoo/terms/otos/index.html, read 2026-12-24):** users must not "access or collect data, or attempt to access or collect data, from our Services using any automated means, devices, programs, algorithms or methodologies, including but not limited to robots, spiders, scrapers, data mining tools, or data gathering or extraction tools, for any purpose without our express, prior permission."
- **Plainly: Yahoo's terms do not permit script downloads, and we have no permission from Yahoo.** The owner knows this and accepted the risk on 2026-12-24 for personal, educational use. The realistic consequence is being blocked, and, in principle, Yahoo could object to the use. If Yahoo blocks or refuses, the script stops; we do not work around it (no proxies, no rotating client names). The replacement path is a free-key service that allows personal use; only the module in `prices.ts` would change.

## 2. Weights: State Street's SPY holdings file

- **Module:** `scripts/sources/weights.ts`
- **Address:** `https://www.ssga.com/library-content/products/fund-data/etfs/us/holdings-daily-us-en-spy.xlsx` (the file behind the download button on the fund's page).
- **What we take:** the table of holdings: name, ticker, weight (percent of the fund), currency, and the "as of" date. We do not use the sector column (it is empty in the file). Cash and other rows that are not companies are dropped and reported.
- **How often:** once per refresh (one request). The file is for the previous trading day or earlier.
- **Terms (the notice inside the file, read 2026-12-24):** "The whole or any part of this work may not be reproduced, copied or transmitted or any of its contents disclosed to third parties without SSGA's express written consent." Also: third-party data providers give no warranty of accuracy. Downloading the file for one's own reading is what it is offered for; passing its contents on is not allowed. The weights are never committed to the repository, but the built page holds them and can be opened by anyone who has its link; the owner gives the link to one or two friends. We have no consent from SSGA for this.
- **Meaning:** the weight is the holding's share of the SPY fund, a close stand-in for its share of the index (S&P does not publish index weights freely). The app labels it "share of the S&P 500 (SPY fund weight, as of <date>)".

## 3. Company list and sectors: `datasets/s-and-p-500-companies`

- **Module:** `scripts/sources/companies.ts`
- **Address:** `https://raw.githubusercontent.com/datasets/s-and-p-500-companies/main/data/constituents.csv`
- **What we take:** ticker, company name, sector (the `Symbol`, `Security` and `GICS Sector` columns).
- **How often:** once per refresh (one request).
- **Terms (the dataset's README, read 2026-12-24):** derived from Wikipedia's "List of S&P 500 companies", so licensed Creative Commons Attribution-ShareAlike 4.0; code under MIT/BSD. Reuse must credit Wikipedia's list and share derived data under the same licence. The README also says S&P 500 is a trademark of S&P Dow Jones Indices LLC. Private use is within the licence; if the data is ever published, credit and the same licence apply.

## 4. RMB per US dollar: Frankfurter (version 1)

- **Module:** `scripts/sources/fx.ts`
- **Address:** `https://api.frankfurter.dev/v1/<from>..<to>?base=USD&symbols=CNY` (European Central Bank reference rates).
- **What we take:** one daily rate (RMB per US dollar) for the whole period, in one request.
- **How often:** once per refresh.
- **Terms (https://frankfurter.dev, read 2026-12-24):** free, no key, open source, free also for commercial use; the rates are reference rates published once or a few times a day; the service keeps no request logs. Note: version 1 is marked deprecated ("remains available indefinitely"); version 2 exists. If version 1 goes away, only `fx.ts` needs to change. ECB rates: name the source when shown.
- **Timing:** the rate for a day is published during that day (European time), so on a refresh the latest rate may be one business day older than the market day; the script allows exactly that. A rate dated after the market day (for example published on a US market holiday) is set aside, and the finished snapshot is also checked with the simulator's own alignment so every index day has a rate.

## What is never done

- No API keys, accounts or paid services.
- Downloaded data, the snapshot (`data/snapshot.json`) and built pages are never committed (`data/` and `dist/` are ignored; `git ls-files` must list none of them).
- The browser never calls any of these services; the app reads only the snapshot.

## Use and sharing

The sources above were read for **personal, educational use**. The public repository holds code
only: no downloaded data, snapshot or built page is ever committed. Any page built from real data
is shared only by a private link chosen by the owner. Publishing the data openly (for example on a
public website) is a different use: Yahoo's terms (no collecting by script), State Street's notice
(no passing contents to third parties) and S&P's trademark all need a fresh reading and a decision
before it is done. If a data owner objects to anything here, open an issue and it will be removed.
