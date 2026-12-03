// Watch-list rule study.
//
// Question: if at each status date a coordinator watched only one list of
// activities, how many of the activities that in the end drove the finish date
// would they have been watching, and how much of the list was noise?
//
// Ground truth is the as-built driving path from the final status period, when
// every activity has actual dates. Each rule is scored at every earlier status
// date against the part of that path that was still unfinished then.
import { requiredStart, type Schedule } from './cpm.js';
import type { PeriodState, ProjectModel } from './replay.js';
import type { Link } from './types.js';

export type RuleName = 'baselineCritical' | 'currentCritical' | 'lowFloat';
export const RULES: RuleName[] = ['baselineCritical', 'currentCritical', 'lowFloat'];

export const RULE_LABELS: Record<RuleName, string> = {
  baselineCritical: 'Critical at baseline',
  currentCritical: 'Critical at the status date',
  lowFloat: 'Float at or below threshold',
};

export interface RuleCounts {
  /** Activities on the watch list. */
  flagged: number;
  /** Watch-list activities that are on the as-built driving path. */
  caught: number;
  /** Unfinished activities on the as-built driving path. */
  truth: number;
}

export interface PeriodScore {
  index: number;
  truth: string[];
  rules: Record<RuleName, RuleCounts>;
}

export interface ProjectStudy {
  code: string;
  asBuilt: string[];
  periods: PeriodScore[];
  totals: Record<RuleName, RuleCounts>;
}

/**
 * As-built driving path: from the activity that finished last, step back to the
 * predecessor that released it last (largest link requirement on its start),
 * until an activity with no predecessors. A gap between that release and the
 * actual start is charged to the predecessor, unless it is longer than
 * `maxGapH` working hours: then the start is taken as held by something
 * outside the network (a permit, a crew) and the trace stops there.
 */
export function asBuiltPath(s: Schedule, links: Link[], maxGapH = Infinity): string[] {
  const preds = new Map<string, Link[]>();
  for (const l of links) (preds.get(l.succ) ?? preds.set(l.succ, []).get(l.succ)!).push(l);
  let cur = [...s.byId.values()].reduce((a, b) => (b.ef > a.ef ? b : a));
  const path = [cur.id];
  const seen = new Set(path);
  for (;;) {
    let best: { id: string; req: number; ef: number } | undefined;
    for (const l of preds.get(cur.id) ?? []) {
      const p = s.byId.get(l.pred)!;
      const req = requiredStart(l, p.es, p.ef, cur.ef - cur.es);
      if (!best || req > best.req + 1e-9 || (Math.abs(req - best.req) <= 1e-9 && p.ef > best.ef)) best = { id: p.id, req, ef: p.ef };
    }
    if (!best || seen.has(best.id) || cur.es - best.req > maxGapH + 1e-9) break;
    seen.add(best.id);
    path.push(best.id);
    cur = s.byId.get(best.id)!;
  }
  return path.reverse();
}

export function isComplete(st: PeriodState): boolean {
  return st.unfinished.size === 0;
}

const zero = (): RuleCounts => ({ flagged: 0, caught: 0, truth: 0 });

export function studyProject(model: ProjectModel, states: PeriodState[], thresholdDays: number, maxGapDays = Infinity): ProjectStudy {
  const final = states[states.length - 1];
  if (!final || !isComplete(final)) throw new Error('last status period still has unfinished activities');
  const asBuilt = asBuiltPath(final.schedule, model.project.links, maxGapDays * model.hoursPerDay);
  const truthSet = new Set(asBuilt);
  const limit = thresholdDays * model.hoursPerDay + 1e-6;
  const totals = { baselineCritical: zero(), currentCritical: zero(), lowFloat: zero() };
  const periods: PeriodScore[] = [];
  for (const st of states) {
    if (st.unfinished.size === 0) continue;
    const cand = [...st.unfinished];
    const truth = cand.filter((id) => truthSet.has(id));
    const lists: Record<RuleName, string[]> = {
      baselineCritical: cand.filter((id) => model.baselineCritical.has(id)),
      currentCritical: cand.filter((id) => st.critical.has(id)),
      lowFloat: cand.filter((id) => st.schedule.byId.get(id)!.totalFloat <= limit),
    };
    const rules = {} as Record<RuleName, RuleCounts>;
    for (const r of RULES) {
      const c = { flagged: lists[r].length, caught: lists[r].filter((id) => truthSet.has(id)).length, truth: truth.length };
      rules[r] = c;
      totals[r].flagged += c.flagged;
      totals[r].caught += c.caught;
      totals[r].truth += c.truth;
    }
    periods.push({ index: st.period.index, truth, rules });
  }
  return { code: model.project.code, asBuilt, periods, totals };
}

export function catchRate(c: RuleCounts): number | null {
  return c.truth ? c.caught / c.truth : null;
}

export function falseAlarmRate(c: RuleCounts): number | null {
  return c.flagged ? (c.flagged - c.caught) / c.flagged : null;
}

export function addCounts(a: RuleCounts, b: RuleCounts): RuleCounts {
  return { flagged: a.flagged + b.flagged, caught: a.caught + b.caught, truth: a.truth + b.truth };
}

/** Counts of each rule summed over several projects or periods. */
export function poolRules(list: Record<RuleName, RuleCounts>[]): Record<RuleName, RuleCounts> {
  const out = Object.fromEntries(RULES.map((r) => [r, { flagged: 0, caught: 0, truth: 0 }])) as Record<RuleName, RuleCounts>;
  for (const x of list) for (const r of RULES) out[r] = addCounts(out[r], x[r]);
  return out;
}
