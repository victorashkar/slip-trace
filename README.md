# slip-trace

Critical path scheduling, status-period replay, a slippage report and SQL KPIs
on real tracked projects from the public DSLIB project database, shown in a
static web page.

![The web page at the status date where the critical path changes on project C2013-03](docs/screenshot.png)

*The Brussels Finance Tower project (DSLIB C2013-03) at its 7th status date:
activity 753 was not critical in the baseline, starts late, takes over the
critical path and moves the forecast finish 15 working days. Grey bars are
the baseline, red bars are critical, the dashed line is the status date.*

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
- **KPIs in SQL.** The replayed projects are loaded into SQLite (sql.js). Each
  KPI is a named file in [sql/](sql/); the web page runs the same files in the
  browser.
- **Rule study.** Once a project is finished, the as-built driving path is
  traced back from the last activity through the predecessor that released each
  activity last. At every earlier status date, three watch lists (critical at
  baseline, critical now, float at or below 5 working days now) are scored
  against the part of that path still unfinished.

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
  P --> W[rulestudy.ts<br/>as-built path, watch-list scores]
  S --> D[(SQLite via sql.js<br/>db.ts + sql/*.sql)]
  W --> J[data/derived/study.json]
  I --> E[data/extract/projects.json<br/>6 real projects, committed]
  E --> B[build-site.ts] --> D
  D --> UI[web/: Gantt, period slider,<br/>KPI tiles, editable SQL,<br/>slippage table]
  J --> UI
```

| Module | One job |
|---|---|
| `src/calendar.ts` | dates to working-hour offsets and back |
| `src/durations.ts` | read `22d 4h`, `7SS+2d`, `3FS-1w 2d` |
| `src/ingest.ts` | read one DSLIB workbook into a typed project |
| `src/cpm.ts` | forward/backward pass, float, cycle check, driving path |
| `src/replay.ts` | baseline and status-date schedules |
| `src/slippage.ts` | per-period slippage report |
| `src/agreement.ts` | compare computed dates with the stored ones |
| `src/rulestudy.ts` | as-built path and watch-list scoring |
| `src/db.ts`, `sql/*.sql`, `src/kpi.ts` | SQLite tables and named KPI queries |
| `src/pipeline.ts` | one project through all steps, with the reason when a step cannot run |
| `scripts/study.ts` | the measurement over all workbooks |
| `web/` | the static page (TypeScript, Vite, SVG drawn by hand) |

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
mode is the default.

**Which watch list catches the activities that end up driving the finish?**
Pooled over the 1,259 status snapshots of the 112 projects that still had
unfinished work, threshold 5 working days, levelled mode:

| Watch list | Driving activities caught | Listed but not driving | Best or tied-best catch rate |
|---|---|---|---|
| Critical at baseline | 5,303 / 9,580 (55.4%) | 2,160 / 7,463 (28.9%) | 72 of 112 projects |
| Critical at the status date | 6,257 / 9,580 (65.3%) | 2,412 / 8,669 (27.8%) | 62 of 112 projects |
| Float at or below 5 working days | 7,179 / 9,580 (74.9%) | 3,763 / 10,942 (34.4%) | 99 of 112 projects |

In logic mode the same three lists catch 76.9%, 79.7% and 83.8%, with 33.8%,
34.4% and 43.2% of each list not driving.

Widening the low-float threshold trades catches for noise (levelled mode):

| Float threshold | 0 d | 2 d | 5 d | 10 d | 20 d |
|---|---|---|---|---|---|
| Caught | 65.3% | 70.5% | 74.9% | 79.5% | 83.7% |
| Listed but not driving | 27.8% | 30.3% | 34.4% | 42.6% | 49.4% |

Other findings:

- The critical path changed from one status date to the next in 212 of 1,262
  comparisons (levelled mode; 210 in logic mode).
- Final forecast slip against the baseline, levelled mode: median 10 working
  days (range -135 to 322); 67 projects finished late, 25 early. Against
  logic-only early dates the median is 51 days, because those dates ignore the
  time the plan had set aside for resources.
- Reading: watching the recalculated critical path instead of the baseline one
  caught about 10 percentage points more of the driving activities with a
  slightly smaller share of noise. A low-float list caught more again but a
  third of it was noise. On individual projects the baseline list was still
  as good as or better than the others in 72 of 112 cases, so the simple rule is
  often enough; it fails on the projects where the path moves.

**Timing** (`npm run bench`, Node 24.20.0 on an Apple-silicon Mac, on the
committed 6-project extract: 240 activities, 129 status periods):

| Step | Median |
|---|---|
| Baseline CPM, all 6 projects | 0.38 ms |
| Replay of all 129 status periods | 4.37 ms (34 us per period) |
| Full pipeline, all 6 projects | 6.31 ms |
| Load into SQLite (sql.js) | 43.9 ms, 942,080 bytes |
| One KPI query (6 KPI files) | 0.031 to 0.108 ms |
| Slippage table query | 0.894 ms |
| CPM on a synthetic random network of 100,000 activities and 185,679 links | 267.6 ms |

The whole study over 231 workbooks took 8.1 s, 7.7 s of it reading Excel.

## How to run

Needs Node 20 or later.

```bash
npm ci
npm test              # 262 tests, offline: hand-checked fixtures + committed real extract
npm run bench         # timing on the committed extract
npm run dev           # build the site data and open the page with Vite
npm run build         # static site in dist/

# full study on all projects (downloads 137 MB into data/raw/)
npm run fetch
npm run study         # rewrites data/derived/study.json and data/extract/projects.json

npm run screenshot    # docs/screenshot.png with headless Chrome (set CHROME_PATH)
```

The page takes `?project=C2013-03&period=7` in the URL. Click a KPI tile to see
and edit its SQL; `:code` and `:period` are filled in from the controls.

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
  recognised as such.
- **One calendar per project**, as in the files. Lags in weeks are read as
  working days per week times hours per day; the files do not say which
  convention the tool used.
- **The 112 studied projects are those in the collection that were tracked to
  completion.** The study says what happened in this collection, not in
  projects in general.
- **Data terms.** The DSLIB release has no licence file. Raw files are not
  committed; the six-project extract is derived data kept for offline tests
  and the demo, with credit to the authors. See [docs/DATA.md](docs/DATA.md).
- PV, EV and actual cost are used as recorded in the files; they are not
  recomputed.

Plans for the next steps are in [docs/ROADMAP.md](docs/ROADMAP.md).
