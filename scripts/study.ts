// The measurement program. Reads every fetched DSLIB workbook, runs the whole
// pipeline in both scheduling modes and writes:
//   data/derived/study.json      aggregate results (committed)
//   data/extract/projects.json   a few real projects as JSON (committed, offline demo/tests)
// and prints the result tables used in the README.
//
//   npm run fetch && npm run study
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { IngestError, readProject } from '../src/ingest.js';
import { analyze, type Analysis } from '../src/pipeline.js';
import { compactProject, type ExtractFile } from '../src/extract.js';
import { readAnalysisSheet, spDifference } from '../src/analysissheet.js';
import { topology } from '../src/topology.js';
import { baselineChecks } from '../src/schedulequality.js';
import { SP_BANDS, median, medianCatchRates, sectorGroup, spBand, summarizeGroups } from '../src/projectgroups.js';
import { compareByLength, comparePaired } from '../src/pairedrules.js';
import { METHODS, METHOD_LABELS, accuracyByStage, plannedSpans, plannedValue, scoreProject } from '../src/durationforecast.js';
import { SLIP_SIGNALS, SLIP_SIGNAL_LABELS, baseRate, poolSlipWarnings, precision, recall, scoreSlipWarnings, statusPoints } from '../src/slipwarning.js';
import { SIGNALS, SIGNAL_LABELS, hitRate, namedRate, poolWarnings, scoreWarnings } from '../src/leadindicator.js';
import { RULES, RULE_LABELS, catchRate, falseAlarmRate, poolRules, studyProject, type RuleCounts, type RuleName } from '../src/rulestudy.js';
import type { Mode } from '../src/replay.js';
import type { Project } from '../src/types.js';

const THRESHOLD_DAYS = 5;
const SENSITIVITY_DAYS = [0, 2, 5, 10, 20];
// as-built trace: stop at a gap longer than this many working days (null = never stop)
const MAX_GAP_DAYS = [null, 20, 10, 5, 0];
const EXTRACT_SIZE = 6;
// early warning of a path move: float thresholds k in working days
const WARNING_DAYS = [2, 5, 10];

const manifest = JSON.parse(readFileSync('data/raw/MANIFEST.json', 'utf8')) as { source: string; sha256: string; retrieved: string; excelDir: string; analysisSheet?: string };
if (!manifest.analysisSheet) throw new Error('data/raw/MANIFEST.json does not name the analysis sheet: run "npm run fetch" again');
const facts = readAnalysisSheet(readFileSync(manifest.analysisSheet));
const dir = manifest.excelDir;
const files = readdirSync(dir).filter((f) => f.endsWith('.xlsx')).sort();

const tally = (m: Record<string, number>, k: string) => (m[k] = (m[k] ?? 0) + 1);
const pct = (x: number | null) => (x === null ? 'n/a' : `${(100 * x).toFixed(1)}%`);
const round = (x: number, d = 3) => Math.round(x * 10 ** d) / 10 ** d;

