# How it works

This page explains every calculation in plain words, using a small made-up
(synthetic) project that you can check with pencil and paper. The same project
is used in the tests (`test/helpers/handproject.ts`), so the numbers below are
the numbers the code is tested against.

## 1. The example project

Eight activities. Each one can start only when the ones listed before it have
finished ("finish-to-start" links). Durations are in working days.

| Activity | Duration | Must wait for |
|---|---|---|
| A | 3 | - |
| B | 4 | A |
| C | 2 | A |
| D | 5 | B |
| E | 3 | C |
| F | 4 | C |
| G | 2 | D and E |
| H | 3 | F and G |

```
        +--> B(4) --> D(5) ----+
A(3) ---+                      +--> G(2) --+
        +--> C(2) --+--> E(3) -+           +--> H(3)
                    +--> F(4) -------------+
```

## 2. Forward pass: the earliest dates

Walk from left to right. An activity's **early start (ES)** is the latest early
finish among the activities it waits for (0 if it waits for none). Its **early
finish (EF)** is ES + duration.

| Activity | ES | EF | How |
|---|---|---|---|
| A | 0 | 3 | starts the project |
| B | 3 | 7 | after A (3) |
| C | 3 | 5 | after A (3) |
| D | 7 | 12 | after B (7) |
| E | 5 | 8 | after C (5) |
| F | 5 | 9 | after C (5) |
| G | 12 | 14 | after D (12) and E (8): the later one, 12 |
| H | 14 | 17 | after F (9) and G (14): the later one, 14 |

The project can finish at day **17** at the earliest.

## 3. Backward pass: the latest dates

Walk from right to left, starting from the finish (17). An activity's **late
finish (LF)** is the earliest late start among the activities waiting for it
(17 if none wait for it). Its **late start (LS)** is LF - duration.

| Activity | LF | LS | How |
|---|---|---|---|
| H | 17 | 14 | ends the project |
| G | 14 | 12 | H must start by 14 |
| F | 14 | 10 | H must start by 14 |
| E | 12 | 9 | G must start by 12 |
| D | 12 | 7 | G must start by 12 |
| C | 9 | 7 | E by 9, F by 10: the earlier one, 9 |
| B | 7 | 3 | D must start by 7 |
| A | 3 | 0 | B by 3, C by 7: the earlier one, 3 |

## 4. Float and the critical path

- **Total float** = LS - ES (or LF - EF): how many days an activity can slip
  before it moves the project finish.
- **Free float**: how many days it can slip before it delays the next activity.

| Activity | Total float | Free float |
|---|---|---|
| A | 0 | 0 |
| B | 0 | 0 |
| C | 4 | 0 |
| D | 0 | 0 |
| E | 4 | 4 |
| F | 5 | 5 |
| G | 0 | 0 |
| H | 0 | 0 |

C has 4 days of total float but no free float: if C slips, E and F slip with
it, even though the finish does not move yet.

The **critical path** is the chain of activities with zero total float:
**A - B - D - G - H**. Any delay on it delays the project by the same amount.

## 5. Other link types and lags

Real schedules use four kinds of link. With predecessor P and successor S:

| Link | Meaning | Rule for S |
|---|---|---|
| FS (finish-to-start) | S starts after P finishes | ES(S) >= EF(P) + lag |
| SS (start-to-start) | S starts after P starts | ES(S) >= ES(P) + lag |
| FF (finish-to-finish) | S finishes after P finishes | EF(S) >= EF(P) + lag |
| SF (start-to-finish) | S finishes after P starts | EF(S) >= ES(P) + lag |

A **lag** is a wait (+2d: two working days later); a negative lag (a "lead")
lets S overlap P. Example from the tests: P takes 5 days, S takes 3 days, link
SS+2: S may start on day 2 and finishes on day 5.

## 6. Working calendars

