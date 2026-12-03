// "What if" status update: at one status date a person changes the remaining
// duration of unfinished activities, or says an activity not yet started
// cannot start before a given date, and the schedule is recalculated from that
// date exactly as the replay does. The answer is the change in the forecast
// finish, which activities joined or left the critical path, and the new
// driving path with its reasons.
import { isoDate } from './calendar.js';
import { explainFinish, type DrivingStep } from './explain.js';
import { replay, type PeriodState, type ProjectModel } from './replay.js';
import type { ActivityStatus, TrackingPeriod } from './types.js';

/** One activity's typed changes, as text; an absent field is left as reported. */
export interface TypedEdit {
  id: string;
  remaining?: string;
  /** YYYY-MM-DD */
  startNotBefore?: string;
}

export interface StatusUpdate {
  /** Remaining working hours by activity. */
  remainingH: Map<string, number>;
  /** "Cannot start before" dates by activity, Excel serial at 00:00 of that day. */
  startNotBefore: Map<string, number>;
}

export type ParsedEdits = { ok: true; update: StatusUpdate } | { ok: false; messages: string[] };

/** Longest remaining duration accepted, in working days (about 40 working years). */
export const MAX_REMAINING_DAYS = 10_000;
/** Latest "cannot start before" date accepted, in calendar days after the status date. */
export const MAX_DELAY_DAYS = 3_650;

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

/** Excel serial of a YYYY-MM-DD date, or null if it is not a real calendar date. */
export function serialOfIsoDate(text: string): number | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return null;
  const ms = Date.parse(`${text}T00:00:00Z`);
  if (Number.isNaN(ms) || new Date(ms).toISOString().slice(0, 10) !== text) return null;
  return Math.round((ms - Date.UTC(1899, 11, 30)) / 86_400_000);
}

/**
 * Reads typed values. Remaining durations are working days ("." or ","
 * decimals); start dates are YYYY-MM-DD after the status date, for activities
 * not yet started. Every problem is reported by activity, so a person can fix
 * them all at once.
 */
export function parseEdits(model: ProjectModel, period: TrackingPeriod, edits: TypedEdit[]): ParsedEdits {
  const open = reportedRemainingDays(model, period);
  const started = new Set(period.rows.filter((r) => r.status !== 'Not Started').map((r) => r.id));
  const known = new Set(model.project.activities.map((a) => a.id));
  const statusDay = Math.floor(period.statusDate);
  const messages: string[] = [];
  const update: StatusUpdate = { remainingH: new Map(), startNotBefore: new Map() };
  for (const { id, remaining, startNotBefore } of edits) {
    if (!known.has(id)) {
      messages.push(`There is no activity "${id}" in ${model.project.code}.`);
      continue;
    }
    if (!open.has(id)) {
      messages.push(`Activity ${id} is already finished at this status date; its dates are actual and cannot be changed here.`);
      continue;
    }
    if (remaining !== undefined) {
      const t = remaining.trim().replace(',', '.');
      if (t === '') messages.push(`Remaining duration of activity ${id} is empty: enter working days, 0 or more.`);
      else if (!/^\d+(\.\d+)?$/.test(t)) messages.push(`Remaining duration of activity ${id} is "${remaining.trim()}": enter a number of working days, 0 or more.`);
      else if (Number(t) > MAX_REMAINING_DAYS) messages.push(`Remaining duration of activity ${id} is ${t} working days, more than the ${MAX_REMAINING_DAYS} accepted.`);
      else update.remainingH.set(id, Number(t) * model.hoursPerDay);
    }
    if (startNotBefore !== undefined && startNotBefore.trim() !== '') {
      const t = startNotBefore.trim();
      const serial = serialOfIsoDate(t);
      if (started.has(id)) messages.push(`Activity ${id} has already started, so a "cannot start before" date does not apply.`);
      else if (serial === null) messages.push(`Start date of activity ${id} is "${t}": enter a date as YYYY-MM-DD.`);
      else if (serial <= statusDay) messages.push(`Start date of activity ${id} is ${t}, on or before the status date ${isoDate(statusDay)}: work not started can already start no earlier than the status date.`);
      else if (serial > statusDay + MAX_DELAY_DAYS) messages.push(`Start date of activity ${id} is ${t}, more than ${MAX_DELAY_DAYS} days after the status date.`);
      else update.startNotBefore.set(id, serial);
    }
  }
  return messages.length ? { ok: false, messages } : { ok: true, update };
}

/** The status period with the given remaining hours written into its rows (a copy; the input is not changed). */
export function withRemaining(period: TrackingPeriod, remainingH: Map<string, number>): TrackingPeriod {
  const rows: ActivityStatus[] = period.rows.map((r) => (remainingH.has(r.id) ? { ...r, remainingH: remainingH.get(r.id)! } : r));
  const listed = new Set(period.rows.map((r) => r.id));
  for (const [id, h] of remainingH) {
    if (!listed.has(id)) rows.push({ id, status: 'Not Started', actualStart: null, actualDurH: 0, remainingH: h, pctComplete: 0, pv: 0, ev: 0, ac: 0 });
  }
  return { ...period, rows };
}

/**
 * The model with typed start dates added to its "not earlier than" dates. In
 * levelled mode the later of the planned start and the typed date holds.
 */
export function withStartDates(model: ProjectModel, startNotBefore: Map<string, number>): ProjectModel {
  if (!startNotBefore.size) return model;
  const earliest = new Map(model.earliest ?? []);
  for (const [id, serial] of startNotBefore) earliest.set(id, Math.max(earliest.get(id) ?? -Infinity, model.cal.toOffset(serial)));
  return { ...model, earliest };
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
  /** Unfinished activities that became critical, or stopped being critical, because of the update. */
  entered: string[];
  left: string[];
  /** Driving path after the update, with the reason for each start. */
  why: DrivingStep[];
}

const r2 = (x: number) => Math.round(x * 100) / 100;

export function whatIf(model: ProjectModel, period: TrackingPeriod, update: StatusUpdate): WhatIf {
  const before = replay(model, period);
  const changed = withStartDates(model, update.startNotBefore);
  const after = replay(changed, withRemaining(period, update.remainingH));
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
    why: explainFinish(changed, after, new Set(update.startNotBefore.keys())),
  };
}
