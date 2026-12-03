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
import { RULES, RULE_LABELS, addCounts, catchRate, falseAlarmRate, studyProject, type RuleCounts, type RuleName } from '../src/rulestudy.js';
import type { Mode } from '../src/replay.js';
import type { Project } from '../src/types.js';

const THRESHOLD_DAYS = 5;
const SENSITIVITY_DAYS = [0, 2, 5, 10, 20];
const EXTRACT_SIZE = 6;

const manifest = JSON.parse(readFileSync('data/raw/MANIFEST.json', 'utf8')) as { source: string; sha256: string; retrieved: string; excelDir: string };
const dir = manifest.excelDir;
const files = readdirSync(dir).filter((f) => f.endsWith('.xlsx')).sort();

const tally = (m: Record<string, number>, k: string) => (m[k] = (m[k] ?? 0) + 1);
const zero = (): RuleCounts => ({ flagged: 0, caught: 0, truth: 0 });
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
  const pooled = Object.fromEntries(RULES.map((r) => [r, zero()])) as Record<RuleName, RuleCounts>;
  let periodsCompared = 0;
  let pathChanges = 0;
  const perProject = studied.map((a) => {
    const s = a.study!;
    for (const r of RULES) pooled[r] = addCounts(pooled[r], s.totals[r]);
    // path changes are counted from the second period on (the first is compared with the baseline)
    const changes = a.reports.slice(1).filter((r) => r.criticalChanged).length;
    periodsCompared += a.reports.length - 1;
    pathChanges += changes;
    return {
      code: a.model.project.code,
      name: a.model.project.name,
      activities: a.model.project.activities.length,
      periods: a.reports.length,
      pathChanges: changes,
      finalSlipDays: a.reports[a.reports.length - 1].slipDays,
      slipByPeriod: a.reports.map((r) => r.slipDays),
      asBuiltLength: s.asBuilt.length,
      rules: s.totals,
    };
  });
  const sensitivity = SENSITIVITY_DAYS.map((days) => {
    let c = zero();
    for (const a of studied) c = addCounts(c, studyProject(a.model, a.states, days).totals.lowFloat);
    return { days, ...c, catchRate: round(catchRate(c) ?? NaN), falseAlarmRate: round(falseAlarmRate(c) ?? NaN) };
  });
  // per-project catch rate: how often each rule is the best or tied best
  const wins = Object.fromEntries(RULES.map((r) => [r, 0])) as Record<RuleName, number>;
  for (const p of perProject) {
    const best = Math.max(...RULES.map((r) => catchRate(p.rules[r]) ?? -1));
    for (const r of RULES) if ((catchRate(p.rules[r]) ?? -1) === best) wins[r]++;
  }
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
      pooled: Object.fromEntries(RULES.map((r) => [r, { ...pooled[r], catchRate: round(catchRate(pooled[r]) ?? NaN), falseAlarmRate: round(falseAlarmRate(pooled[r]) ?? NaN) }])),
      bestOrTiedBestCatchRate: wins,
      lowFloatThresholdSensitivity: sensitivity,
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

const result = {
  generatedBy: 'npm run study',
  source: manifest.source,
  sha256: manifest.sha256,
  retrieved: manifest.retrieved,
  thresholdDays: THRESHOLD_DAYS,
  inventory: { files: files.length, read: projects.length, readFailures, activitiesRead, rejectedRows },
  agreement,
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

console.log(`\n## Agreement with the stored baseline (${agreement.activities} activities)\n`);
console.log(`- finish reproduced from stored start + duration on the project calendar: ${agreement.durationMatches} (${pct(agreement.durationMatches / agreement.activities)})`);
for (const [k, v] of Object.entries(agreement.logic)) console.log(`- stored start ${k}: ${v} (${pct(v / agreement.activities)})`);
console.log(`- full CPM early start equal to stored start (logic mode): ${agreement.earlyStartMatchesLogicMode} (${pct(agreement.earlyStartMatchesLogicMode / agreement.activities)})`);

for (const [mode, R] of [['levelled', levelled.out], ['logic', logic.out]] as const) {
  console.log(`\n## Watch-list rules, ${mode} mode, threshold ${THRESHOLD_DAYS} working days (${R.studied} projects, pooled over status periods)\n`);
  console.log('| Rule | Driving activities caught | False alarms on the list | Best or tied-best catch rate (projects) |');
  console.log('|---|---|---|---|');
  for (const r of RULES) {
    const c = R.pooled[r] as RuleCounts & { catchRate: number; falseAlarmRate: number };
    console.log(`| ${RULE_LABELS[r]} | ${c.caught} / ${c.truth} (${pct(c.catchRate)}) | ${c.flagged - c.caught} / ${c.flagged} (${pct(c.falseAlarmRate)}) | ${R.bestOrTiedBestCatchRate[r]} of ${R.studied} |`);
  }
  console.log(`\nPeriods in which the critical path changed from the previous period: ${R.pathChangePeriods} of ${R.periodsCompared}`);
  console.log(`Final slip (working days): median ${R.finalSlipDays.median}, min ${R.finalSlipDays.min}, max ${R.finalSlipDays.max}; late ${R.finalSlipDays.late}, early ${R.finalSlipDays.early} of ${R.studied}`);
  console.log('\nLow-float threshold | caught | false alarms');
  for (const s of R.lowFloatThresholdSensitivity) console.log(`${s.days} d | ${pct(s.catchRate)} | ${pct(s.falseAlarmRate)}`);
}
console.log(`\nextract: ${chosen.join(', ')}`);
console.log(`time: ${result.seconds.total} s (reading workbooks ${result.seconds.readWorkbooks} s)`);
