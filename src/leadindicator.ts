// Early warning that the critical path is about to move.
//
// Question: at a status date, does the schedule already show which
// non-critical work will become critical by the next status date? Two signals,
// each with a float threshold k (working days), list unfinished activities that
// are not critical now:
// - "near-critical": total float at or below k;
// - "eroding": total float at or below k and smaller than at the previous
//   status date (or than in the baseline, at the first status date).
// The event is a path move to new work: at the next status date some activity
// is critical that was not critical before. A warning is a hit when its list
// names at least one of those activities.
import type { PeriodReport } from './slippage.js';

export type Signal = 'nearCritical' | 'eroding';
export const SIGNALS: Signal[] = ['nearCritical', 'eroding'];
export const SIGNAL_LABELS: Record<Signal, string> = {
  nearCritical: 'Non-critical, float at or below k',
  eroding: 'Non-critical, float at or below k and shrinking',
};

/** Activities the signal lists at report i. */
export function warningList(reports: PeriodReport[], i: number, signal: Signal, k: number): string[] {
  const prev = new Map((i > 0 ? reports[i - 1].activities : []).map((a) => [a.id, a.floatDays]));
  return reports[i].activities
    .filter((a) => a.status !== 'Finished' && !a.critical && a.floatDays <= k)
    .filter((a) => signal === 'nearCritical' || a.floatDays < (i > 0 ? prev.get(a.id)! : a.baselineFloatDays))
    .map((a) => a.id);
}

export interface WarningCounts {
  /** Pairs of consecutive status dates scored (the first has unfinished work). */
  pairs: number;
  /** Pairs where the path moved to new work at the second date. */
  moves: number;
  /** Pairs with a non-empty warning list at the first date. */
  warned: number;
  /** Moves whose new critical work was on the warning list at the date before. */
  named: number;
  /**
   * For each activity that became critical: on how many consecutive status
   * dates just before the move it was on the list (0 = not warned).
   */
  leadPeriods: number[];
}

export function scoreWarnings(reports: PeriodReport[], signal: Signal, k: number): WarningCounts {
  const out: WarningCounts = { pairs: 0, moves: 0, warned: 0, named: 0, leadPeriods: [] };
  const lists = reports.map((_, i) => new Set(warningList(reports, i, signal, k)));
  for (let i = 0; i + 1 < reports.length; i++) {
    if (reports[i].activities.every((a) => a.status === 'Finished')) continue;
    out.pairs++;
    const entered = reports[i + 1].entered;
    if (lists[i].size) out.warned++;
    if (!entered.length) continue;
    out.moves++;
    if (entered.some((id) => lists[i].has(id))) out.named++;
    for (const id of entered) {
      let lead = 0;
      while (i - lead >= 0 && lists[i - lead].has(id)) lead++;
      out.leadPeriods.push(lead);
    }
  }
  return out;
}

export function poolWarnings(list: WarningCounts[]): WarningCounts {
  return list.reduce(
    (t, c) => ({ pairs: t.pairs + c.pairs, moves: t.moves + c.moves, warned: t.warned + c.warned, named: t.named + c.named, leadPeriods: t.leadPeriods.concat(c.leadPeriods) }),
    { pairs: 0, moves: 0, warned: 0, named: 0, leadPeriods: [] },
  );
}

/** Share of path moves whose new critical work was named one status date ahead. */
export const namedRate = (c: WarningCounts) => (c.moves ? c.named / c.moves : null);
/** Share of warnings followed by a path move to work on the list. */
export const hitRate = (c: WarningCounts) => (c.warned ? c.named / c.warned : null);
