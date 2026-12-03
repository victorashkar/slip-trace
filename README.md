# slip-trace

Critical path scheduling, status-period replay, a slippage report and SQL KPIs
on real tracked projects from the public DSLIB project database, shown in a
static web page that explains why the forecast finish is where it is, lets
you try your own status update, and prints a one-page status report.

![The web page at the status date where the critical path changes on project C2013-03](docs/screenshot.png)

*The Brussels Finance Tower project (DSLIB C2013-03) at its 7th status date:
activity 753 was not critical in the baseline, starts late, takes over the
critical path and moves the forecast finish 15 working days. Grey bars are
the baseline, red bars are critical, the dashed line is the status date.
Below the Gantt, "Why the forecast finish is 2007-11-20" gives the reason in
one row: 753 had not started by the status date.*

## Problem

A program or project coordinator reports every period what slipped, whether it
moves the finish date and where to act. A common habit is to watch the
activities that were critical in the baseline. But once work starts, the
critical path can move: an activity with plenty of float can start late, use
it all, and end up driving the finish.

slip-trace answers three questions on real projects:

1. At each status date, what is the recalculated schedule, how far has the
   finish slipped, and which activities moved it? (slippage report)
2. What do the usual schedule KPIs say: SPI, schedule variance, milestone hit
   rate, overdue work, float erosion? (each one is a SQL query you can read and
   edit)
3. If you watch only the baseline critical path, how many of the activities
   that in the end drove the finish would you have missed, compared with
   watching the recalculated critical path or every activity with low float?

The data is public research data; nothing here is any employer's work or data.

## Approach

- **Data.** The DSLIB release v3.4 from the Operations Research & Scheduling
  group at Ghent University (231 real projects, Batselier & Vanhoucke 2015).
  `npm run fetch` downloads it and records the checksum; see
  [docs/DATA.md](docs/DATA.md) for source, terms and what is committed.
- **Reading.** Each project workbook gives the activities, links (FS, SS, FF,
  SF with lags in hours, days or weeks), the stored baseline dates, the working
  calendar and one sheet per status period. Unreadable rows are skipped with a
  stated reason.
- **CPM.** Forward and backward pass in working hours on the project's own
  calendar (working hours, weekdays, holidays), with total and free float,
  all four link types, negative lags, and cycle or missing-predecessor
  detection by name.
- **Replay.** At each status date, finished work keeps its actual dates,
  started work finishes after its reported remaining duration, unstarted work
  cannot start before the status date. By default unstarted work also keeps
  its stored baseline start as a "not earlier than" date ("levelled" mode,
  because most stored baselines are levelled or hand-set); a "logic" mode uses
  pure CPM early dates.
- **Slippage.** Start and finish variance, float used, critical-path entries and
  exits since the previous status date, and the activities on the driving path
  whose finish moved.
- **Why the finish is there.** The forward pass records what set each early
  start: an actual date, a named link (with its type and lag), a "not earlier
  than" planned start, or the status date. The page walks the driving path back
  from the finish and prints that reason for each step.
- **What if.** A person types new remaining durations, or "cannot start
  before" dates for work not started, at a status date; the
  page replays that date in both modes and shows the change in the finish,
  the path entries and exits, and the new "why" rows.
- **KPIs in SQL.** The replayed projects are loaded into SQLite (sql.js). Each
  KPI is a named file in [sql/](sql/); the web page runs the same files in the
  browser.
- **Rule study.** Once a project is finished, the as-built driving path is
  traced back from the last activity through the predecessor that released each
  activity last. At every earlier status date, three watch lists (critical at
  baseline, critical now, float at or below 5 working days now) are scored
  against the part of that path still unfinished. The study is repeated with
  the trace stopping at long waiting gaps, and split by whether the path ever
  moved, to see when the simple rule is enough.
- **Forecasts.** At each status date the finish is forecast four ways: the
  critical path replay, planned duration / SPI, and earned schedule (Lipke)
  with the rest of the work at plan pace or at the pace so far. The page shows
  all four with their arithmetic; the study scores them against the as-built
  duration.

