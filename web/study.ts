// The watch-list study section: pooled results in both scheduling modes, the
// split by whether the critical path ever moved, and one row per project.
import type { Row } from '../src/db.js';
import { SIGNAL_LABELS, type Signal } from '../src/leadindicator.js';
import type { PairedComparison } from '../src/pairedrules.js';
import { METHODS, METHOD_LABELS, type StageAccuracy } from '../src/durationforecast.js';
import { SLIP_SIGNAL_LABELS, type SlipSignal, type SlipWarningCounts } from '../src/slipwarning.js';
import { RULES, RULE_LABELS, catchRate, type RuleCounts, type RuleName } from '../src/rulestudy.js';
import { esc, pct, table } from './html.js';

type Rated = RuleCounts & { catchRate: number; falseAlarmRate: number };
interface Group { projects: number; pooled: Record<RuleName, Rated>; medianCatchRate: Record<RuleName, number | null> }
export interface StudyProject { code: string; name: string; sector: string; sp: number | null; activities: number; periods: number; pathChanges: number; finalSlipDays: number; rules: Record<RuleName, RuleCounts> }
export interface WarningSummary {
  signal: Signal;
  k: number;
  pairs: number;
  moves: number;
  warned: number;
  named: number;
  namedRate: number;
  hitRate: number;
  newCritical: number;
  listedAhead: { atLeast1: number; atLeast2: number; atLeast3: number };
}
interface GroupRow { group: string; projects: number; projectsPathMoved: number; periodsCompared: number; pathChanges: number; rules: Record<RuleName, Rated>; medianCatchRate: Record<RuleName, number | null> }
export interface ModeSummary {
  studied: number;
  activitiesStudied: number;
  periodsCompared: number;
  snapshotsScored: number;
  pathChangePeriods: number;
  pooled: Record<RuleName, Rated>;
  /** Median of the projects' own catch rates: one vote per project. */
  pooledMedianCatchRate: Record<RuleName, number | null>;
  byPathMovement: { moved: Group; neverMoved: Group };
  recalculatedVsBaseline: { all: PairedComparison; byLength: ({ band: string } & PairedComparison)[] };
  asBuiltGapSensitivity: { maxGapDays: number | null; meanPathLength: number; pooled: Record<RuleName, Rated> }[];
  earlyWarning: { projects: number; signals: WarningSummary[] };
  durationForecast: StageAccuracy[];
  slipWarning: { projects: number; signals: ({ signal: SlipSignal; baseRate: number; precision: number; recall: number } & SlipWarningCounts)[] };
  bySector: GroupRow[];
  byNetworkShape: GroupRow[];
  constructionByShape: GroupRow[];
  byLogicCheck: GroupRow[];
  perProject?: StudyProject[];
}
export interface StudySite { thresholdDays: number; retrieved: string; inventory: { files: number; read: number }; levelled: ModeSummary; logic: ModeSummary }

const ruleLabel = (r: RuleName, threshold: number) => `${RULE_LABELS[r]}${r === 'lowFloat' ? ` (${threshold} working days)` : ''}`;
const share = (x: number | null) => (x === null ? null : Math.round(1000 * x) / 10);

/** One row per studied project; catch rates in percent (null when nothing was left to catch). */
export function projectRows(list: StudyProject[], onlyMoved: boolean): Row[] {
  return list
    .filter((p) => !onlyMoved || p.pathChanges > 0)
    .map((p) => ({
      code: p.code,
      name: p.name,
      sector: p.sector,
      sp: p.sp,
      activities: p.activities,
      periods: p.periods,
      path_changes: p.pathChanges,
      final_slip_days: p.finalSlipDays,
      driving_to_catch: p.rules.baselineCritical.truth,
      baseline_critical_pct: share(catchRate(p.rules.baselineCritical)),
      critical_now_pct: share(catchRate(p.rules.currentCritical)),
      low_float_pct: share(catchRate(p.rules.lowFloat)),
    }));
}

