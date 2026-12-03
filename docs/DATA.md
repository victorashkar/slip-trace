# Data

## Source

DSLIB (Dynamic Scheduling Library), the empirical project database of the
Operations Research & Scheduling group at Ghent University, first described in:

> Batselier, J. & Vanhoucke, M. (2015). Construction and evaluation framework for a
> real-life project database. *International Journal of Project Management*, 33(3),
> 697-710. https://doi.org/10.1016/j.ijproman.2014.09.004

- Group page: https://www.projectmanagement.ugent.be/research/data/realdata
- Repository: https://github.com/MarioVanhoucke/DSLIB-Dynamic-Scheduling-Empirical-Project-Library
- Release used: `DSLIB_v3.4`, asset `DSLIB3.4.zip` (137,394,368 bytes,
  SHA-256 `19f87632c589f5d49f72b5f071992efc6379df2beb35f1efd3a60ac1381dc277`)
- Retrieved: 2026-12-03, by `npm run fetch` (`scripts/fetch.ts`), no sign-in needed.

Each project is a real project (construction, IT, event management and others)
collected by the group, exported from ProTrack to Excel. A workbook holds the
activity network and baseline schedule, the working calendar ("Agenda") and, for
tracked projects, one sheet per status period ("TP1", "TP2", ...) with actual
start, actual and remaining duration, percent complete, planned value, earned
value and actual cost for every activity.

The release also contains `DSLIB_Analysis_Sheet.xlsx`, one row per project
with descriptive indicators. The study reads two columns from its "DSLIB"
sheet (`src/analysissheet.ts`): **Sector** (for example "Construction
(commercial building)"; grouped by the part before the bracket) and **SP**,
the serial/parallel indicator of the network (1 = a single chain, near 0 =
almost everything in parallel), as computed by the authors, with the
**# activities** column. The study computes SP itself from each workbook's
links and groups projects by that value; the sheet's SP is used as a check
(178 of 189 agree to its two decimals, each difference is listed with its
cause in `data/derived/study.json` under `spCheck`). Only the sector and SP of
the studied projects appear in the committed results.

## Licence and terms

The repository and release carry **no licence file**. The README asks that the
2015 paper be cited whenever the data is used, and recommends citing Vanhoucke
(2023) *The illusion of control* and Vanhoucke (2024) *A quest for projects with
scarce resources* (both Springer) when the extended set is used. Because no open
licence is granted:

- the raw workbooks are **not committed**; `npm run fetch` downloads them into
  `data/raw/` (git-ignored);
- the repository commits only a small derived extract (`data/extract/`): the
  activities, links, calendar and status rows of a handful of projects, already
  converted to JSON, so the tests and the demo page run offline; and aggregate
  study results computed from all usable projects;
- the source is credited in the README, this file and the web page footer.

If the authors object to the extract, delete `data/extract/` and rebuild from
the fetched files; nothing else depends on it being in git.

## What is synthetic

Nothing in `data/` is generated. The test fixtures in `test/` are **synthetic**:
small hand-built networks whose answers were worked out by hand, and a
DSLIB-shaped workbook built in code (`test/helpers/workbook.ts`). They are
labelled as synthetic where they are defined.

## How the files are read

See `src/ingest.ts`. Points worth knowing:

- Durations and lags are text such as `22d 4h`, `2w 1d`, `1,5 days`. They are
  converted to working hours with the project's own calendar (hours per day from
  the Agenda sheet).
- Summary (WBS grouping) rows are recognised because another row's WBS code
  starts with theirs; they are not scheduled.
- A predecessor written as a bare number (`12`) is read as finish-to-start.
- Rows that cannot be read are skipped and listed with a reason, never guessed.
- An activity's total cost is the "Total Cost" column; the "Fixed Cost" column
  is the part charged when it starts. With that split, planned value rebuilt
  from the stored baseline dates matches the PV stored in the files to within
  1% of the budget in 1,390 of 1,514 status periods (`npm run study`); without
  it, in only about 70%.
- In the analysis sheet, an SP that is not a number between 0 and 1 is read as
  unknown; rows whose first cell is not a project code (C2011-01 style) are
  skipped.
