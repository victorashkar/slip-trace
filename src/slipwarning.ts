// Do the status-date quality indices warn that the finish will slip further?
//
// At each status date a signal either warns or not. The event is that the
// forecast finish slips by at least `minGrowthDays` more by the next status
// date. A signal is worth reading only if the slip grows more often after a
// warning than it does anyway (the base rate).
//
// Signals:
//   BEI below 0.95   fewer activities finished than the baseline had due
//   CPLI below 0.95  the remaining path is more than about 5% longer than the
//                    baseline allows. CPLI is the current slip divided into
//                    the remaining time, so it repeats a slip already shown.
//   slip grew        the slip grew since the previous status date (or is
//                    above zero at the first one): plain momentum, the
//                    signal to beat.
import type { PeriodState, ProjectModel } from './replay.js';
import { statusChecks } from './schedulequality.js';
import type { PeriodReport } from './slippage.js';

export interface StatusPoint {
  bei: number | null;
  cpli: number | null;
  slipDays: number;
  slipChangeDays: number;
  /** Every activity is finished: nothing left to slip. */
  complete: boolean;
}

/** One point per status date; `reports` is the slippage report of `states`. */
export function statusPoints(model: ProjectModel, states: PeriodState[], reports: PeriodReport[]): StatusPoint[] {
  return states.map((st, i) => {
    const [, bei, cpli] = statusChecks(model, st);
    return { bei: bei.value, cpli: cpli.value, slipDays: reports[i].slipDays, slipChangeDays: reports[i].slipChangeDays, complete: st.unfinished.size === 0 };
  });
}

export type SlipSignal = 'bei' | 'cpli' | 'slipGrew';
export const SLIP_SIGNALS: SlipSignal[] = ['bei', 'cpli', 'slipGrew'];
export const SLIP_SIGNAL_LABELS: Record<SlipSignal, string> = {
  bei: 'BEI below 0.95',
  cpli: 'CPLI below 0.95',
  slipGrew: 'Slip grew since the last status date',
};

/** DCMA's threshold for both indices. */
export const INDEX_LIMIT = 0.95;
/** Smallest growth in slip, working days, that counts as further slip. */
export const MIN_GROWTH_DAYS = 1;

export function warns(p: StatusPoint, signal: SlipSignal): boolean {
  if (signal === 'bei') return p.bei !== null && p.bei < INDEX_LIMIT;
  if (signal === 'cpli') return p.cpli !== null && p.cpli < INDEX_LIMIT;
  return p.slipChangeDays > 0;
}

export interface SlipWarningCounts {
  /** Consecutive status dates scored; the first still has unfinished work. */
  pairs: number;
  /** Pairs where the slip grew by at least the minimum by the second date. */
  grew: number;
  /** Pairs with a warning at the first date. */
  warned: number;
  /** Warnings followed by growth. */
  hits: number;
}

export function scoreSlipWarnings(points: StatusPoint[], signal: SlipSignal, minGrowthDays = MIN_GROWTH_DAYS): SlipWarningCounts {
  const out: SlipWarningCounts = { pairs: 0, grew: 0, warned: 0, hits: 0 };
  for (let i = 0; i + 1 < points.length; i++) {
    if (points[i].complete) continue;
    out.pairs++;
    const grew = points[i + 1].slipDays - points[i].slipDays >= minGrowthDays - 1e-9;
    const warned = warns(points[i], signal);
    if (grew) out.grew++;
    if (warned) out.warned++;
    if (grew && warned) out.hits++;
  }
  return out;
}

export function poolSlipWarnings(list: SlipWarningCounts[]): SlipWarningCounts {
  return list.reduce((t, c) => ({ pairs: t.pairs + c.pairs, grew: t.grew + c.grew, warned: t.warned + c.warned, hits: t.hits + c.hits }), { pairs: 0, grew: 0, warned: 0, hits: 0 });
}

/** Share of pairs where the slip grew: what warning at every date would score. */
export const baseRate = (c: SlipWarningCounts) => (c.pairs ? c.grew / c.pairs : null);
/** Share of warnings followed by further slip. */
export const precision = (c: SlipWarningCounts) => (c.warned ? c.hits / c.warned : null);
/** Share of further slips that had a warning at the date before. */
export const recall = (c: SlipWarningCounts) => (c.grew ? c.hits / c.grew : null);