export function studyHtml(site: StudySite): string {
  const L = site.levelled;
  const G = site.logic;
  const pooled = RULES.map((r) => {
    const a = L.pooled[r];
    const b = G.pooled[r];
    return `<tr><td>${ruleLabel(r, site.thresholdDays)}</td><td class="num">${a.caught} / ${a.truth} (${pct(a.catchRate)})</td><td class="num">${pct(L.pooledMedianCatchRate[r])}</td><td class="num">${a.flagged - a.caught} / ${a.flagged} (${pct(a.falseAlarmRate)})</td><td class="num">${pct(b.catchRate)} (${pct(G.pooledMedianCatchRate[r])})</td><td class="num">${pct(b.falseAlarmRate)}</td></tr>`;
  }).join('');
  const { moved, neverMoved } = L.byPathMovement;
  const split = RULES.map(
    (r) =>
      `<tr><td>${ruleLabel(r, site.thresholdDays)}</td><td class="num">${pct(moved.pooled[r].catchRate)} (${pct(moved.medianCatchRate[r])})</td><td class="num">${pct(moved.pooled[r].falseAlarmRate)}</td><td class="num">${pct(neverMoved.pooled[r].catchRate)} (${pct(neverMoved.medianCatchRate[r])})</td><td class="num">${pct(neverMoved.pooled[r].falseAlarmRate)}</td></tr>`,
  ).join('');
  return `<p class="hint">At every status date, each rule gives a watch list of unfinished activities. It is scored against the as-built driving path traced from the actual dates once the project was finished. Pooled over ${L.snapshotsScored} status snapshots of ${L.studied} real projects (${L.activitiesStudied} activities). The critical path changed from one status date to the next in ${L.pathChangePeriods} of ${L.periodsCompared} cases.</p>
  <table><thead><tr><th>Watch list</th><th class="num">Driving activities caught (levelled baseline)</th><th class="num">Median project caught</th><th class="num">Not driving, on the list</th><th class="num">Caught, logic-only CPM (median project)</th><th class="num">Not driving (logic-only)</th></tr></thead><tbody>${pooled}</tbody></table>
  <h3>When is the baseline list enough?</h3>
  <p class="hint">The same counts (levelled mode) split by whether the critical path ever changed between two status dates of the project. Where it never moved, the baseline list is about as good as recalculating. Where it moved, recalculating catches more of all driving activities pooled. The medians in brackets are taken separately for each list, so they do not compare the same project; the next table does.</p>
  <table><thead><tr><th>Watch list</th><th class="num">Caught, path moved (${moved.projects} projects; median)</th><th class="num">Not driving, path moved</th><th class="num">Caught, never moved (${neverMoved.projects} projects; median)</th><th class="num">Not driving, never moved</th></tr></thead><tbody>${split}</tbody></table>
  ${pairedHtml(L.recalculatedVsBaseline)}
  <h3>Does the answer depend on how the as-built path is traced?</h3>
  <p class="hint">By default a gap between a predecessor's finish and its successor's actual start is charged to the predecessor. If a long gap is instead read as a hold-up from outside the network, the trace stops there: the path to catch gets shorter, every list catches more of it, and more of every list is noise. Levelled mode.</p>
  <table><thead><tr><th>Trace stops at gaps over</th><th class="num">Mean path length</th>${RULES.map((r) => `<th class="num">${RULE_LABELS[r]}: caught / not driving</th>`).join('')}</tr></thead><tbody>${L.asBuiltGapSensitivity
    .map((g) => `<tr><td>${g.maxGapDays === null ? 'never (default)' : `${g.maxGapDays} working days`}</td><td class="num">${g.meanPathLength}</td>${RULES.map((r) => `<td class="num">${pct(g.pooled[r].catchRate)} / ${pct(g.pooled[r].falseAlarmRate)}</td>`).join('')}</tr>`)
    .join('')}</tbody></table>
  <h3>Does it depend on the sector or the shape of the network?</h3>
  <p class="hint">The same counts by sector and by the serial/parallel indicator (SP), computed from each network's links (it matches the DSLIB analysis sheet for 178 of 189 projects): SP is 1 for a single chain of activities and near 0 when most work runs in parallel. Sectors with fewer than 5 projects are pooled as "Other". Each rate is given twice: pooled over all driving activities (long projects weigh more) and, in brackets, the median of the projects' own rates (one vote per project). When the two disagree, a few large projects drive the pooled number. Levelled mode.</p>
  ${groupTable('Sector', L.bySector)}
  ${groupTable('Network shape', L.byNetworkShape)}
  <p class="hint">Most IT networks here are very parallel, so sector and shape overlap. Within the construction projects alone:</p>
  ${groupTable('Network shape, construction only', L.constructionByShape)}
  <p class="hint">By the logic check of the schedule quality table: a network passes when at most 5% of its activities lack a predecessor or a successor (beyond one start and one finish).</p>
  ${groupTable('Logic check', L.byLogicCheck)}
  ${earlyWarningHtml(L.earlyWarning)}
  ${slipWarningHtml(L.slipWarning)}
  ${forecastAccuracyHtml(L.durationForecast, G.durationForecast)}
  <p class="hint">Computed by <code>npm run study</code> on DSLIB release data retrieved ${esc(site.retrieved)}; ${site.inventory.read} of ${site.inventory.files} workbooks readable. "Levelled" keeps unstarted work no earlier than its stored baseline start; "logic-only" uses classic CPM early dates.</p>`;
}