The calculations are worked by hand on a small example in
[docs/HOW_IT_WORKS.md](docs/HOW_IT_WORKS.md).

## Architecture

```mermaid
flowchart LR
  subgraph fetch["npm run fetch"]
    R[DSLIB release zip<br/>GitHub] --> X[data/raw/*.xlsx<br/>not committed]
  end
  X --> I[ingest.ts<br/>activities, links, calendar,<br/>status periods, rejections]
  I --> C[calendar.ts + cpm.ts<br/>working hours, forward and<br/>backward pass, float]
  C --> P[replay.ts<br/>schedule at each status date]
  P --> S[slippage.ts<br/>variance, path changes, drivers]
  P --> A[agreement.ts<br/>check against stored dates]
  P --> W[rulestudy.ts + leadindicator.ts<br/>as-built path, watch-list scores,<br/>early warning]
  P --> F[durationforecast.ts<br/>CPM, SPI and earned schedule forecasts]
  F --> J
  S --> D[(SQLite via sql.js<br/>db.ts + sql/*.sql)]
  W --> J[data/derived/study.json]
  I --> E[data/extract/projects.json<br/>6 real projects, committed]
  E --> B[build-site.ts] --> D
  B --> UI
  D --> UI[web/: Gantt, period slider,<br/>KPI tiles, editable SQL,<br/>why panel, network view, what-if panel,<br/>schedule quality, plan check, slippage table, CSV export,<br/>print report]
  J --> UI
```

| Module | One job |
|---|---|
| `src/calendar.ts` | dates to working-hour offsets and back |
| `src/durations.ts` | read `22d 4h`, `7SS+2d`, `3FS-1w 2d` |
| `src/ingest.ts` | read one DSLIB workbook into a typed project |
| `src/cpm.ts` | forward/backward pass, float, what set each start, cycle check, driving path |
| `src/explain.ts` | the driving path at a status date, with the reason for each step |
| `src/whatif.ts` | a status date replayed with typed remaining durations and start dates, and the messages for bad input |
| `src/replay.ts` | baseline and status-date schedules |
| `src/slippage.ts` | per-period slippage report |
| `src/agreement.ts` | compare computed dates with the stored ones |
| `src/rulestudy.ts` | as-built path and watch-list scoring |
| `src/topology.ts` | progressive levels and the serial/parallel indicator SP of a network |
| `src/schedulequality.ts` | DCMA-style checks: logic, leads, lags, link types, high float and duration; missed tasks, BEI, CPLI |
| `src/analysissheet.ts`, `src/projectgroups.ts` | sector and SP from the DSLIB analysis sheet, the check of computed SP against it; study counts by group |
| `src/pairedrules.ts` | two watch lists compared project by project: better, same, worse, median difference |
| `src/durationforecast.ts` | planned-value curve, earned schedule, four finish forecasts and their accuracy by stage |
| `src/slipwarning.ts` | BEI, CPLI and slip growth at a status date scored as warnings of further slip |
| `src/leadindicator.ts` | early-warning signals for a path move, scored against the next status date |
| `src/db.ts`, `sql/*.sql`, `src/kpi.ts` | SQLite tables, named KPI queries, SQL typed by a person (rolled back) |
| `src/csv.ts` | rows to CSV for the export buttons |
| `src/pipeline.ts` | one project through all steps, with the reason when a step cannot run |
| `scripts/study.ts` | the measurement over all workbooks |
| `web/` | the static page: `main.ts` wiring, `gantt.ts` SVG, `selection.ts` URL checks, `report.ts` print view, `study.ts` study tables, `slippage.ts` slippage table, `whatif.ts` what-if panel, `plancheck.ts` stored-versus-logic list, `quality.ts` schedule quality table, `network.ts` network drawing of the driving path |

## Results

All numbers below were produced by `npm run study` on DSLIB release v3.4
(retrieved 2026-12-03) and are stored in
[data/derived/study.json](data/derived/study.json).