Durations count **working time**, not calendar time. The DSLIB files carry each
project's calendar: which hours of the day are worked (usually 08:00-12:00 and
13:00-17:00, so 8 hours), which weekdays, and holidays. The code converts every
date into "working hours since the start" and back. Example checked in the
tests against a real DSLIB file: an activity of 22 days 4 hours starting Friday
5 August 2011 08:00, with Monday 15 August a holiday, ends Wednesday 7
September 2011 at 12:00.

## 7. Replaying status periods

The real projects were tracked: at each **status date** someone recorded, for
every activity, whether it was not started, started or finished, its actual
start, and how much work was left. At each status date the code recalculates the
schedule:

- finished work keeps its actual dates;
- started work keeps its actual start and ends after its remaining duration,
  counted from the status date;
- work not started cannot start before the status date, and follows the links.

In the example, F is late to start:

| Status date | What happened | Forecast finish | Slip | Critical (unfinished) |
|---|---|---|---|---|
| end of day 5 | A, C done; B half done | 17 | 0 | B, D, G, H |
| end of day 9 | B done; D started; E overran (1 day left); F not started | 17 | 0 | D, G, H |
| end of day 12 | D, E done; F still not started | 19 | **2** | **F**, H |
| end of day 20 | all done | 19 | 2 | - |

At day 12, F can start at 12 at the earliest and takes 4 days, so H can only
start at 16 and ends at 19. F was **not** on the baseline critical path (it
had 5 days of float) and now drives the finish: the critical path changed.

## 8. The slippage report

For each status date it shows, in working days:

- **start / finish variance**: forecast (or actual) date minus baseline date;
- **moved since last**: how far the forecast finish of the activity moved since
  the previous status date;
- **float now** and **float used** (baseline float minus float now);
- **path changes**: activities that joined or left the critical path since the
  previous status date (work that simply finished is not counted as leaving),
  and the **drivers**: activities on the current driving path whose finish moved
  later. In the example at day 12: F joined, G left, and F and H moved the
  finish.

### Why the finish is where it is

The page also answers "why this date?" by walking the **driving path** back
from the activity that finishes last. For each step it says what fixed that
activity's start, in this order of preference when two things give the same
time:

1. **actual dates**: work already started or finished keeps its real start;
2. **a link**: "starts when B finishes", "starts when F starts + 3 d lag",
   "cannot finish before F finishes" (for FF and SF links). When two links give
   the same time, the predecessor that finishes later is named;
3. **its planned start**, in levelled mode, kept as "not earlier than";
4. **the status date**: not started yet, so it cannot start in the past.

At day 12 in the example the answer is two rows: F "not started by the status
date, so it can start no earlier than day 12", and H "starts when F finishes".
That is the whole reason the finish is day 19 and not 17. At day 5 the path is
A (finished), B (in progress, 2 days left), then D, G, H, each starting when
the one before it finishes.

### The network view

The same driving path can be drawn as boxes and arrows. Each activity on the
path is a red box in the top row; each activity linked directly to one of
them (something it waits for, or something that waits for it) is a box
below, with its float written in it, the smallest float on top. The columns
are the levels from section 9 (how many activities must come before this one
among those drawn), so arrows always point right.

At day 9 in the example the top row is D (in progress), G, H. Below are the
activities linked to them: F with 1 day of float (it feeds H), E with 2 days
(it feeds G), and B, finished (it fed D). F is the box to watch: one day of
delay and it is critical, which is what happens at day 12. A coordinator
reads the view as "which neighbour is closest to taking over the path?".

If an activity on the path has no links at all in the file, the view says
so: its dates come from the plan or the status date, not from other work, and
a delay elsewhere cannot reach it. That is a planning gap worth fixing, not a
fact about the project.

## 9. The watch-list study

A coordinator cannot watch everything. Three simple rules for "what to watch":

1. activities critical in the **baseline**;
2. activities critical **now** (recalculated at the status date);
3. activities with **float at or below a threshold** now (5 working days).

To score them we need to know which activities really drove the finish. Once
the project is complete, the code traces the **as-built driving path**: start
from the activity that finished last and step back to the predecessor that
released it last, until the start. In the example that is **A - C - F - H**.

