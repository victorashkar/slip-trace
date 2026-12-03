# Roadmap

What is done and what comes next, in order. Corrected as the work showed what
mattered.

## Done

- Fetch DSLIB v3.4 with checksum; read 189 of 231 workbooks, skipping bad rows with reasons.
- Working-hour calendar, CPM with FS/SS/FF/SF links and lags, total and free float, cycle and missing-predecessor detection.
- Status-period replay in "levelled" and "logic" modes, slippage report, agreement check against stored dates.
- Watch-list rule study over 112 completed projects, with a low-float threshold sweep.
- SQLite tables and named KPI queries run by sql.js at build time and in the browser.
- Static page with Gantt, period slider, KPI tiles with editable SQL, slippage table and study summary.
- "Why the forecast finish is ...": the forward pass records what set each start; the page lists the driving path with a reason per step.
- Clear messages for an unknown project or period in the URL and for empty, failing or multi-statement SQL; user SQL is rolled back.
- CSV export of the slippage table, driving path, query results and per-project study table.
- One-page printable status report (A4).
- Headless-Chrome test of the built page in CI: tiles and SQL panel against Node, CSV, messages, print view.
- Study split by whether the path ever moved; per-project table with a filter.
- As-built trace sensitivity: the study rerun with the trace stopping at long gaps.
- What-if status update: type remaining durations at a status date, replayed in the page in both modes with the change, path entries and exits and new "why" rows; hand-checked in both modes.

## Next sessions

1. **Mismatch list in the page.** Show the agreement check per project (stored start later or earlier than logic, by activity), not only the totals in the README.
2. **Sector breakdown.** Join the DSLIB analysis sheet (sector, size) to report the rule study by sector, with counts so small groups are not over-read.
3. **Network view.** An SVG activity-on-node drawing of the current driving path and its neighbours for small projects, next to the Gantt.
4. **A lead indicator for "the path is about to move".** The split shows the baseline list is fine until the path moves; test whether float erosion on non-critical work in the previous period predicts a path change, and how early.
5. **What-if on actual starts.** The panel changes remaining durations only; a delayed or brought-forward start for unstarted work ("cannot start before") is the next most common update.
6. **GitHub Pages deployment** from CI (`dist/` is already a static site with relative paths), once the data terms are confirmed for hosting the extract.