const readFailures: { code: string; reason: string }[] = [];
const rejectedRows: Record<string, number> = {};
const projects: Project[] = [];
let activitiesRead = 0;
const t0 = performance.now();
for (const f of files) {
  const code = f.slice(0, 8);
  const name = f.slice(9, -5);
  try {
    const p = readProject(code, name, readFileSync(`${dir}/${f}`));
    projects.push(p);
    activitiesRead += p.activities.length;
    for (const r of p.rejected) tally(rejectedRows, r.reason.replace(/"[^"]*"/g, '"..."'));
  } catch (e) {
    if (!(e instanceof IngestError)) throw e;
    readFailures.push({ code, reason: e.message });
  }
}
const readSeconds = (performance.now() - t0) / 1000;

// network shape computed from each workbook, checked against the authors' sheet
const spOf = new Map(projects.map((p) => [p.code, topology(p.activities.map((a) => a.id), p.links).sp]));
const spDifferences = projects.flatMap((p) => {
  const reason = spDifference(spOf.get(p.code)!, p.activities.length, p.links.length, facts.get(p.code));
  return reason ? [{ code: p.code, computed: round(spOf.get(p.code)!), sheet: facts.get(p.code)?.sp ?? null, reason }] : [];
});

function runMode(mode: Mode) {
  const networkFailures: { code: string; reason: string }[] = [];
  const notStudied: Record<string, number> = {};
  const analyses: Analysis[] = [];
  for (const p of projects) {
    const o = analyze(p, mode, THRESHOLD_DAYS);
    if (!o.ok) {
      networkFailures.push({ code: p.code, reason: o.reason });
      continue;
    }
    analyses.push(o.analysis);
    if (o.analysis.noStudy) tally(notStudied, o.analysis.noStudy);
  }
  const studied = analyses.filter((a) => a.study);
  let periodsCompared = 0;
  let pathChanges = 0;
  const perProject = studied.map((a) => {
    const s = a.study!;
    // path changes are counted from the second period on (the first is compared with the baseline)
    const changes = a.reports.slice(1).filter((r) => r.criticalChanged).length;
    periodsCompared += a.reports.length - 1;
    pathChanges += changes;
    const f = facts.get(a.model.project.code);
    return {
      code: a.model.project.code,
      name: a.model.project.name,
      sector: f ? sectorGroup(f.sector) : 'Unknown',
      sp: round(spOf.get(a.model.project.code)!),
      sheetSp: f?.sp ?? null,
      logicCheck: baselineChecks(a.model)[0].pass ? 'passed' : 'failed',
      activities: a.model.project.activities.length,
      periods: a.reports.length,
      pathChanges: changes,
      finalSlipDays: a.reports[a.reports.length - 1].slipDays,
      slipByPeriod: a.reports.map((r) => r.slipDays),
      asBuiltLength: s.asBuilt.length,
      rules: s.totals,
    };
  });
  const rated = (c: Record<RuleName, RuleCounts>) =>
    Object.fromEntries(RULES.map((r) => [r, { ...c[r], catchRate: round(catchRate(c[r]) ?? NaN), falseAlarmRate: round(falseAlarmRate(c[r]) ?? NaN) }]));
  const pooled = poolRules(perProject.map((p) => p.rules));
  const roundRates = (m: Record<RuleName, number | null>) => Object.fromEntries(RULES.map((r) => [r, m[r] === null ? null : round(m[r]!)]));
  const roundedMedians = (list: Record<RuleName, RuleCounts>[]) => roundRates(medianCatchRates(list));
  // does the answer depend on whether the path ever moved between status dates?
  const split = (moved: boolean) => {
    const group = perProject.filter((p) => p.pathChanges > 0 === moved);
    return { projects: group.length, pooled: rated(poolRules(group.map((p) => p.rules))), medianCatchRate: roundedMedians(group.map((p) => p.rules)) };
  };
  const sensitivity = SENSITIVITY_DAYS.map((days) => {
    const c = poolRules(studied.map((a) => studyProject(a.model, a.states, days).totals)).lowFloat;
    return { days, ...c, catchRate: round(catchRate(c) ?? NaN), falseAlarmRate: round(falseAlarmRate(c) ?? NaN) };
  });
  const asBuiltGap = MAX_GAP_DAYS.map((gap) => {
    const runs = studied.map((a) => studyProject(a.model, a.states, THRESHOLD_DAYS, gap ?? Infinity));
    return {
      maxGapDays: gap,
      meanPathLength: round(runs.reduce((n, r) => n + r.asBuilt.length, 0) / runs.length, 1),
      pooled: rated(poolRules(runs.map((r) => r.totals))),
    };
  });
  // per-project catch rate: how often each rule is the best or tied best
  const wins = Object.fromEntries(RULES.map((r) => [r, 0])) as Record<RuleName, number>;
  for (const p of perProject) {
    const best = Math.max(...RULES.map((r) => catchRate(p.rules[r]) ?? -1));
    for (const r of RULES) if ((catchRate(p.rules[r]) ?? -1) === best) wins[r]++;
  }
  // recalculated path against the baseline list, project by project, overall and by project length
  const paired = perProject.map((p) => ({ code: p.code, periods: p.periods, a: p.rules.baselineCritical, b: p.rules.currentCritical }));
  const roundPaired = <T extends { medianDifference: number | null; differenceOfMedians: number | null }>(x: T) => ({
    ...x,
    medianDifference: x.medianDifference === null ? null : round(x.medianDifference),
    differenceOfMedians: x.differenceOfMedians === null ? null : round(x.differenceOfMedians),
  });
  const recalculatedVsBaseline = { all: roundPaired(comparePaired(paired)), byLength: compareByLength(paired).map(roundPaired) };
  // the same counts by sector and by network shape (serial/parallel indicator)
  const grouped = (key: (p: (typeof perProject)[number]) => string, order?: string[], list = perProject) =>
    summarizeGroups(
      list.map((p) => ({ group: key(p), periodsCompared: p.periods - 1, pathChanges: p.pathChanges, rules: p.rules })),
      undefined,
      order,
    ).map((g) => ({ ...g, rules: rated(g.rules), medianCatchRate: roundRates(g.medianCatchRate) }));
  const bySector = grouped((p) => p.sector);
  const byNetworkShape = grouped((p) => spBand(p.sp), SP_BANDS);
  // shape inside the largest sector, so that sector cannot explain the difference
  const constructionByShape = grouped((p) => spBand(p.sp), SP_BANDS, perProject.filter((p) => p.sector === 'Construction'));
  // does a closed network (few loose ends) change the answer?
  const byLogicCheck = grouped((p) => `logic check ${p.logicCheck}`, ['logic check passed', 'logic check failed']);
  // early warning: every project with two or more status periods, finished or not
  const tracked = analyses.filter((a) => a.reports.length >= 2);
  const earlyWarning = {
    projects: tracked.length,
    signals: SIGNALS.flatMap((signal) =>
      WARNING_DAYS.map((k) => {
        const c = poolWarnings(tracked.map((a) => scoreWarnings(a.reports, signal, k)));
        const lead = (n: number) => c.leadPeriods.filter((x) => x >= n).length;
        return {
          signal,
          k,
          pairs: c.pairs,
          moves: c.moves,
          warned: c.warned,
          named: c.named,
          namedRate: round(namedRate(c) ?? NaN),
          hitRate: round(hitRate(c) ?? NaN),
          newCritical: c.leadPeriods.length,
          listedAhead: { atLeast1: lead(1), atLeast2: lead(2), atLeast3: lead(3) },
        };
      }),
    ),
  };
  // does BEI or CPLI at a status date warn that the slip grows by the next one?
  const points = tracked.map((a) => statusPoints(a.model, a.states, a.reports));
  const slipWarning = {
    projects: tracked.length,
    signals: SLIP_SIGNALS.map((signal) => {
      const c = poolSlipWarnings(points.map((p) => scoreSlipWarnings(p, signal)));
      return { signal, ...c, baseRate: round(baseRate(c) ?? NaN), precision: round(precision(c) ?? NaN), recall: round(recall(c) ?? NaN) };
    }),
  };
  // forecast of the as-built duration at each status date: CPM replay against earned value and earned schedule
  const roundMethods = (m: Record<string, number | null>) => Object.fromEntries(Object.entries(m).map(([k, v]) => [k, v === null ? null : round(v)]));
  const durationForecast = accuracyByStage(studied.flatMap((a) => scoreProject(a.model, a.states))).map((g) => ({ ...g, meanError: roundMethods(g.meanError), medianError: roundMethods(g.medianError) }));
  const finals = perProject.map((p) => p.finalSlipDays).sort((a, b) => a - b);
  return {
    analyses,
    out: {
      scheduled: analyses.length,
      networkFailures,
      notStudied,
      studied: studied.length,
      activitiesStudied: studied.reduce((n, a) => n + a.model.project.activities.length, 0),
      periodsCompared,
      snapshotsScored: studied.reduce((n, a) => n + a.study!.periods.length, 0),
      pathChangePeriods: pathChanges,
      finalSlipDays: { median: finals[Math.floor(finals.length / 2)], min: finals[0], max: finals[finals.length - 1], late: finals.filter((x) => x > 0).length, early: finals.filter((x) => x < 0).length },
      pooled: rated(pooled),
      pooledMedianCatchRate: roundedMedians(perProject.map((p) => p.rules)),
      byPathMovement: { moved: split(true), neverMoved: split(false) },
      bestOrTiedBestCatchRate: wins,
      recalculatedVsBaseline,
      lowFloatThresholdSensitivity: sensitivity,
      asBuiltGapSensitivity: asBuiltGap,
      earlyWarning,
      slipWarning,
      durationForecast,
      bySector,
      byNetworkShape,
      constructionByShape,
      byLogicCheck,
      perProject,
    },
  };
}

const levelled = runMode('levelled');
const logic = runMode('logic');

// agreement with the stored files (mode-independent except early-start matches)
const agreement = { activities: 0, durationMatches: 0, logic: {} as Record<string, number>, earlyStartMatchesLogicMode: 0 };
for (const a of levelled.analyses) {
  agreement.activities += a.agreement.activities;
  agreement.durationMatches += a.agreement.durationMatches;
  for (const [k, v] of Object.entries(a.agreement.logic)) agreement.logic[k] = (agreement.logic[k] ?? 0) + v;
}
for (const a of logic.analyses) agreement.earlyStartMatchesLogicMode += a.agreement.earlyStartMatches;

// planned value rebuilt from the baseline dates and costs against the value stored in each status period
const pvAgreement = { periods: 0, within1PctOfBudget: 0 };
for (const a of levelled.analyses) {
  const spans = plannedSpans(a.model);
  const bac = spans.reduce((n, s) => n + s.cost, 0);
  for (const st of a.states) {
    let stored = 0;
    for (const r of st.status.values()) stored += r.pv;
    pvAgreement.periods++;
    if (Math.abs(stored - plannedValue(spans, st.statusH - a.model.startH)) <= 0.01 * bac) pvAgreement.within1PctOfBudget++;
  }
}

// DCMA-style checks of every scheduled baseline network (mode-independent but for float)
const quality = levelled.analyses.map((a) => baselineChecks(a.model));
const scheduleQuality = {
  projects: quality.length,
  passed: Object.fromEntries(quality[0].map((c, i) => [c.name, quality.filter((q) => q[i].pass).length])),
  medianShare: Object.fromEntries(quality[0].map((c, i) => [c.name, round(median(quality.map((q) => q[i].value).filter((v): v is number => v !== null))!)])),
  allSixPassed: quality.filter((q) => q.every((c) => c.pass !== false)).length,
};

const result = {
  generatedBy: 'npm run study',
  source: manifest.source,
  sha256: manifest.sha256,
  retrieved: manifest.retrieved,
  thresholdDays: THRESHOLD_DAYS,
  inventory: { files: files.length, read: projects.length, readFailures, activitiesRead, rejectedRows },
  agreement,
  pvAgreement,
  scheduleQuality,
  spCheck: { projects: projects.length, agree: projects.length - spDifferences.length, differences: spDifferences },
  levelled: levelled.out,
  logic: logic.out,
  seconds: { readWorkbooks: round(readSeconds, 1), total: round((performance.now() - t0) / 1000, 1) },
};
mkdirSync('data/derived', { recursive: true });
writeFileSync('data/derived/study.json', JSON.stringify(result, null, 1) + '\n');

// extract: real projects with a moderate size, a few status periods and at least one path change
const chosen = levelled.out.perProject
  .filter((p) => p.activities >= 15 && p.activities <= 90 && p.periods >= 5 && p.periods <= 30 && p.pathChanges > 0)
  .sort((a, b) => b.pathChanges - a.pathChanges || a.code.localeCompare(b.code))
  .slice(0, EXTRACT_SIZE)
  .map((p) => p.code)
  .sort();
const extract: ExtractFile = {
  source: manifest.source,
  release: manifest.source.split('/').pop()!,
  retrieved: manifest.retrieved,
  note: 'Derived from the DSLIB workbooks by scripts/study.ts. Cite Batselier & Vanhoucke (2015), see docs/DATA.md.',
  projects: projects.filter((p) => chosen.includes(p.code)).map(compactProject),
};
mkdirSync('data/extract', { recursive: true });
writeFileSync('data/extract/projects.json', JSON.stringify(extract) + '\n');

// ---- print the tables ----
const L = levelled.out;
console.log(`\n## Data used (release ${extract.release}, retrieved ${manifest.retrieved})\n`);
console.log(`- workbooks: ${files.length}; read: ${projects.length}; not readable: ${readFailures.length}`);
const failTally: Record<string, number> = {};
for (const f of readFailures) tally(failTally, f.reason);
for (const [k, v] of Object.entries(failTally)) console.log(`  - ${v} x ${k}`);
console.log(`- activities read: ${activitiesRead}; rows skipped while reading: ${Object.values(rejectedRows).reduce((a, b) => a + b, 0)}`);
for (const [k, v] of Object.entries(rejectedRows)) console.log(`  - ${v} x ${k}`);
console.log(`- scheduled without network errors: ${L.scheduled}; network errors: ${L.networkFailures.length}`);
for (const f of L.networkFailures) console.log(`  - ${f.code}: ${f.reason}`);
console.log(`- used in the rule study: ${L.studied} projects, ${L.activitiesStudied} activities`);
for (const [k, v] of Object.entries(L.notStudied)) console.log(`  - not studied, ${k}: ${v}`);
const bandMoved = L.perProject.filter((p) => spBand(p.sp) !== spBand(p.sheetSp)).map((p) => p.code);
console.log(`\n## SP computed from the workbook against the analysis sheet\n`);
console.log(`- agree to two decimals: ${result.spCheck.agree} of ${projects.length}`);
for (const d of spDifferences) console.log(`  - ${d.code}: ${d.computed} here, ${d.sheet} in the sheet; ${d.reason}`);
console.log(`- studied projects whose SP band differs from the sheet's: ${bandMoved.length ? bandMoved.join(', ') : 'none'}`);

console.log(`\n## Schedule quality (DCMA-style checks on ${scheduleQuality.projects} baseline networks)\n`);
for (const [name, n] of Object.entries(scheduleQuality.passed)) console.log(`- ${name}: ${n} pass; median share ${scheduleQuality.medianShare[name]}`);
console.log(`- all six passed: ${scheduleQuality.allSixPassed}`);

console.log(`\n## Agreement with the stored baseline (${agreement.activities} activities)\n`);
console.log(`- finish reproduced from stored start + duration on the project calendar: ${agreement.durationMatches} (${pct(agreement.durationMatches / agreement.activities)})`);
for (const [k, v] of Object.entries(agreement.logic)) console.log(`- stored start ${k}: ${v} (${pct(v / agreement.activities)})`);
console.log(`- planned value rebuilt from baseline dates and costs within 1% of the budget of the stored value: ${pvAgreement.within1PctOfBudget} of ${pvAgreement.periods} status periods`);
console.log(`- full CPM early start equal to stored start (logic mode): ${agreement.earlyStartMatchesLogicMode} (${pct(agreement.earlyStartMatchesLogicMode / agreement.activities)})`);

for (const [mode, R] of [['levelled', levelled.out], ['logic', logic.out]] as const) {
  console.log(`\n## Watch-list rules, ${mode} mode, threshold ${THRESHOLD_DAYS} working days (${R.studied} projects, pooled over status periods)\n`);
  console.log('| Rule | Driving activities caught | Median project caught | False alarms on the list | Best or tied-best catch rate (projects) |');
  console.log('|---|---|---|---|---|');
  for (const r of RULES) {
    const c = R.pooled[r] as RuleCounts & { catchRate: number; falseAlarmRate: number };
    console.log(`| ${RULE_LABELS[r]} | ${c.caught} / ${c.truth} (${pct(c.catchRate)}) | ${pct(R.pooledMedianCatchRate[r])} | ${c.flagged - c.caught} / ${c.flagged} (${pct(c.falseAlarmRate)}) | ${R.bestOrTiedBestCatchRate[r]} of ${R.studied} |`);
  }
  for (const [label, g] of [['path moved at least once', R.byPathMovement.moved], ['path never moved', R.byPathMovement.neverMoved]] as const) {
    const rates = RULES.map((r) => `${RULE_LABELS[r]} ${pct(g.pooled[r].catchRate)} caught (median project ${pct(g.medianCatchRate[r])}), ${pct(g.pooled[r].falseAlarmRate)} not driving`);
    console.log(`- ${label} (${g.projects} projects): ${rates.join('; ')}`);
  }
  const pv = R.recalculatedVsBaseline;
  console.log(`\nCritical at the status date against critical at baseline, project by project (${pv.all.projects} projects with driving work to catch)\n`);
  console.log('| Projects | Caught more | Same | Fewer | Median of per-project differences | Difference of the two medians | Net extra caught | Largest extra catches |');
  console.log('|---|---|---|---|---|---|---|---|');
  for (const g of [{ band: 'all', ...pv.all }, ...pv.byLength])
    console.log(`| ${g.band} (${g.projects}) | ${g.better} | ${g.same} | ${g.worse} | ${pct(g.medianDifference)} | ${pct(g.differenceOfMedians)} | ${g.netExtraCaught} | ${g.largest.map((x) => `${x.code} ${x.extraCaught}`).join(', ')} |`);
  console.log(`\nPeriods in which the critical path changed from the previous period: ${R.pathChangePeriods} of ${R.periodsCompared}`);
  console.log(`Final slip (working days): median ${R.finalSlipDays.median}, min ${R.finalSlipDays.min}, max ${R.finalSlipDays.max}; late ${R.finalSlipDays.late}, early ${R.finalSlipDays.early} of ${R.studied}`);
  console.log('\nAs-built trace stops at gaps over | mean path length | ' + RULES.map((r) => `${RULE_LABELS[r]} caught / not driving`).join(' | '));
  for (const g of R.asBuiltGapSensitivity)
    console.log(`${g.maxGapDays === null ? 'never' : `${g.maxGapDays} d`} | ${g.meanPathLength} | ${RULES.map((r) => `${pct(g.pooled[r].catchRate)} / ${pct(g.pooled[r].falseAlarmRate)}`).join(' | ')}`);
  for (const [title, groups] of [['sector', R.bySector], ['network shape', R.byNetworkShape], ['network shape, construction only', R.constructionByShape], ['logic check', R.byLogicCheck]] as const) {
    console.log(`\nBy ${title} | projects | path moved in | path changes / steps | ${RULES.map((r) => `${RULE_LABELS[r]} caught`).join(' | ')}`);
    for (const g of groups)
      console.log(`${g.group} | ${g.projects} | ${g.projectsPathMoved} | ${g.pathChanges} / ${g.periodsCompared} (${pct(g.pathChanges / g.periodsCompared)}) | ${RULES.map((r) => `${g.rules[r].caught} / ${g.rules[r].truth} (${pct(g.rules[r].catchRate)}; median ${pct(g.medianCatchRate[r])})`).join(' | ')}`);
  }
  const W = R.earlyWarning;
  const first = W.signals[0];
  console.log(`\nEarly warning of a path move (${W.projects} projects, ${first.pairs} pairs of status dates, ${first.moves} moves to new work = ${pct(first.moves / first.pairs)} of pairs)`);
  console.log('| Signal | k | Dates with a warning | Moves named one date ahead | Warnings followed by a named move | New critical activities listed at least 1 / 2 / 3 dates ahead |');
  console.log('|---|---|---|---|---|---|');
  for (const w of W.signals)
    console.log(
      `| ${SIGNAL_LABELS[w.signal]} | ${w.k} | ${w.warned} (${pct(w.warned / w.pairs)}) | ${w.named} / ${w.moves} (${pct(w.namedRate)}) | ${pct(w.hitRate)} | ${[w.listedAhead.atLeast1, w.listedAhead.atLeast2, w.listedAhead.atLeast3].map((n) => pct(n / w.newCritical)).join(' / ')} of ${w.newCritical} |`,
    );
  const S = R.slipWarning;
  console.log(`\nWarning of further slip by the next status date (${S.projects} projects, ${S.signals[0].pairs} pairs, slip grew by 1+ working day in ${S.signals[0].grew} = ${pct(S.signals[0].baseRate)})`);
  console.log('| Signal | Dates with a warning | Followed by further slip | Further slips warned of |');
  console.log('|---|---|---|---|');
  for (const w of S.signals) console.log(`| ${SLIP_SIGNAL_LABELS[w.signal]} | ${w.warned} (${pct(w.warned / w.pairs)}) | ${w.hits} (${pct(w.precision)}) | ${w.hits} / ${w.grew} (${pct(w.recall)}) |`);
  console.log(`\nForecast of the as-built duration, error as a share of it (projects ${R.studied}; dates where all methods forecast): mean / median`);
  console.log(`| Stage | Status dates | ${METHODS.map((m) => METHOD_LABELS[m]).join(' | ')} |`);
  console.log(`|---|---|${METHODS.map(() => '---').join('|')}|`);
  for (const g of R.durationForecast) console.log(`| ${g.stage} | ${g.dates} | ${METHODS.map((m) => `${pct(g.meanError[m])} / ${pct(g.medianError[m])}`).join(' | ')} |`);
  console.log('\nLow-float threshold | caught | false alarms');
  for (const s of R.lowFloatThresholdSensitivity) console.log(`${s.days} d | ${pct(s.catchRate)} | ${pct(s.falseAlarmRate)}`);
}
console.log(`\nextract: ${chosen.join(', ')}`);
console.log(`time: ${result.seconds.total} s (reading workbooks ${result.seconds.readWorkbooks} s)`);
