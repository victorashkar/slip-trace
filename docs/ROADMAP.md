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
- SP computed from each workbook's links (progressive levels) and checked against the analysis sheet: 178 of 189 agree to its two decimals; the 11 differences are listed with a cause (mostly a different activity count, one workbook with no links). The study groups by the computed SP.
- Network view in the page: the remaining driving path and the activities linked to it, by level, float on each box, link type and lag on the arrows, and a note for path activities without links.
- Schedule quality checks in the style of the DCMA 14-point assessment (six on the network, missed tasks, BEI and CPLI at the status date), in the page and over all 189 networks. Only 51 pass the logic check; on the 16 studied projects that do, recalculating the path gains 15.7 points over the baseline list, against 7.1 on the rest.
- Median project beside the pooled rate in the headline and path-movement tables. It changed the reading: pooled, the recalculated path catches about 10 points more than the baseline list; for the median project (levelled mode) it catches about 5 points less.

- Paired comparison of the recalculated path against the baseline list, project by project. The "median project does 5 points worse" reading compared two medians of different projects; paired, 65 of 111 projects tie, 27 gain, 19 lose, and three long projects give 841 of the 954 extra catches. Only projects with more than 20 status periods gain clearly more often than they lose; logic quality, size and path movement did not separate winners from losers.
- BEI, CPLI and slip growth scored as warnings of further slip by the next status date. BEI and CPLI are below 0.95 at most dates and are right 31% and 36% of the time against a 25% base rate; "the slip grew last period" is right 53% of the time. CPLI is the current slip over the remaining time, so it cannot lead the slip.
- Earned schedule: four forecasts of the finish (CPM replay, PD / SPI, earned schedule at plan pace and at current pace) at every status date in the page, with their arithmetic, and scored against the as-built duration by stage. The replay against the published plan is closest (median error 5.8%), earned schedule at plan pace close behind (6.9%), PD / SPI far behind (14.1%). Needed the fixed-cost column: DSLIB charges fixed cost at the activity's start.

## Next sessions

1. **Per-project forecast choice.** Earned schedule at plan pace beat the logic-only replay; find whether the plan check (share of stored starts held back by levelling) says in advance which forecast to trust on a project.
2. **GitHub Pages deployment** from CI (`dist/` is already a static site with relative paths), once the data terms are confirmed for hosting the extract.
