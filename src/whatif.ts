// "What if" status update: a person changes the remaining duration of
// unfinished activities at one status date, and the schedule is recalculated
// from that date exactly as the replay does. The answer is the change in the
// forecast finish, which activities joined or left the critical path, and the
// new driving path with its reasons.
import { explainFinish, type DrivingStep } from './explain.js';
import { replay, type PeriodState, type ProjectModel } from './replay.js';
import type { ActivityStatus, TrackingPeriod } from './types.js';

/** One typed-in change: activity id and remaining working days as text. */
export interface RemainingEdit {
  id: string;
  text: string;
}

export type ParsedEdits = { ok: true; remainingH: Map<string, number> } | { ok: false; messages: string[] };

/** Longest remaining duration accepted, in working days (about 40 working years). */
export const MAX_REMAINING_DAYS = 10_000;

/** Remaining working days of every unfinished activity at the status date, as the source file reports them. */
export function reportedRemainingDays(model: ProjectModel, period: TrackingPeriod): Map<string, number> {
  const status = new Map(period.rows.map((r) => [r.id, r]));
  const out = new Map<string, number>();
  for (const a of model.project.activities) {
    const s = status.get(a.id);
    if (s?.status === 'Finished') continue;
    out.set(a.id, (s ? s.remainingH : a.durationH) / model.hoursPerDay);
  }
  return out;
}

/**
 * Reads typed remaining durations (working days, "." or "," decimals). Every
 * problem is reported by activity, so a person can fix them all at once.
 */
export function parseEdits(model: ProjectModel, period: TrackingPeriod, edits: RemainingEdit[]): ParsedEdits {
  const open = reportedRemainingDays(model, period);
  const known = new Set(model.project.activities.map((a) => a.id));
  const messages: string[] = [];
  const remainingH = new Map<string, number>();
  for (const { id, text } of edits) {
    const t = text.trim().replace(',', '.');
    if (!known.has(id)) messages.push(`There is no activity "${id}" in ${model.project.code}.`);
    else if (!open.has(id)) messages.push(`Activity ${id} is already finished at this status date; its dates are actual and cannot be changed here.`);
    else if (t === '') messages.push(`Remaining duration of activity ${id} is empty: enter working days, 0 or more.`);
    else if (!/^\d+(\.\d+)?$/.test(t)) messages.push(`Remaining duration of activity ${id} is "${text.trim()}": enter a number of working days, 0 or more.`);
    else if (Number(t) > MAX_REMAINING_DAYS) messages.push(`Remaining duration of activity ${id} is ${t} working days, more than the ${MAX_REMAINING_DAYS} accepted.`);
    else remainingH.set(id, Number(t) * model.hoursPerDay);
  }
  return messages.length ? { ok: false, messages } : { ok: true, remainingH };
}

/** The status period with the given remaining hours written into its rows (a copy; the input is not changed). */
export function withRemaining(model: ProjectModel, period: TrackingPeriod, remainingH: Map<string, number>): TrackingPeriod {
  const rows: ActivityStatus[] = period.rows.map((r) => (remainingH.has(r.id) ? { ...r, remainingH: remainingH.get(r.id)! } : r));
  const listed = new Set(period.rows.map((r) => r.id));
  for (const [id, h] of remainingH) {
    if (!listed.has(id)) rows.push({ id, status: 'Not Started', actualStart: null, actualDurH: 0, remainingH: h, pctComplete: 0, pv: 0, ev: 0, ac: 0 });
  }
  return { ...period, rows };
}

export interface WhatIf {
  before: PeriodState;
  after: PeriodState;
  /** Forecast finish as Excel serials. */
  finishBefore: number;
  finishAfter: number;
  /** Forecast finish minus baseline finish, working days. */
  slipBeforeDays: number;
  slipAfterDays: number;
  /** After minus before, working days (positive = later). */
  changeDays: number;
  /** Unfinished activities that became critical, or stopped being critical, because of the edit. */
  entered: string[];
  left: string[];
  /** Driving path after the edit, with the reason for each start. */
  why: DrivingStep[];
}

const r2 = (x: number) => Math.round(x * 100) / 100;

export function whatIf(model: ProjectModel, period: TrackingPeriod, remainingH: Map<string, number>): WhatIf {
  const before = replay(model, period);
  const after = replay(model, withRemaining(model, period, remainingH));
  const hpd = model.hoursPerDay;
  const base = model.baseline.finish;
  return {
    before,
    after,
    finishBefore: model.cal.toSerial(before.schedule.finish, 'finish'),
    finishAfter: model.cal.toSerial(after.schedule.finish, 'finish'),
    slipBeforeDays: r2((before.schedule.finish - base) / hpd),
    slipAfterDays: r2((after.schedule.finish - base) / hpd),
    changeDays: r2((after.schedule.finish - before.schedule.finish) / hpd),
    entered: [...after.critical].filter((id) => !before.critical.has(id)),
    left: [...before.critical].filter((id) => !after.critical.has(id)),
    why: explainFinish(model, after),
  };
}