The trace charges a waiting gap to the predecessor: in the example F could
have started on day 5 when C finished, but started on day 12, and the 7 days
are put on C's account. If F was really waiting for something outside the
plan (a permit, a crew), C did not drive anything. The study therefore also
reruns with the trace stopping at any gap longer than 20, 10, 5 or 0 working
days (with a 5-day limit the example path is just F - H) and reports whether
the ranking of the three lists changes.

At each status date, the rule's list is compared with the part of that path not
yet finished:

| Status date | Still-to-do driving activities | Baseline critical (caught / listed) | Critical now | Float <= 5 days |
|---|---|---|---|---|
| day 5 | F, H | 1 / 4 (B, D, G, H) | 1 / 4 (B, D, G, H) | 2 / 6 |
| day 9 | F, H | 1 / 3 (D, G, H) | 1 / 3 (D, G, H) | 2 / 5 |
| day 12 | F, H | 1 / 2 (G, H) | 2 / 2 (F, H) | 2 / 3 |
| **Total** | 6 | **3 of 6 caught; 6 of 9 listed were not driving** | **4 of 6; 5 of 9** | **6 of 6; 8 of 14** |

- **catch rate** = caught / driving activities (higher is better);
- **false-alarm share** = listed but not driving / listed (lower is better).

The wider list catches more but costs more attention. The study runs the same
count over 112 real projects; the README reports what it found.

Counts are **pooled** by adding them up, not by averaging each project's rate:
a project with 300 driving activities to catch weighs more than one with 3.
Every table therefore also gives the **median project**: each project's own
catch rate, sorted, and the middle one taken, so every project has one vote.
The two answer different questions. Pooled: "of all the driving work in the
collection, how much did the list catch?". Median: "how well did the list
do on a typical project?". On the real data they seem to disagree: pooled,
the recalculated path beats the baseline list by about 10 points, while its
median rate is about 5 points below the baseline list's median rate.

That second comparison is a trap. The median of list A's rates and the median
of list B's rates usually come from two different projects, so their
difference says nothing about any one project. The fair question is paired:
take each project, subtract its baseline-list rate from its recalculated-list
rate, and look at those differences. A small example with three projects of
20 driving activities each:

| Project | Baseline list caught | Recalculated list caught | Difference |
|---|---|---|---|
| X | 12 (60%) | 13 (65%) | +5 points |
| Y | 14 (70%) | 15 (75%) | +5 points |
| Z | 16 (80%) | 2 (10%) | -70 points |

Median of the baseline rates: 70%. Median of the recalculated rates: 65%. So
"the median project does 5 points worse". Yet two of the three projects did
better, and the median difference is +5 points. On the real data the paired
answer is plain: in 65 of 111 projects the two lists caught exactly the same
activities, 27 did better with the recalculated list and 19 worse, and three
long projects give 841 of the 954 extra activities caught pooled. The page
shows this table, split by how many status periods a project has: only with
more than 20 does the recalculated list win clearly more often than it loses
(`src/pairedrules.ts`).
The page also splits the projects into two groups: those where the critical
path changed between two status dates at least once, and those where it never
did. That answers "when is the simple baseline list good enough?": if the path
has not moved, the baseline list and the recalculated list are nearly the same
list. A coordinator can see which group a project is in as the status dates
come in, because the page marks every period where the path changed.

### By sector and by network shape

The same counts are added up per group of projects. Two groupings:

- **sector**, as the DSLIB authors recorded it (construction, IT,
  engineering; groups under 5 projects are pooled as "Other");