function groupTable(label: string, groups: GroupRow[]): string {
  const rows = groups
    .map(
      (g) =>
        `<tr><td>${esc(g.group)}</td><td class="num">${g.projects}</td><td class="num">${g.projectsPathMoved}</td><td class="num">${g.pathChanges} / ${g.periodsCompared} (${pct(g.pathChanges / g.periodsCompared)})</td>${RULES.map((r) => `<td class="num">${pct(g.rules[r].catchRate)} (${pct(g.medianCatchRate[r])})</td>`).join('')}</tr>`,
    )
    .join('');
  return `<table><thead><tr><th>${esc(label)}</th><th class="num">Projects</th><th class="num">Path moved in</th><th class="num">Path changes / steps</th>${RULES.map((r) => `<th class="num">${esc(RULE_LABELS[r])}: caught, pooled (median project)</th>`).join('')}</tr></thead><tbody>${rows}</tbody></table>`;
}

function pairedHtml(v: ModeSummary['recalculatedVsBaseline']): string {
  const rows = [{ band: 'All projects', ...v.all }, ...v.byLength]
    .map(
      (g) =>
        `<tr><td>${esc(g.band)}</td><td class="num">${g.projects}</td><td class="num">${g.better}</td><td class="num">${g.same}</td><td class="num">${g.worse}</td><td class="num">${pct(g.medianDifference)}</td><td class="num">${g.netExtraCaught}</td><td>${g.largest.map((x) => `${esc(x.code)} ${x.extraCaught > 0 ? '+' : ''}${x.extraCaught}`).join(', ')}</td></tr>`,
    )
    .join('');
  return `<h3>Project by project: does recalculating the path help?</h3>
  <p class="hint">For each project, did the list of activities critical at the status date catch more, the same or fewer of its driving activities than the baseline critical list? Most projects tie, so the median difference is near zero, and three long projects give most of the pooled gain. Projects are grouped by their number of status periods, which a coordinator knows as the reporting goes on. Levelled mode.</p>
  <table><thead><tr><th>Projects</th><th class="num">Count</th><th class="num">Caught more</th><th class="num">Same</th><th class="num">Fewer</th><th class="num">Median difference</th><th class="num">Net extra caught</th><th>Largest extra catches</th></tr></thead><tbody>${rows}</tbody></table>`;
}

