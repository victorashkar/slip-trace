// Why the forecast finish is where it is: the driving path at one status date,
// from the first activity on it to the one that finishes last, with the reason
// each step starts when it does (an actual date, a link, a planned
// "not earlier than" date, or the status date).
import { isoDate } from './calendar.js';
import { drivingPath, type StartDriver } from './cpm.js';
import type { PeriodState, ProjectModel } from './replay.js';

export interface DrivingStep {
  id: string;
  name: string;
  status: string;
  driver: StartDriver;
  reason: string;
}

const days = (h: number, hpd: number) => Math.round((h / hpd) * 10) / 10;

function lagText(lagH: number, hpd: number): string {
  if (Math.abs(lagH) < 1e-6) return '';
  const d = days(lagH, hpd);
  return lagH > 0 ? ` + ${d} d lag` : ` - ${-d} d lead`;
}

export function explainFinish(model: ProjectModel, st: PeriodState): DrivingStep[] {
  const { cal, hoursPerDay: hpd, project } = model;
  const s = st.schedule;
  const names = new Map(project.activities.map((a) => [a.id, a.name]));
  return drivingPath(s, project.links).map((id) => {
    const a = s.byId.get(id)!;
    const status = st.status.get(id)?.status ?? 'Not Started';
    const start = isoDate(cal.toSerial(a.es, 'start'));
    const d = a.drivenBy;
    let reason: string;
    if (d.kind === 'actual') {
      reason =
        status === 'Finished'
          ? `Finished: actual dates (started ${start}).`
          : `In progress since ${start}; finishes after the ${days(st.status.get(id)!.remainingH, hpd)} working days reported as remaining.`;
    } else if (d.kind === 'link') {
      const p = d.link.pred;
      const lag = lagText(d.link.lagH, hpd);
      reason = {
        FS: `Starts when ${p} finishes${lag} (finish-to-start).`,
        SS: `Starts when ${p} starts${lag} (start-to-start).`,
        FF: `Cannot finish before ${p} finishes${lag} (finish-to-finish).`,
        SF: `Cannot finish before ${p} starts${lag} (start-to-finish).`,
      }[d.link.type];
    } else if (d.kind === 'earliest') {
      reason = `Held to its planned start ${start} (the baseline date is kept as "not earlier than").`;
    } else if (d.kind === 'statusDate') {
      reason = `Not started by the status date ${isoDate(st.period.statusDate)}, so it can start no earlier than ${start}.`;
    } else {
      reason = `Starts at the project start ${start}.`;
    }
    return { id, name: names.get(id) ?? id, status, driver: d, reason };
  });
}