- **network shape**, from the serial/parallel indicator **SP** defined by
  Vanhoucke and co-authors (2008). Think
  of a project as a set of lanes: SP is 1 when all activities sit in one lane,
  one after another, and near 0 when almost all of them run side by side. The
  example in section 1 has 5 "steps" from start to finish (A; then B, C;
  then D, E, F; then G; then H) for 8 activities. The authors' formula is
  SP = (steps - 1) / (activities - 1) = (5 - 1) / (8 - 1) = 0.57, so it is
  slightly more serial than parallel.

  To find the steps, give every activity a **level**: 1 if nothing comes
  before it, otherwise one more than the highest level among the activities
  that come before it. The number of steps is the highest level. Link types
  and lags do not matter here, only who follows whom. The code computes SP
  this way from each workbook (`src/topology.ts`) and compares it with the
  number the authors printed in their analysis sheet: they agree for 178 of
  189 projects, and the study prints each difference with its likely cause
  (most often the sheet counts a different number of activities than the
  workbook holds).

Why shape should matter: in a chain there is one path, so it cannot move. With
many parallel lanes, any lane that slips can overtake the others. The real
data agrees: the more parallel the network, the more often the path moved and
the less the baseline list caught (README, Results).

Rates are pooled inside each group the same way as for all projects: add the
caught and to-catch counts, then divide once. That gives a project with 800
driving activities 40 times the weight of one with 20, so each group also
shows the **median** of its projects' own rates, where every project counts
once. When the two numbers disagree, a few big projects are behind the pooled
one. In the IT group that is exactly what happened: one large project pulled
the pooled baseline rate down to 16.5% while the median IT project was at 50%
(both tested in `test/projectgroups.test.ts`).

### Can the schedule warn that the path is about to move?

The study above shows the baseline list works until the path moves. So the
next question is whether a coordinator can see a move coming. Two signals,
each with a float limit k (working days), list unfinished work that is **not**
critical yet:

- **near-critical**: float at or below k;
- **shrinking**: float at or below k *and* smaller than at the previous status
  date (or than in the baseline, at the first one).

A signal is scored at each status date against the next one: did some work
become critical that was not critical before (the path "moved to new work"),
and was that work on the list?

In the example (k = 5), unfinished non-critical work and its float is: day 5:
E 4, F 5 (the same as in the baseline); day 9: E 2, F 1; day 12: G 2 (G had 0
at day 9). F becomes critical at day 12.