function earlyWarningHtml(w: ModeSummary['earlyWarning']): string {
  const { pairs, moves } = w.signals[0];
  const rows = w.signals
    .map(
      (s) =>
        `<tr><td>${esc(SIGNAL_LABELS[s.signal])}</td><td class="num">${s.k}</td><td class="num">${s.warned} (${pct(s.warned / s.pairs)})</td><td class="num">${s.named} / ${s.moves} (${pct(s.namedRate)})</td><td class="num">${pct(s.hitRate)}</td><td class="num">${pct(s.listedAhead.atLeast2 / s.newCritical)}</td></tr>`,
    )
    .join('');
  return `<h3>Can the schedule warn that the path is about to move?</h3>
  <p class="hint">At each status date, a signal lists unfinished non-critical work with float at or below k working days (optionally only if that float shrank since the last status date). It is scored against the next status date: did the path move to new work, and was that work on the list? ${w.projects} projects with two or more status dates; the path moved to new work in ${moves} of ${pairs} steps (${pct(moves / pairs)}), which is what a warning at every date would score. Levelled mode.</p>
  <table><thead><tr><th>Signal</th><th class="num">k (working days)</th><th class="num">Status dates with a warning</th><th class="num">Moves named one date ahead</th><th class="num">Warnings followed by a named move</th><th class="num">New critical work listed 2+ dates ahead</th></tr></thead><tbody>${rows}</tbody></table>`;
}

function slipWarningHtml(w: ModeSummary['slipWarning']): string {
  const { pairs, grew, baseRate } = w.signals[0];
  const rows = w.signals
    .map((s) => `<tr><td>${esc(SLIP_SIGNAL_LABELS[s.signal])}</td><td class="num">${s.warned} (${pct(s.warned / s.pairs)})</td><td class="num">${s.hits} (${pct(s.precision)})</td><td class="num">${s.hits} / ${s.grew} (${pct(s.recall)})</td></tr>`)
    .join('');
  return `<h3>Do BEI and CPLI warn that the finish will slip further?</h3>
  <p class="hint">At each status date a signal warns or not; it is scored against the next status date: did the forecast finish slip by at least one more working day? ${w.projects} projects; the slip grew in ${grew} of ${pairs} steps (${pct(baseRate)}), which is what a warning at every date would score. CPLI below 0.95 means the slip so far is more than about 5% of the remaining time, so it repeats a slip already shown. Levelled mode.</p>
  <table><thead><tr><th>Signal</th><th class="num">Status dates with a warning</th><th class="num">Followed by further slip</th><th class="num">Further slips warned of</th></tr></thead><tbody>${rows}</tbody></table>`;
}

function forecastAccuracyHtml(levelled: StageAccuracy[], logic: StageAccuracy[]): string {
  const rows = levelled
    .map((g, i) => `<tr><td>${esc(g.stage)}</td><td class="num">${g.dates}</td>${METHODS.map((m) => `<td class="num">${pct(g.medianError[m])} (${pct(g.meanError[m])})</td>`).join('')}<td class="num">${pct(logic[i].medianError.cpm)}</td></tr>`)
    .join('');
  return `<h3>Which forecast of the finish is closest?</h3>
  <p class="hint">At each status date of the studied projects, four forecasts of the total duration are set against the as-built duration. The error is a share of the as-built duration: median, and mean in brackets (a few early forecasts that divide by a tiny index pull the mean up). Stages by the share of the budget earned. Only dates where all four methods give a forecast are counted.</p>
  <table><thead><tr><th>Stage</th><th class="num">Status dates</th>${METHODS.map((m) => `<th class="num">${esc(METHOD_LABELS[m])}</th>`).join('')}<th class="num">CPM replay, logic-only mode</th></tr></thead><tbody>${rows}</tbody></table>`;
}

export function projectTableHtml(rows: Row[]): string {
  return table(rows, {
    cols: [
      ['code', 'Project'],
      ['name', 'Name'],
      ['sector', 'Sector'],
      ['sp', 'SP'],
      ['activities', 'Activities'],
      ['periods', 'Status periods'],
      ['path_changes', 'Path changes'],
      ['final_slip_days', 'Final slip (d)'],
      ['driving_to_catch', 'Driving to catch'],
      ['baseline_critical_pct', 'Baseline critical %'],
      ['critical_now_pct', 'Critical now %'],
      ['low_float_pct', 'Low float %'],
    ],
  });
}
