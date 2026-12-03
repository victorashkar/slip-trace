// Baseline schedule and status-period replay.
//
// At each status date the schedule is recalculated the way a scheduler would
// in a weekly update: finished activities keep their actual dates, started ones
// keep their actual start and finish after their reported remaining duration,
// and everything not started is pushed by logic, no earlier than the status
// date ("progress override": logic is not re-applied to work already started).
import { WorkCalendar } from './calendar.js';
import { drivingPath, schedule, type CpmActivity, type Fixed, type Schedule } from './cpm.js';
import type { ActivityStatus, Project, TrackingPeriod } from './types.js';

/**
 * How unstarted work is placed.
 * - "levelled": not before its stored baseline start. The stored baselines are
 *   often resource-levelled or hand-set, so this keeps the plan the team
 *   published and measures slip against it.
 * - "logic": by network logic only (classic CPM early dates).
 */
export type Mode = 'levelled' | 'logic';

export interface ProjectModel {
  project: Project;
  mode: Mode;
  /** Start-no-earlier-than offsets used in "levelled" mode. */
  earliest?: Map<string, number>;
  cal: WorkCalendar;
  /** Working-hour offset of the project start. */
  startH: number;
  acts: CpmActivity[];
  baseline: Schedule;
  baselineCritical: Set<string>;
  hoursPerDay: number;
}

export function buildModel(project: Project, mode: Mode = 'levelled'): ProjectModel {
  let first = project.start;
  for (const a of project.activities) first = Math.min(first, a.baselineStart);
  for (const p of project.periods) {
    first = Math.min(first, p.statusDate);
    for (const r of p.rows) if (r.actualStart !== null) first = Math.min(first, r.actualStart);
  }
  const cal = new WorkCalendar(project.calendar, Math.floor(first) - 7);
  const startH = cal.toOffset(project.start);
  const acts = project.activities.map((a) => ({ id: a.id, duration: a.durationH }));
  const earliest = mode === 'levelled' ? new Map(project.activities.map((a) => [a.id, cal.toOffset(a.baselineStart)])) : undefined;
  const baseline = schedule(acts, project.links, { start: startH, earliest });
  return {
    project,
    mode,
    earliest,
    cal,
    startH,
    acts,
    baseline,
    baselineCritical: new Set(baseline.critical),
    hoursPerDay: cal.hoursPerDay,
  };
}

export interface PeriodState {
  period: TrackingPeriod;
  statusH: number;
  schedule: Schedule;
  status: Map<string, ActivityStatus>;
  /** Activities not finished at the status date. */
  unfinished: Set<string>;
  /** Unfinished activities with zero or negative total float. */
  critical: Set<string>;
  /** Remaining driving path, from where it starts now to the finish. */
  driving: string[];
}

export function replay(model: ProjectModel, period: TrackingPeriod): PeriodState {
  const { cal, project } = model;
  const statusH = cal.toOffset(period.statusDate);
  const status = new Map(period.rows.map((r) => [r.id, r]));
  const fixed = new Map<string, Fixed>();
  const acts: CpmActivity[] = [];
  const unfinished = new Set<string>();
  for (const a of project.activities) {
    const s = status.get(a.id);
    if (s && s.status !== 'Not Started' && s.actualStart !== null) {
      const es = Math.min(cal.toOffset(s.actualStart), statusH);
      const ef = s.status === 'Finished' ? es + s.actualDurH : Math.max(statusH, es) + s.remainingH;
      fixed.set(a.id, { es, ef });
      acts.push({ id: a.id, duration: ef - es });
      if (s.status !== 'Finished') unfinished.add(a.id);
    } else {
      acts.push({ id: a.id, duration: s ? s.remainingH : a.durationH });
      unfinished.add(a.id);
    }
  }
  const sched = schedule(acts, project.links, { start: model.startH, notBefore: statusH, fixed, earliest: model.earliest });
  const critical = new Set([...unfinished].filter((id) => sched.byId.get(id)!.critical));
  const driving = drivingPath(sched, project.links).filter((id) => unfinished.has(id));
  return { period, statusH, schedule: sched, status, unfinished, critical, driving };
}

export function replayAll(model: ProjectModel): PeriodState[] {
  return model.project.periods.map((p) => replay(model, p));
}
