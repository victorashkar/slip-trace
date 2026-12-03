// Forecasting the project duration at a status date, four ways.
//
// - CPM replay: the forecast finish of the recalculated schedule (replay.ts).
// - SPI: planned duration / SPI, with SPI = earned value / planned value. Known
//   flaw: at the end EV reaches the budget and PV too, so SPI returns to 1 even
//   for a late project.
// - Earned schedule (Lipke, 2003): ES is the time at which the baseline planned
//   to have earned what has been earned now. SPI(t) = ES / AT, with AT the
//   actual time since the start. Two forecasts:
//     ES, plan pace:     AT + (PD - ES)    the rest goes as planned
//     ES, current pace:  PD / SPI(t)       the rest goes at the pace so far
//
// Time is in working hours from the project start. The planned-value curve is
// built from the stored baseline dates the way the DSLIB files build it: an
// activity's fixed cost is charged when it starts and the rest accrues evenly
// over its baseline working hours.
import { median } from './projectgroups.js';
import type { PeriodState, ProjectModel } from './replay.js';

export interface PlannedSpan {
  es: number;
  ef: number;
  cost: number;
  /** Charged at `es`. */
  fixedCost: number;
}

/** Stored baseline spans relative to the project start, in working hours. */
export function plannedSpans(model: ProjectModel): PlannedSpan[] {
  const at = (serial: number) => model.cal.toOffset(serial) - model.startH;
  return model.project.activities.map((a) => ({ es: at(a.baselineStart), ef: Math.max(at(a.baselineStart), at(a.baselineFinish)), cost: a.cost, fixedCost: a.fixedCost }));
}

/** Working hours from the start to the stored baseline finish: the plan the planned-value curve comes from. */
export function plannedDuration(model: ProjectModel): number {
  return model.cal.toOffset(model.project.baselineFinish) - model.startH;
}

/** Cumulative planned value at time t (working hours from the start). */
export function plannedValue(spans: PlannedSpan[], t: number): number {
  let pv = 0;
  for (const s of spans) {
    if (t < s.es) continue;
    if (t >= s.ef) pv += s.cost;
    else pv += s.fixedCost + ((s.cost - s.fixedCost) * (t - s.es)) / (s.ef - s.es);
  }
  return pv;
}

/**
 * Earned schedule: the earliest time at which the planned value reaches `ev`,
 * found by bisection (the curve never falls; it jumps where fixed costs fall
 * due). Capped at the planned duration once the whole budget is earned.
 */
export function earnedSchedule(spans: PlannedSpan[], ev: number, plannedDuration: number): number {
  const bac = spans.reduce((n, s) => n + s.cost, 0);
  if (ev >= bac - 1e-9) return plannedDuration;
  if (plannedValue(spans, 0) >= ev) return 0;
  let lo = 0;
  let hi = plannedDuration;
  for (let i = 0; i < 60; i++) {
    const mid = (lo + hi) / 2;
    if (plannedValue(spans, mid) >= ev) hi = mid;
    else lo = mid;
  }
  return hi;
}

export type Method = 'cpm' | 'spi' | 'esPlanPace' | 'esCurrentPace';
export const METHODS: Method[] = ['cpm', 'spi', 'esPlanPace', 'esCurrentPace'];
export const METHOD_LABELS: Record<Method, string> = {
  cpm: 'CPM replay',
  spi: 'Planned duration / SPI',
  esPlanPace: 'Earned schedule, rest at plan pace',
  esCurrentPace: 'Earned schedule, rest at current pace',
};

export interface DurationForecast {
  /** Actual time since the start, working hours. */
  at: number;
  pv: number;
  ev: number;
  es: number;
  spi: number | null;
  spiT: number | null;
  /** Forecast total duration by method, working hours; null when the method has nothing to divide by. */
  forecast: Record<Method, number | null>;
}

export function forecastAt(model: ProjectModel, spans: PlannedSpan[], st: PeriodState): DurationForecast {
  const pd = plannedDuration(model);
  const at = st.statusH - model.startH;
  let ev = 0;
  for (const r of st.status.values()) ev += r.ev;
  const pv = plannedValue(spans, at);
  const es = earnedSchedule(spans, ev, pd);
  const spi = pv > 0 ? ev / pv : null;
  const spiT = at > 0 ? es / at : null;
  return {
    at,
    pv,
    ev,
    es,
    spi,
    spiT,
    forecast: {
      cpm: st.schedule.finish - model.startH,
      spi: spi ? pd / spi : null,
      esPlanPace: at + (pd - es),
      esCurrentPace: spiT ? pd / spiT : null,
    },
  };
}

/** Project stage by the share of the budget earned. */
export const STAGES = ['early (under a third earned)', 'middle (a third to two thirds)', 'late (two thirds or more)'];

export function stageOf(earnedShare: number): number {
  return earnedShare < 1 / 3 ? 0 : earnedShare < 2 / 3 ? 1 : 2;
}

export interface ScoredForecast {
  stage: number;
  /** As-built duration, working hours. */
  actual: number;
  forecast: Record<Method, number | null>;
}

/** Forecasts at each status date with unfinished work, against the as-built duration of the final status date. */
export function scoreProject(model: ProjectModel, states: PeriodState[]): ScoredForecast[] {
  const spans = plannedSpans(model);
  const bac = spans.reduce((n, s) => n + s.cost, 0);
  const actual = states[states.length - 1].schedule.finish - model.startH;
  return states
    .filter((st) => st.unfinished.size > 0)
    .map((st) => {
      const f = forecastAt(model, spans, st);
      return { stage: stageOf(bac > 0 ? f.ev / bac : 0), actual, forecast: f.forecast };
    });
}

export interface StageAccuracy {
  stage: string;
  /** Status dates where every method gave a forecast. */
  dates: number;
  /** Absolute error as a share of the as-built duration, by method. */
  meanError: Record<Method, number | null>;
  medianError: Record<Method, number | null>;
}

/**
 * Error of each method by stage, then over all stages last. Only status dates
 * where all four methods give a forecast are counted, so every method is
 * judged on the same dates.
 */
export function accuracyByStage(points: ScoredForecast[]): StageAccuracy[] {
  const usable = points.filter((p) => METHODS.every((m) => p.forecast[m] !== null));
  const summarize = (stage: string, ps: ScoredForecast[]): StageAccuracy => {
    const errors = (m: Method) => ps.map((p) => Math.abs(p.forecast[m]! - p.actual) / p.actual);
    const by = (f: (xs: number[]) => number | null) => Object.fromEntries(METHODS.map((m) => [m, f(errors(m))])) as Record<Method, number | null>;
    return { stage, dates: ps.length, meanError: by((xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null)), medianError: by(median) };
  };
  return [...STAGES.map((s, i) => summarize(s, usable.filter((p) => p.stage === i))), summarize('all', usable)];
}