**Data used.** 231 workbooks; 189 readable (34 have no baseline dates on the
project row, 4 have no project row, 3 have no calendar sheet, 1 has no
activities). 17,488 activities read; 1 status row skipped (started without an
actual start). All 189 networks scheduled without cycles or missing
predecessors. 112 projects (6,107 activities) have two or more status periods
and end with every activity finished, and are used in the rule study; 72 have
no status periods and 5 end unfinished.

**Agreement with the stored baseline (17,488 activities).**

| Check | Count |
|---|---|
| Stored finish reproduced from stored start + duration on the project calendar | 17,488 (100.0%) |
| Stored start exactly where its predecessors' stored dates put it | 11,471 (65.6%) |
| Stored start later than logic allows (levelling or a manual date) | 5,965 (34.1%) |
| Stored start earlier than logic allows (a link not respected) | 52 (0.3%) |
| Full CPM early start equal to the stored start (logic mode) | 3,124 (17.9%) |

So the calendar and duration reading is exact, and about a third of stored
starts are held back by something other than logic. That is why "levelled"
mode is the default. The page's plan check lists these activities for each of
the six extract projects, with the predecessor that sets the logic date; in
C2019-04, for example, 12 of 33 stored starts come before a link allows.

**Which watch list catches the activities that end up driving the finish?**
Pooled over the 1,259 status snapshots of the 112 projects that still had
unfinished work, threshold 5 working days, levelled mode:

| Watch list | Driving activities caught | Median project caught | Listed but not driving | Best or tied-best catch rate |
|---|---|---|---|---|
| Critical at baseline | 5,303 / 9,580 (55.4%) | 69.7% | 2,160 / 7,463 (28.9%) | 72 of 112 projects |
| Critical at the status date | 6,257 / 9,580 (65.3%) | 64.3% | 2,412 / 8,669 (27.8%) | 62 of 112 projects |
| Float at or below 5 working days | 7,179 / 9,580 (74.9%) | 87.8% | 3,763 / 10,942 (34.4%) | 99 of 112 projects |

Pooled counts give a project with 800 driving activities 40 times the weight
of one with 20, so the median project's own rate is shown beside them. The
two seem to disagree on the middle row: pooled, recalculating the path catches
9.9 points more than the baseline list; the median rate is 5.4 points lower.
But the two medians belong to different projects. Compared project by project
(111 projects with driving work left to catch, levelled mode):

| Projects | Count | Recalculated list caught more | Same | Fewer | Median difference | Net extra caught | Largest extra catches |
|---|---|---|---|---|---|---|---|
| All | 111 | 27 | 65 | 19 | 0.0 points | 954 | C2016-08 +329, C2014-04 +259, C2011-10 +253 |
| Up to 10 status periods | 69 | 9 | 51 | 9 | 0.0 | 27 | C2015-01 +36 |
| 11 to 20 status periods | 22 | 8 | 10 | 4 | 0.0 | 35 | C2016-06 +29 |
| More than 20 status periods | 20 | 10 | 4 | 6 | +1.4 | 892 | the three above |

So for the typical project the two lists catch exactly the same activities;
the recalculated list does not do worse, it does the same. Three long projects
(34 to 41 status periods) give 841 of the 954 net extra catches, and only in
projects with more than 20 status periods is it ahead more often than behind
(10 to 6). Neither the logic check, the network size nor how often the path
moved separated the projects where it helped from those where it hurt: within
each of those groups wins and losses were close to even. In logic mode
the same three lists catch 76.9%, 79.7% and 83.8% pooled (median project
81.5%, 86.9% and 99.5%), with 33.8%, 34.4% and 43.2% of each list not
driving; there the recalculated path is ahead on both measures.

**When is the baseline list enough?** The same counts split by whether the
critical path changed between two status dates of the project (levelled mode):

| Watch list | Path moved at least once (62 projects): caught (median project) / not driving | Path never moved (50 projects): caught (median project) / not driving |
|---|---|---|
| Critical at baseline | 47.1% (53.3%) / 34.5% | 81.0% (100.0%) / 16.0% |
| Critical at the status date | 59.8% (50.4%) / 32.2% | 82.5% (100.0%) / 15.7% |
| Float at or below 5 working days | 70.8% (61.0%) / 38.1% | 87.9% (100.0%) / 23.0% |

