# Design: slip-trace

## Problem
A program or project coordinator reports every period what slipped, whether it moves the finish date and where to act. Teams often watch the baseline critical path, but the path can move once work starts. slip-trace is a web app that computes the critical path for real completed or tracked projects, replays their status periods, and produces a slippage report with SQL KPI queries shown beside each number. It then measures how often watching only the baseline critical path would have missed an activity that later drove the finish date, compared with watching the recalculated path or low-float activities. It uses public research data and presents no employer's work. Results are reported as found, including any case where the simple rule is good enough.

Target roles: Entry-level and intern roles in program coordination or management, project coordination and control, product operations, business operations and business analysis.

## Data (real, public)
- OR&AS real-life project database (Batselier and Vanhoucke), Ghent University Operations Research and Scheduling group: activity networks, baseline schedules and tracking periods of real projects: https://www.projectmanagement.ugent.be/research/data/realdata (Published free for research use with citation of the authors. No standard open licence is assumed: check the terms and the no-sign-in download before building, fetch with a script, do not commit the raw files, and credit the source in the app and README.)

## Architecture
data-pipeline; UI: interactive-static-site; stack: TypeScript, SQL, SQLite (build step and sql.js in the browser), SheetJS for reading the Excel project files, SVG Gantt and network drawing without a chart library, Vite, Vitest, GitHub Actions and GitHub Pages

## Modules
- fetch: downloads the project files, records checksums and the retrieval date
- ingest: parses activities, durations, calendars, predecessor links with type and lag, and tracking periods; rejects bad rows with a stated reason
- cpm: forward and backward pass, total and free float, all four link types, working calendars, cycle detection
- replay: recalculates the remaining schedule at each status date from actual and remaining durations
- slippage: start and finish variance, float consumed, path changes between periods, which activities moved the finish
- kpi-sql: named .sql files for milestone hit rate, schedule variance, SPI, overdue activities and float erosion
- rule-study: scores watch-list rules (baseline critical, current critical, float below a threshold) against the activities that actually drove delay
- web: project picker, period slider, Gantt with baseline ghost bars and critical path, slippage table, editable SQL panel, one-page status report to print
- docs/HOW_IT_WORKS.md: the forward and backward pass worked by hand on a small network, and each KPI in plain words

## Results to measure
- Share of finish-driving activities caught by each watch-list rule, with counts per project and pooled
- Share of flagged activities that did not affect the finish (false alarms) for each rule
- Number of status periods in which the critical path changed from the previous one
- Agreement between computed early start and finish dates and the dates stored in the source files, with every mismatch listed by cause
- Project finish slip in working days against baseline, per period
- Number of projects and activities used and excluded, with exclusion reasons

## Tests
- Hand-calculated network of about eight activities: early and late dates, total and free float, and critical path match the worked sheet
- Hand-checked cases for each link type (FS, SS, FF, SF), positive and negative lag, and weekends or holidays
- A cycle or a missing predecessor is reported by name and does not produce a schedule
- Replay of a small hand-built project with one late non-critical activity that becomes critical gives the expected slip and path change
- Each SQL KPI returns hand-computed values on a tiny fixture database
- The same query gives identical results in the build step and in the browser
- Rule-study catch rate and false alarm rate match a hand-counted example
- Property test: no activity starts before its predecessor constraints allow, and total float on the driving path is zero when no deadline is imposed

## Demo
A static page showing one real project: a period slider moves through status dates while the Gantt shows baseline ghost bars, current bars and the critical path in a contrasting colour. An activity that was not critical at baseline is highlighted when it takes over the path. Beside it are the slippage table, KPI tiles that open their SQL, and a summary table comparing the three watch-list rules across all projects. The screenshot is the Gantt at the period where the path changes.
