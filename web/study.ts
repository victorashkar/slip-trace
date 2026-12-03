// The watch-list study section: pooled results in both scheduling modes, the
// split by whether the critical path ever moved, and one row per project.
import type { Row } from '../src/db.js';
import { RULES, RULE_LABELS, catchRate, type RuleCounts, type RuleName } from '../src/rulestudy.js';
import { esc, pct, table } from './html.js';

type Rated = RuleCounts & { catchRate: number; falseAlarmRate: number };
interface Group { projects: number; pooled: Record<RuleName, Rated> }
export interface StudyProject { code: string; name: string; activities: number; periods: number; pathChanges: number; finalSlipDays: number; rules: Record<RuleName, RuleCounts> }
export interface ModeSummary {
  studied: number;
  activitiesStudied: number;
  periodsCompared: number;
  snapshotsScored: number;
  pathChangePeriods: number;
  pooled: Record<RuleName, Rated>;
  byPathMovement: { moved: Group; neverMoved: Group };
  asBuiltGapSensitivity: { maxGapDays: number | null; meanPathLength: number; pooled: Record<RuleName, Rated> }[];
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
    return `<tr><td>${ruleLabel(r, site.thresholdDays)}</td><td class="num">${a.caught} / ${a.truth} (${pct(a.catchRate)})</td><td class="num">${a.flagged - a.caught} / ${a.flagged} (${pct(a.falseAlarmRate)})</td><td class="num">${pct(b.catchRate)}</td><td class="num">${pct(b.falseAlarmRate)}</td></tr>`;
  }).join('');
  const { moved, neverMoved } = L.byPathMovement;
  const split = RULES.map(
    (r) =>
      `<tr><td>${ruleLabel(r, site.thresholdDays)}</td><td class="num">${pct(moved.pooled[r].catchRate)}</td><td class="num">${pct(moved.pooled[r].falseAlarmRate)}</td><td class="num">${pct(neverMoved.pooled[r].catchRate)}</td><td class="num">${pct(neverMoved.pooled[r].falseAlarmRate)}</td></tr>`,
  ).join('');
  return `<p class="hint">At every status date, each rule gives a watch list of unfinished activities. It is scored against the as-built driving path traced from the actual dates once the project was finished. Pooled over ${L.snapshotsScored} status snapshots of ${L.studied} real projects (${L.activitiesStudied} activities). The critical path changed from one status date to the next in ${L.pathChangePeriods} of ${L.periodsCompared} cases.</p>
  <table><thead><tr><th>Watch list</th><th class="num">Driving activities caught (levelled baseline)</th><th class="num">Not driving, on the list</th><th class="num">Caught (logic-only CPM)</th><th class="num">Not driving (logic-only)</th></tr></thead><tbody>${pooled}</tbody></table>
  <h3>When is the baseline list enough?</h3>
  <p class="hint">The same counts (levelled mode) split by whether the critical path ever changed between two status dates of the project. Where it never moved, the baseline list is about as good as recalculating; where it moved, recalculating catches more.</p>
  <table><thead><tr><th>Watch list</th><th class="num">Caught, path moved (${moved.projects} projects)</th><th class="num">Not driving, path moved</th><th class="num">Caught, never moved (${neverMoved.projects} projects)</th><th class="num">Not driving, never moved</th></tr></thead><tbody>${split}</tbody></table>
  <h3>Does the answer depend on how the as-built path is traced?</h3>
  <p class="hint">By default a gap between a predecessor's finish and its successor's actual start is charged to the predecessor. If a long gap is instead read as a hold-up from outside the network, the trace stops there: the path to catch gets shorter, every list catches more of it, and more of every list is noise. Levelled mode.</p>
  <table><thead><tr><th>Trace stops at gaps over</th><th class="num">Mean path length</th>${RULES.map((r) => `<th class="num">${RULE_LABELS[r]}: caught / not driving</th>`).join('')}</tr></thead><tbody>${L.asBuiltGapSensitivity
    .map((g) => `<tr><td>${g.maxGapDays === null ? 'never (default)' : `${g.maxGapDays} working days`}</td><td class="num">${g.meanPathLength}</td>${RULES.map((r) => `<td class="num">${pct(g.pooled[r].catchRate)} / ${pct(g.pooled[r].falseAlarmRate)}</td>`).join('')}</tr>`)
    .join('')}</tbody></table>
  <p class="hint">Computed by <code>npm run study</code> on DSLIB release data retrieved ${esc(site.retrieved)}; ${site.inventory.read} of ${site.inventory.files} workbooks readable. "Levelled" keeps unstarted work no earlier than its stored baseline start; "logic-only" uses classic CPM early dates.</p>`;
}

export function projectTableHtml(rows: Row[]): string {
  return table(rows, {
    cols: [
      ['code', 'Project'],
      ['name', 'Name'],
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