Where the path never moved, recalculating adds 1.5 points; where it moved, it
adds 12.7 pooled, but the median project of that group does 2.9 points worse
with the recalculated list (53.3% against 50.4%). The page marks each status date where the path changed, so a
coordinator can tell which case they are in while the project runs.

**Does it depend on how the as-built path is traced?** By default a waiting
gap before an activity's actual start is charged to the predecessor that
released it last. If gaps longer than a limit are read as hold-ups from
outside the network, the trace stops there (levelled mode):

| Trace stops at gaps over | Mean path length | Baseline critical: caught / not driving | Critical now | Float <= 5 d |
|---|---|---|---|---|
| never (default) | 13.6 | 55.4% / 28.9% | 65.3% / 27.8% | 74.9% / 34.4% |
| 20 working days | 9.5 | 67.1% / 36.0% | 75.4% / 38.0% | 86.6% / 43.6% |
| 10 working days | 8.5 | 71.4% / 38.0% | 79.6% / 40.5% | 90.0% / 46.7% |
| 5 working days | 8.3 | 71.3% / 39.2% | 80.0% / 41.2% | 90.2% / 47.5% |
| 0 working days | 6 | 80.5% / 49.0% | 84.8% / 53.8% | 90.7% / 60.8% |

The order of the three lists is the same at every limit. The lead of the
recalculated path over the baseline path is 8.2 to 9.9 points down to a 5-day
limit and 4.3 points when every gap stops the trace.

Widening the low-float threshold trades catches for noise (levelled mode):

| Float threshold | 0 d | 2 d | 5 d | 10 d | 20 d |
|---|---|---|---|---|---|
| Caught | 65.3% | 70.5% | 74.9% | 79.5% | 83.7% |
| Listed but not driving | 27.8% | 30.3% | 34.4% | 42.6% | 49.4% |

**Does it depend on the sector or the shape of the network?** The same counts
split by sector and by the serial/parallel indicator (SP) of each network
(1 = one chain of activities, near 0 = mostly parallel). SP is computed from
the links in the workbook (`src/topology.ts`) and agrees with the value in the
DSLIB analysis sheet to its two decimals for 178 of 189 projects; 10 of the 11
differences are workbooks with a different activity count or no links at all,
and only one studied project (C2019-03, no links) changes band. Sectors under 5 projects are pooled as "Other". Each rate is
shown pooled over all driving activities and, in brackets, as the median of
the projects' own rates, because pooled counts give long projects more weight.
Levelled mode, share of driving activities caught:

| Group | Projects | Path moved in | Path changes / steps | Critical at baseline | Critical now | Float <= 5 d |
|---|---|---|---|---|---|---|
| Construction | 78 | 42 | 134 / 802 (16.7%) | 55.9% (99.2%) | 65.4% (90.4%) | 71.7% (100.0%) |
| IT | 19 | 8 | 23 / 111 (20.7%) | 16.5% (50.0%) | 48.4% (50.0%) | 71.1% (50.0%) |
| Engineering | 8 | 8 | 38 / 132 (28.8%) | 87.6% (75.2%) | 75.3% (45.2%) | 81.5% (49.7%) |
| Other (education, events, mobility) | 7 | 4 | 17 / 217 (7.8%) | 77.0% (81.5%) | 77.8% (81.6%) | 94.1% (90.6%) |
| SP below 0.25 (mostly parallel) | 33 | 18 | 61 / 284 (21.5%) | 49.7% (50.0%) | 46.7% (46.7%) | 55.4% (50.0%) |
| SP 0.25 to 0.5 | 30 | 22 | 79 / 451 (17.5%) | 39.9% (50.0%) | 50.6% (43.8%) | 60.9% (53.3%) |
| SP 0.5 to 0.75 | 42 | 16 | 51 / 413 (12.3%) | 68.9% (100.0%) | 79.8% (100.0%) | 89.2% (100.0%) |
| SP 0.75 or more (mostly serial) | 7 | 6 | 21 / 114 (18.4%) | 67.1% (72.9%) | 82.5% (68.4%) | 90.9% (100.0%) |

