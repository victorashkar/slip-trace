# Roadmap

What is done in this first session and what comes next, in order.

## Done

- Fetch DSLIB v3.4 with checksum; read 189 of 231 workbooks, skipping bad rows with reasons.
- Working-hour calendar, CPM with FS/SS/FF/SF links and lags, total and free float, cycle and missing-predecessor detection.
- Status-period replay in "levelled" and "logic" modes, slippage report, agreement check against stored dates.
- Watch-list rule study over 112 completed projects, with a low-float threshold sweep.
- SQLite tables and six named KPI queries (plus Gantt and slippage-table queries) run by sql.js at build time and in the browser.
- Static page with Gantt, period slider, KPI tiles with editable SQL, slippage table and study summary.
- Tests with hand-checked values, benchmark, CI.

## Next sessions

1. **One-page status report to print.** A print view per status date: finish slip, KPI tiles, the top five slipping activities and path changes, laid out for A4. The design asks for it; only a print stylesheet exists now.
2. **Browser test of the SQL panel.** A headless-browser test that runs every KPI query in the page and compares with the Node results, so "same answer in build and browser" is checked in the real browser too (now it is checked by exporting and reopening the database in Node with the same sql.js build).
3. **GitHub Pages deployment** from CI (`dist/` is already a static site with relative paths).
4. **Per-project rule-study table in the page**, with a filter for projects where the path moved at least once, and the per-project catch rates from `study.json`.
5. **Network view.** An SVG activity-on-node drawing of the current critical path for small projects, next to the Gantt.
6. **Mismatch list.** Show the agreement check per project in the page (stored start later or earlier than logic, by activity), not only the totals.
7. **Sector breakdown.** Join the DSLIB analysis sheet (sector, size) to report the rule study by sector, with counts so small groups are not over-read.
8. **Sensitivity of the as-built trace.** Compare "last-releasing predecessor" with a variant that stops at gaps longer than a set number of days, and report how much the catch rates change.