| Status date | Near-critical list | Shrinking list | Path moved to new work by the next date? |
|---|---|---|---|
| day 5 | E, F | none (no float has fallen yet) | no |
| day 9 | E, F | E, F | yes: F |
| day 12 | G | none (G's float grew) | no |

Near-critical warned three times and was right once (1 in 3), but it had F on
its list two status dates ahead. Shrinking warned once and was right (1 in
1), one date ahead. On the real projects the pattern holds: shrinking float
is right about 4 times in 10, near-critical float about 1 in 10, which is no
better than warning every time. Shrinking float almost never shows a move more
than one status date ahead. These counts are in
`test/leadindicator.test.ts`.

## 10. Two ways to read the baseline

The stored DSLIB baselines are not always the earliest dates the logic allows:
about a third of activities start later, most likely because the planner
levelled resources or set dates by hand. The code offers two modes:

- **levelled** (default): unstarted work starts no earlier than its stored
  baseline start, so slip is measured against the plan the team actually set;
- **logic**: classic CPM early dates only; slip then includes the time the plan
  had already allowed for resources, so it is larger.

### Plan check: where the stored plan and the logic disagree

For the selected project the page compares each stored baseline start with
the start its links require from the stored dates of its predecessors. Three
outcomes:

- **matches logic**: it starts the moment its predecessors allow;
- **later than logic**: something else held it back (a crew booked later, a
  date typed by hand). Its real float is smaller than a pure CPM calculation
  says, which is what levelled mode accounts for;
- **earlier than logic**: the stored plan breaks one of its own links, for
  example a task planned to start the day before the task it waits for ends.
  Reporting against such a plan overstates slip later, so it is worth fixing.

Each row names the predecessor that sets the logic date. Example (the test in
`test/plancheck.test.ts`): if F were stored to start on day 7 instead of day
5, the check says "later than logic, 2 working days, set by C" (C finishes at
the end of day 4, so F could start on day 5).

### Schedule quality: can this schedule be trusted?

Before reporting from a schedule, project control teams test it. A common
test is the DCMA 14-point assessment (from the US Defense Contract
Management Agency). The page runs the nine points the DSLIB files allow:

| Check | What is counted | Passes when |
|---|---|---|
| Logic | activities with no predecessor or no successor, apart from one start and one finish | at most 5% |
| Leads | links with a negative lag | none |
| Lags | links with a positive lag | at most 5% |
| Relationship types | links that are finish-to-start | at least 90% |
| High float | activities with more than 44 working days of float | at most 5% |
| High duration | activities longer than 44 working days | at most 5% |
| Missed tasks | activities due by the status date (baseline finish) that finished late or are not finished | at most 5% |
| BEI | activities finished divided by activities due by the status date | at least 0.95 |
| CPLI | working days from the status date to the baseline finish, divided by working days to the forecast finish | at least 0.95 |

The example passes the first six: A is the only start, H the only finish,
all 9 links are plain finish-to-start, and no float or duration is over 44
days. At day 12 it fails the last three:

- due by day 12 are A, C, B, E, F and D (6). E finished on day 10 instead of
  8 and F has not started: **missed 2 of 6 = 33%**;
- 5 activities are finished (A, B, C, D, E): **BEI = 5 / 6 = 0.83**, so work
  is being finished more slowly than planned;
- the baseline finish is 5 working days away (day 17), the forecast 7 (day
  19): **CPLI = 5 / 7 = 0.71**. Below 1 means the remaining work has to go
  faster than planned to finish on time.

Not checked: hard date constraints and resources (the files do not have
them), negative float (no deadline is imposed, so lateness shows as slip
instead), invalid dates and the critical path test.

The logic check matters most here. An activity with no successor can slip
without moving anything after it, so the critical path cannot show it. Of
the 189 real networks only 51 pass the logic check; in the study, the
recalculated critical path did much better on the 16 projects that pass
(README, Results). These counts are in `test/schedulequality.test.ts`.

**Do BEI and CPLI tell you the slip will get worse?** A report that says
"BEI 0.83" is useful only if it says something about the next report. The
study (`src/slipwarning.ts`) treats each index as a warning: below 0.95 at a
status date, does the forecast finish slip by at least one more working day by
the next one? It compares that with the simplest rule a coordinator has: "the
slip grew since last time". In the example:

| Status date | BEI | CPLI | Slip (days) | Slip grows by the next date? |
|---|---|---|---|---|
| 1 (day 5) | 1.00 | 1.00 | 0 | no |
| 2 (day 9) | 0.60 | 1.00 | 0 | yes, to 2 |
| 3 (day 12) | 0.83 | 0.71 | 2 | no |
| 4 (finished) | 1.00 | none | 2 | |

BEI warns at dates 2 and 3: one of the two warnings comes true, and it caught
the only further slip before it appeared. CPLI and "slip grew" only warn at
date 3, after the slip is already there, and nothing follows. On the real
projects it is the other way round: BEI and CPLI are below 0.95 at most status
dates and are right about 3 times in 10, against a base rate of 2.5 in 10,
while "slip grew" is right about 5 times in 10 (README, Results). One worked
example cannot show which rule is better; it only lets you check the counting.

## 11. The KPIs and their SQL

All KPIs are SQL queries in `sql/` over five tables (`project`, `activity`,
`link`, `period`, `activity_period`), plus `period_change` (path changes) and
`driving_step` (the "why" rows above). The same query runs
in the build step and in the browser.

| KPI | Plain words | Example (synthetic project, day 9) |
|---|---|---|
| Planned value (PV) | the budget of the work that should be done by now | 1,800 |
| Earned value (EV) | the budget of the work that is actually done | 1,340 |
| Schedule variance (SV) | EV - PV; negative = behind | -460 |
| SPI | EV / PV; 1.0 = on plan, 0.74 = 74% of the planned work done | 0.744 |
| Milestone hit rate | of milestones due by now, how many were met on time | - |
| Overdue activities | unfinished past the baseline finish, or not started past the baseline start | E (1 day past finish), F (start 4 days late) |
| Float erosion | float used since the baseline, largest first | F 4 days, E 2 days |
| Early warning | not critical yet, float at or below 5 days and smaller than at the last status date (section 9) | F (5 to 1), E (4 to 2) |
| Finish slip | forecast finish minus baseline finish | 0 days (2 days at day 12) |

In the real files PV, EV and actual cost are taken as recorded for each
activity at each status date; the SQL only adds them up.

## 12. The printed status report

"Print status report" turns the selected status date into one A4 page for a
weekly meeting. Its first paragraph is built from the numbers above, in this
order: the forecast finish and how far it is from the baseline finish; how
much that changed since the previous status date; which activities joined or
left the critical path; and the reason the driving path starts where it does.
For the example at day 12 it reads:

> Forecast finish 2011-09-01, 2 working days later than the baseline finish
> 2011-08-30; +2 working days since the last status date. Critical path: F
> joined; G left. The driving path now starts at F (Activity F): Not started by
> the status date 2011-08-23, so it can start no earlier than 2011-08-24.

Below it are the KPI tiles, the "why" rows, and the five unfinished activities
furthest behind their baseline finish (at day 12: F 7 days, H 2 days; G is on
time, so it is not listed). This exact text is checked in `test/report.test.ts`.

## 13. Typing your own SQL

The SQL box runs one statement against the same SQLite data as the tiles.
`:code` and `:period` are replaced by the selected project and status date. If
the box is empty, the statement has an error, or there is a second statement
after a semicolon, the page says so instead of showing an empty table. Every
query runs inside a savepoint that is rolled back afterwards, so even a
`DELETE` cannot change what the rest of the page shows. Every table has a CSV
button; the file opens in a spreadsheet.

## 14. Your own status update ("what if")

A coordinator often hears news before it is in the plan: "F will take 6
days, not 4", or "the steel for F arrives on the 23rd, it cannot start
before". The what-if panel lets you type a new **remaining duration**
(working days) for any activity not finished at the selected status date, and
a **cannot start before** date for any activity not yet started, and
recalculates the schedule from that date with the same rules as section 7. It shows the forecast finish before and after, the change, which
activities joined or left the critical path, and the new "why" rows. Nothing
is saved: the stored data and the rest of the page stay as they were.

At day 9 in the example the remaining work is D 3, E 1, F 4, G 2 and H 3 days,
and the finish is day 17. Check two changes by hand:

- **F takes 6 days.** F cannot start before the status date (day 9), so it
  ends on day 15; H waits for F and ends on day 18. The finish moves **1 day
  later**. F joins the critical path; D and G now have 1 day of float and
  leave it.
- **D needs only 1 more day.** D ends on day 10. What happens next depends on
  the mode from section 10:
  - *levelled*: G is held to its planned start, day 12, so the finish stays at
    day 17. D simply gains 2 days of float. Finishing early does not help if
    the next crew is booked for a fixed date.
  - *logic*: G starts on day 10 (when D and E are done), but H must also wait
    for F, which ends on day 13; H runs 13-16 and the finish comes **1 day
    earlier**. F becomes critical.

A start date works like the planned start in levelled mode: the activity
starts on the later of that date and what its links allow. The status date
in the example is the end of Thu 18 Aug 2011, so F could start on Fri 19 Aug
(day 9):

- **F cannot start before Tue 23 Aug (day 11).** F runs 11-15, H 15-18: the
  finish moves **1 day later** in both modes, and the "why" row for F reads
  "Cannot start before 2011-08-23, the date entered in the what-if".
- **F cannot start before Mon 22 Aug (day 10).** F runs 10-14, exactly when G
  ends, so the finish does not move; but F has used its last day of float and
  is now critical. A delay inside the float is free once, not twice.
- A date on a weekend means the next working day; a date on or before the
  status date is refused, because unstarted work already cannot start in the
  past.

On a real project the same arithmetic holds: on C2013-03 at the 7th status
date, activity 753 drives the finish and could start Fri 1 Dec 2006; "not
before Mon 11 Dec" moves the finish 6 working days.

The panel shows both modes side by side for this reason: the levelled answer
is what the published plan supports today; the logic answer is what could be
gained if the later work were re-planned to start as soon as its predecessors
allow. Typed durations must be a number of working days, 0 or more ("2,5" is
read as 2.5); dates come from the date picker. An empty duration box, a
negative or non-numeric value, a date that is not after the status date, a
start date for work already started, or a finished activity gets a message
naming the activity. These cases are in
`test/whatif.test.ts`.

## 15. Forecasting the finish four ways

The critical path replay forecasts the finish from the network: each
unfinished activity's reported remaining duration, pushed through the links.
Earned value management forecasts it from money: how much of the budget's
worth of work is done against how much should be done. The page shows both
at every status date, and the study checks which comes closer to the real
finish (`src/durationforecast.ts`).

Terms, in the example (budget 100 per day of work, 2,600 in all; planned
duration **PD = 17 days**):

- **Planned value (PV)** at a date: the budget of the work the baseline
  planned to have done by then. An activity's budget builds up evenly over its
  planned days; in the real files a "fixed cost" part is charged on the day it
  starts (checked against the PV stored in the files below).
- **Earned value (EV)**: the budget of the work actually done.
- **SPI** = EV / PV.
- **Earned schedule (ES)**: the day on which the plan expected to have earned
  today's EV. If 1,700 is earned and the plan reached 1,700 on day 8.5, then
  ES = 8.5 days, whatever today's date is.
- **SPI(t)** = ES / AT, with AT the actual time since the start.

At the end of day 12 (AT = 12 days), EV = 1,700 and PV = 2,100. Find ES by
hand: by the end of day 8 the plan had A 300 + B 400 + C 200 + D 100 + E 300 +
F 300 = 1,600; on day 9 only D and F were planned to add value, 50 each per
day, so the missing 100 takes half a day: **ES = 8.5 days**, SPI(t) = 8.5 / 12
= 0.71. Then:

| Method | Formula | Forecast duration | Error against the real 19 days |
|---|---|---|---|
| Critical path replay | finish of the recalculated schedule | 19 days | 0 |
| Planned duration / SPI | 17 / (1,700 / 2,100) | 21 days | 2 days (10.5%) |
| Earned schedule, rest at plan pace | AT + (PD - ES) = 12 + (17 - 8.5) | 20.5 days | 1.5 days (7.9%) |
| Earned schedule, rest at current pace | PD / SPI(t) = 17 / 0.71 | 24 days | 5 days (26.3%) |

When is each one right?

- **SPI** has a known flaw: at the end every budget is earned, so EV = PV and
  SPI returns to 1.0 even for a late project. After the last activity the
  example has SPI 1.0, and PD / SPI says 17 days for a project that took 19.
  Earned schedule was invented (Lipke, 2003) to fix that: it measures being
  behind in time, not money.
- **Earned schedule at plan pace** assumes the delay so far is kept but the
  rest goes as planned; **at current pace** assumes the rest is as slow as
  the work so far. Early in a project the current pace divides by a small,
  noisy index and can be far off.
- **The critical path replay** knows things earned value cannot: which work
  is late (a late activity off the critical path does not delay the finish)
  and what the team reports is still to do. It needs a network with sound
  logic and honest remaining durations.

On the 112 real projects (README, Results) the replay was the closest in
levelled mode at every stage, with earned schedule at plan pace close behind
and SPI far behind. In logic-only mode, which ignores the plan's own
resource timing, earned schedule at plan pace beat the replay. So the network
forecast is the better one only when the network matches how the work is
really sequenced; earned schedule needs no network at all and is a good
check against it. These numbers are in `test/durationforecast.test.ts`.