Network shape holds up on both measures: in networks with SP from 0.5 to
0.75 the median project had all of its driving work on the baseline list,
against about half for SP below 0.5, and its path changed in 12.3% of steps
against 21.5% for the most parallel band. In logic mode the same split is
7.7% against 31.0% of steps. The top band has only 7 projects. The sector
split does not hold up: IT's low pooled 16.5% comes almost entirely from one
project (C2016-08, 126 activities, 831 of IT's 1,259 driving activities to
catch); the median IT project caught 50% with every list. Most IT projects
here are also very parallel (15 of 19 have SP below 0.25), so sector and shape
cannot be separated by sector alone. Within the 78 construction projects,
though, shape still matters (levelled mode):

| Construction only | Projects | Path changes / steps | Critical at baseline | Critical now |
|---|---|---|---|---|
| SP below 0.25 | 13 | 39 / 164 (23.8%) | 54.8% (28.3%) | 55.0% (28.3%) |
| SP 0.25 to 0.5 | 22 | 46 / 227 (20.3%) | 37.1% (23.2%) | 41.2% (43.8%) |
| SP 0.5 to 0.75 | 37 | 30 / 325 (9.2%) | 69.8% (100.0%) | 81.1% (100.0%) |
| SP 0.75 or more | 6 | 19 / 86 (22.1%) | 53.5% (71.3%) | 78.4% (63.9%) |

Up to SP 0.75 the path moves less and the baseline list does better as the
network gets more serial; the 6 most serial projects do not follow the trend,
and 6 is too few to say why. A coordinator can read SP off the network before
work starts, so it is a cheap way to decide how much to trust the baseline
critical path.

**Is the schedule well built, and does that matter?** The page runs nine
checks in the style of the DCMA 14-point assessment
(`src/schedulequality.ts`; six on the baseline network, three at the status
date). Over the 189 baseline networks:

| Check (threshold) | Networks passing | Median share |
|---|---|---|
| Logic: no predecessor or no successor, beyond one start and one finish (<= 5%) | 51 | 20.8% |
| Leads: negative lags (none) | 156 | 0% |
| Lags: positive lags (<= 5%) | 131 | 0% |
| Relationship types: finish-to-start (>= 90%) | 142 | 100% |
| High float: over 44 working days (<= 5%) | 42 | 22.6% |
| High duration: over 44 working days (<= 5%) | 141 | 0% |

17 networks pass all six. Splitting the 112 studied projects by the logic
check (levelled mode, share of driving activities caught, median project in
brackets):

| Logic check | Projects | Path moved in | Critical at baseline | Critical now | Float <= 5 d |
|---|---|---|---|---|---|
| passed | 16 | 14 | 62.1% (73.0%) | 77.8% (81.4%) | 87.7% (88.1%) |
| failed | 96 | 48 | 51.9% (69.2%) | 59.0% (59.6%) | 68.5% (86.9%) |

With closed logic, recalculating the critical path gains 15.7 points over the
baseline list; with open ends it gains 7.1, and the recalculated list catches
less overall. That fits the mechanism: a delay on an activity with no
successor reaches the finish without passing through any link, so no
recalculated path can point at it in advance. In logic mode the gap is
smaller (88.2% against 75.4% for the recalculated list). 16 projects is a
small group, so this is a direction, not a measured size: project by project,
the recalculated list did better in 8 of the 16 and worse in 5.

**Can the schedule warn that the path is about to move?** At each status
date a signal lists unfinished non-critical work with float at or below k
working days; the "shrinking" variant keeps only work whose float fell since
the previous status date. It is scored against the next status date: did the
path move to new work, and was that work on the list? Over 117 projects with
two or more status dates (levelled mode), the path moved to new work in 161 of
1,394 steps (11.5%), so a warning at every date would be right 11.5% of the
time.

