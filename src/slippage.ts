// Slippage report: what moved since the baseline and since the last status
// date, whether it moved the finish, and how the critical path changed.
import type { PeriodState, ProjectModel } from './replay.js';
import type { Progress } from './types.js';

export interface ActivitySlip {
  id: string;
  name: string;
  status: Progress;
  /** Forecast (or actual) start minus baseline early start, working days. */
  startVarDays: number;
  finishVarDays: number;
  baselineFloatDays: number;
  floatDays: number;
  /** Baseline float minus current float, working days (positive = float used up). */
  floatUsedDays: number;
  critical: boolean;
  baselineCritical: boolean;
  /** Critical now but not on the baseline critical path. */
  newlyCritical: boolean;
  /** Forecast finish change since the previous status date, working days. */
  finishMoveDays: number;
}

export interface PeriodReport {
  index: number;
  name: string;
  statusDate: number;
  /** Forecast project finish (Excel serial). */
  finishDate: number;
  /** Forecast finish minus baseline finish, working days. */
  slipDays: number;
  /** Change in slip since the previous status date, working days. */
  slipChangeDays: number;
  criticalChanged: boolean;
  entered: string[];
  left: string[];
  /** On the current driving path and later than at the previous status date. */
  drivers: string[];
  activities: ActivitySlip[];
}

const r2 = (x: number) => Math.round(x * 100) / 100;

export function slippageReport(model: ProjectModel, states: PeriodState[]): PeriodReport[] {
  const hpd = model.hoursPerDay;
  const base = model.baseline;
  const names = new Map(model.project.activities.map((a) => [a.id, a.name]));
  const out: PeriodReport[] = [];
  let prev: PeriodState | undefined;
  for (const st of states) {
    const sched = st.schedule;
    const prevEf = (id: string) => (prev ? prev.schedule.byId.get(id)!.ef : base.byId.get(id)!.ef);
    const activities: ActivitySlip[] = [];
    for (const id of sched.order) {
      const now = sched.byId.get(id)!;
      const b = base.byId.get(id)!;
      const unfinished = st.unfinished.has(id);
      const floatH = unfinished ? now.totalFloat : 0;
      activities.push({
        id,
        name: names.get(id) ?? id,
        status: st.status.get(id)?.status ?? 'Not Started',
        startVarDays: r2((now.es - b.es) / hpd),
        finishVarDays: r2((now.ef - b.ef) / hpd),
        baselineFloatDays: r2(b.totalFloat / hpd),
        floatDays: r2(floatH / hpd),
        floatUsedDays: r2((b.totalFloat - floatH) / hpd),
        critical: st.critical.has(id),
        baselineCritical: model.baselineCritical.has(id),
        newlyCritical: st.critical.has(id) && !model.baselineCritical.has(id),
        finishMoveDays: r2((now.ef - prevEf(id)) / hpd),
      });
    }
    const before = prev ? new Set([...prev.critical].filter((id) => st.unfinished.has(id))) : new Set([...model.baselineCritical].filter((id) => st.unfinished.has(id)));
    const entered = [...st.critical].filter((id) => !before.has(id));
    const left = [...before].filter((id) => !st.critical.has(id));
    const slipDays = r2((sched.finish - base.finish) / hpd);
    const prevSlip = out.length ? out[out.length - 1].slipDays : 0;
    out.push({
      index: st.period.index,
      name: st.period.name,
      statusDate: st.period.statusDate,
      finishDate: model.cal.toSerial(sched.finish, 'finish'),
      slipDays,
      slipChangeDays: r2(slipDays - prevSlip),
      criticalChanged: entered.length > 0 || left.length > 0,
      entered,
      left,
      drivers: st.driving.filter((id) => sched.byId.get(id)!.ef - prevEf(id) > 1e-6),
      activities,
    });
    prev = st;
  }
  return out;
}
