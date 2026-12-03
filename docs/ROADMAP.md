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
- Plan check in the page: stored starts later or earlier than logic, by activity, with the predecessor that sets the logic date.
- Early warning of a path move: near-critical and shrinking-float signals scored against the next status date. Result: shrinking float is right about 4 times in 10 against a base rate near 1 in 10, but only one status date ahead. Shown in the page as the "Early warning" KPI tile (`sql/early_warning.sql`), checked against the study code on every period of the extract.
- Study split by sector and by network shape (SP from the DSLIB analysis sheet). Parallel networks moved their path more and the baseline list caught less, on pooled and median rates, also within construction alone; the apparent IT weakness was one large project.
- What-if status update: type remaining durations or "cannot start before" dates at a status date, replayed in the page in both modes with the change, path entries and exits and new "why" rows; hand-checked in both modes.

## Next sessions

1. **Network view.** An SVG activity-on-node drawing of the current driving path and its neighbours for small projects, next to the Gantt.
2. **Compute SP in the code.** The study uses the authors' SP from the analysis sheet; computing it from the network (progressive levels) would let the page show it for any project and check the sheet.
3. **Per-project medians in the other study tables**, as in the group tables, so every pooled rate has its one-vote-per-project counterpart.
4. **GitHub Pages deployment** from CI (`dist/` is already a static site with relative paths), once the data terms are confirmed for hosting the extract.