| Signal | k | Status dates with a warning | Moves named one date ahead | Warnings followed by a named move |
|---|---|---|---|---|
| Float at or below k | 2 | 388 (27.8%) | 40 / 161 (24.8%) | 10.3% |
| Float at or below k | 5 | 820 (58.8%) | 73 / 161 (45.3%) | 8.9% |
| Float at or below k | 10 | 984 (70.6%) | 103 / 161 (64.0%) | 10.5% |
| Float at or below k and shrinking | 2 | 51 (3.7%) | 21 / 161 (13.0%) | 41.2% |
| Float at or below k and shrinking | 5 | 97 (7.0%) | 39 / 161 (24.2%) | 40.2% |
| Float at or below k and shrinking | 10 | 149 (10.7%) | 56 / 161 (34.8%) | 37.6% |

A low float alone is no better than chance at saying the path will move next
period: about one warning in ten comes true, the same as the base rate.
Shrinking float is rarer and much more telling: four warnings in ten come true.
But it names only a quarter to a third of the moves, and almost always just one
status date ahead (at k = 5, 21.6% of the 667 newly critical activities were
on the list the date before, 0.1% two dates before). So it is a useful flag
for the next report, not an early forecast; the page shows it as the "Early
warning" tile (`sql/early_warning.sql`) at every status date. Logic mode gives the same picture
(34.6% to 34.8% of shrinking-float warnings come true against a 13.5% base
rate).

**Do BEI and CPLI warn that the finish will slip further?** At each status
date a signal warns or not, and is scored against the next status date: did
the forecast finish slip by at least one more working day? Over the same 117
projects (levelled mode) the slip grew in 353 of 1,394 steps (25.3%).

| Signal | Status dates with a warning | Followed by further slip | Further slips warned of |
|---|---|---|---|
| BEI below 0.95 | 875 (62.8%) | 271 (31.0%) | 271 / 353 (76.8%) |
| CPLI below 0.95 | 720 (51.6%) | 258 (35.8%) | 258 / 353 (73.1%) |
| Slip grew since the last status date | 360 (25.8%) | 192 (53.3%) | 192 / 353 (54.4%) |

BEI and CPLI are below 0.95 at most status dates, so they flag most slips but
are only a little better than the base rate when they warn (31% and 36%
against 25%). The plain fact that the slip grew last period is right about
half the time, twice the base rate. CPLI adds little of its own because it is
the slip so far set against the remaining time. A slip that has started tends
to continue; a low BEI says work is behind, not that the next report will be
worse. In logic mode the slip grew in 47.7% of steps; the three signals were
right 51.7%, 50.9% and 67.6% of the time.

**Which forecast of the finish is closest?** At each status date four
forecasts of the total duration are set against the as-built duration: the
critical path replay, planned duration / SPI, and earned schedule with the
rest at plan pace or at the current pace (section 15 of
[docs/HOW_IT_WORKS.md](docs/HOW_IT_WORKS.md) works one by hand). 112 projects,
1,230 status dates where all four give a forecast; median error as a share of
the as-built duration, mean in brackets:

| Stage (share of budget earned) | Dates | CPM replay (levelled) | PD / SPI | ES, plan pace | ES, current pace | CPM replay (logic-only) |
|---|---|---|---|---|---|---|
| under a third | 419 | 12.4% (14.2%) | 26.5% (99.3%) | 12.5% (14.9%) | 17.0% (204.3%) | 19.9% (20.9%) |
| a third to two thirds | 352 | 5.3% (8.6%) | 12.1% (18.1%) | 6.1% (8.3%) | 9.0% (18.2%) | 8.6% (12.4%) |
| two thirds or more | 459 | 2.8% (7.0%) | 7.3% (12.8%) | 4.2% (7.1%) | 4.7% (8.6%) | 3.2% (7.6%) |
| all | 1,230 | 5.8% (9.9%) | 14.1% (43.8%) | 6.9% (10.1%) | 8.2% (78.0%) | 8.4% (13.5%) |

The replay against the plan the team published is the closest at every stage,
but only just ahead of earned schedule at plan pace, which needs no network at
all. Replaying with logic-only dates is worse than earned schedule until late
in the project. PD / SPI is the worst throughout, as the earned schedule
literature predicts, and dividing by an early SPI or SPI(t) gives a few wild
forecasts (the means). Late in a project all methods converge because most of
the duration is already behind.

Other findings:

- The critical path changed from one status date to the next in 212 of 1,262
  comparisons (levelled mode; 210 in logic mode).
- Final forecast slip against the baseline, levelled mode: median 10 working
  days (range -135 to 322); 67 projects finished late, 25 early. Against
  logic-only early dates the median is 51 days, because those dates ignore the
  time the plan had set aside for resources.
- Reading: pooled over all driving activities, watching the recalculated
  critical path instead of the baseline one caught about 10 percentage points
  more with a slightly smaller share of noise, nearly all of it in projects
  where the path moved. For the typical project it makes no difference: in 65
  of 111 projects both lists caught the same driving activities, the
  recalculated list did better in 27 and worse in 19, and three long projects
  give 88% of the pooled gain. On a project with more than 20 status periods
  recalculating is more often right than not; on shorter ones it is a coin
  toss, so the baseline list is good enough there. A low-float list caught the most on
  every measure, but a third of it was noise.

**Timing** (`npm run bench`, Node 24.20.0 on an Apple-silicon Mac, on the
committed 6-project extract: 240 activities, 129 status periods):

| Step | Median |
|---|---|
| Baseline CPM, all 6 projects | 0.44 ms |
| Replay of all 129 status periods | 4.72 ms (37 us per period) |
| Full pipeline, all 6 projects | 6.26 ms |
| Load into SQLite (sql.js) | 49.5 ms, 1,032,192 bytes |
| One KPI query (7 KPI files) | 0.030 to 0.148 ms |
| Slippage table query | 0.799 ms |
| CPM on a synthetic random network of 100,000 activities and 185,679 links | 336.5 ms |

The whole study over 231 workbooks took about 8.5 s, 8 s of it reading Excel.

## How to run

Needs Node 20 or later. The page, from a fresh clone:

```bash
npm ci
npm run dev           # builds the page data from the committed extract and opens the page
```

What you can do on the page:

- pick a project and drag the status-period slider; the Gantt, KPI tiles,
  "why the forecast finish is ..." rows and the slippage table follow;
- read the study tables below the page sections, including whether a
  shrinking-float signal warned of a path move one status date ahead;
- click a KPI tile, or "Show SQL", to read the query behind a number; edit it
  and press Run (`:code` and `:period` are filled in from the controls). An
  empty box, a SQLite error or a second statement gets a plain message, and
  anything that writes is rolled back, so the page data cannot be changed;
- export the slippage table, the driving path, a query result or the
  per-project study table as CSV;
- in "What if", type a new remaining duration for any unfinished activity,
  or a "cannot start before" date for one not started, and press Recalculate: the table gives the forecast finish before and after
  in levelled and logic mode, which activities joined or left the critical
  path, and the new driving path with reasons (both exportable as CSV). An
  empty, negative or non-numeric value, or a date not after the status date,
  is named by activity; nothing is saved;
- see the remaining driving path as a network: the first 15 activities on
  it in one row, with every activity linked directly to it below, least
  float on top, and the link type and lag on each arrow that is not a plain
  finish-to-start. Path activities with no links in the file are named;
- read the schedule quality table: the nine DCMA-style checks for the
  project and status date, with counts, threshold and pass or FAIL (CSV);
- read the plan check for the selected project: every stored start that is
  later or earlier than its links allow, by how many working days, and which
  predecessor sets the logic date (CSV export);
- "Print status report" prints one A4 page for the selected status date
  (below);
- open a view directly with `?project=C2013-03&period=7`; an unknown project
  or period is named in a notice and the nearest valid view is shown.

![The network view of project C2011-07 at its 3rd status date](docs/network.png)

*C2011-07 at its 3rd status date: the path has moved to a chain of
activities (8 to 14 and on) that were not critical in the baseline, linked
by finish-to-start links with long lags. The neighbours below have more than
100 working days of float, so nothing else is close to taking over. On
C2013-03 the same view shows activity 753 alone: the file has 8 links for 55
activities, so nothing feeds 753 or follows it.*

![The what-if panel on C2013-03 at its 7th status date after setting activity 753 to 0 days](docs/whatif.png)

*Even with activity 753's 253 remaining days set to zero, the finish moves
only 3 working days earlier: the next floor (754, 250 days left against
753's 253) takes over the path. Cutting one driving activity buys only the
margin to the next-longest path.*

![The four finish forecasts for C2013-03 at its 7th status date](docs/forecast.png)

*At the same status date the replay forecasts 440 working days and earned
schedule at plan pace 442.3; PD / SPI says 522.3 because SPI (0.81) counts
the delay in money, not time. The project took 426.*

![The printed one-page status report for C2013-03 at its 7th status date](docs/status-report.png)

Other commands:

```bash
npm test              # 390 tests, offline: hand-checked fixtures + committed real extract
npm run build         # static site in dist/
npm run test:ui       # after build: drives the built page in headless Chrome (set CHROME_PATH if needed)
npm run bench         # timing on the committed extract

# full study on all projects (downloads 137 MB into data/raw/)
npm run fetch
npm run study         # rewrites data/derived/study.json and data/extract/projects.json

npm run screenshot    # docs/screenshot.png, network.png, whatif.png, forecast.png and status-report.png with headless Chrome
```

## Limitations

- **No resources.** The replay does not model resource limits. In levelled mode
  it keeps stored baseline starts as "not earlier than" dates, which assumes the
  resource plan still holds; if work was re-sequenced, the forecast can be
  wrong.
- **Progress override.** Started activities finish after their reported
  remaining duration, regardless of their predecessors.
- **As-built path.** Gaps between a predecessor's finish and a successor's
  actual start are charged to the predecessor that released it last. A start
  held up by something outside the network (a permit, a crew) is not
  recognised as such; the gap-limit table above shows how much that choice
  moves the numbers, but the data cannot say which reading is right.
- **The "why" rows name one reason per activity.** When two constraints give
  the same start, a link is named before a planned date or the status date, and
  of two links the one from the later-finishing predecessor. Work already
  started is explained only as "actual dates".
- **The page holds six projects.** The study covers 112, but the page loads the
  six-project extract (to keep the download small and the data terms simple);
  other projects need `npm run fetch` and a change to the extract list.
  You cannot load your own project file; the what-if panel changes remaining
  durations and start dates of unstarted work only (not actual dates, links or
  the calendar) and does not save them.
- **One calendar per project**, as in the files. Lags in weeks are read as
  working days per week times hours per day; the files do not say which
  convention the tool used.
- **A workbook without links is scheduled as given.** C2019-03 has 17
  activities and no links, so every activity starts at the project start and
  the "critical path" is the longest single activity. It stays in the study
  (it is what the file says) and is the one project whose computed SP of 0
  differs from the authors' 0.37.
- **The 112 studied projects are those in the collection that were tracked to
  completion.** The study says what happened in this collection, not in
  projects in general.
- **Data terms.** The DSLIB release has no licence file. Raw files are not
  committed; the six-project extract is derived data kept for offline tests
  and the demo, with credit to the authors. See [docs/DATA.md](docs/DATA.md).
- PV, EV and actual cost are used as recorded in the files. The earned
  schedule forecast rebuilds the planned-value curve from the baseline dates
  and costs; it matches the stored PV within 1% of the budget in 1,390 of
  1,514 status periods, and the rest are used as rebuilt.
- **Forecast accuracy is measured against the as-built duration of the same
  collection**, at status dates the files happen to have; the four forecasts
  do not include management reserve, risk or a confidence range.

Plans for the next steps are in [docs/ROADMAP.md](docs/ROADMAP.md).
