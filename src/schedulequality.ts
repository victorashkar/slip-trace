// Schedule quality checks in the style of the DCMA 14-point assessment (the
// US Defense Contract Management Agency's test of whether a schedule can be
// trusted), on the parts the DSLIB files allow. Each check is a count, a
// share and the usual threshold.
//
// On the baseline network:
//   logic       activities without a predecessor or without a successor, not
//               counting one project start and one project finish  (<= 5%)
//   leads       links with a negative lag                           (0)
//   lags        links with a positive lag                           (<= 5%)
//   FS links    share of links that are finish-to-start             (>= 90%)
//   high float  activities with total float over 44 working days    (<= 5%)
//   high duration  activities longer than 44 working days           (<= 5%)
// At a status date:
//   missed tasks  activities due by the status date (baseline finish) that
//               finished late or are not finished                   (<= 5%)
//   BEI         activities finished / activities due                (>= 0.95)
//   CPLI        working time from the status date to the baseline finish,
//               divided by the time to the forecast finish          (>= 0.95)
//
// Left out: hard constraints and resources (not in the files), negative float
// (no deadline is imposed, so float cannot go negative; lateness is the slip),
// invalid dates and the critical path test.
import type { PeriodState, ProjectModel } from './replay.js';

export interface QualityCheck {
  name: string;
  /** What is counted, in plain words. */
  counts: string;
  count: number;
  of: number;
  /** count / of, or an index for BEI and CPLI; null when there is nothing to count. */
  value: number | null;
  threshold: string;
  pass: boolean | null;
}

/** DCMA's limit for high float and high duration: 44 working days, about two months. */
export const LONG_DAYS = 44;

const share = (count: number, of: number) => (of ? count / of : null);

/** `max` and a share `min` are fractions shown as percentages; an index `min` (BEI, CPLI) is shown as is. */
function check(name: string, counts: string, count: number, of: number, limit: { max?: number; min?: number; index?: true }, value = share(count, of)): QualityCheck {
  const threshold = limit.max !== undefined ? (limit.max === 0 ? 'none' : `at most ${limit.max * 100}%`) : `at least ${limit.index ? limit.min : `${limit.min! * 100}%`}`;
  const pass = value === null ? null : limit.max !== undefined ? value <= limit.max + 1e-12 : value >= limit.min! - 1e-12;
  return { name, counts, count, of, value, threshold, pass };
}

/** The six network checks on the model's baseline schedule. */
export function baselineChecks(model: ProjectModel): QualityCheck[] {
  const { project, baseline, hoursPerDay: hpd } = model;
  const acts = project.activities;
  const hasPred = new Set(project.links.map((l) => l.succ));
  const hasSucc = new Set(project.links.map((l) => l.pred));
  const noPred = acts.filter((a) => !hasPred.has(a.id));
  const noSucc = acts.filter((a) => !hasSucc.has(a.id));
  // one start and one finish are what a closed network should have
  const open = new Set([...noPred.map((a) => a.id), ...noSucc.map((a) => a.id)]);
  const allowed = Math.min(1, noPred.length) + Math.min(1, noSucc.length);
  const links = project.links;
  const long = LONG_DAYS * hpd;
  return [
    check('Logic', 'activities with no predecessor or no successor, beyond one start and one finish', Math.max(0, open.size - allowed), acts.length, { max: 0.05 }),
    check('Leads', 'links with a negative lag', links.filter((l) => l.lagH < 0).length, links.length, { max: 0 }),
    check('Lags', 'links with a positive lag', links.filter((l) => l.lagH > 0).length, links.length, { max: 0.05 }),
    check('Relationship types', 'links that are finish-to-start', links.filter((l) => l.type === 'FS').length, links.length, { min: 0.9 }),
    check('High float', `activities with more than ${LONG_DAYS} working days of total float`, acts.filter((a) => baseline.byId.get(a.id)!.totalFloat > long + 1e-6).length, acts.length, { max: 0.05 }),
    check('High duration', `activities longer than ${LONG_DAYS} working days`, acts.filter((a) => a.durationH > long + 1e-6).length, acts.length, { max: 0.05 }),
  ];
}

/** Missed tasks, BEI and CPLI at one status date. */
export function statusChecks(model: ProjectModel, st: PeriodState): QualityCheck[] {
  const { cal, project, baseline } = model;
  const status = st.statusH;
  const due = project.activities.filter((a) => baseline.byId.get(a.id)!.ef <= status + 1e-6);
  let finished = 0;
  let missed = 0;
  for (const a of due) {
    const s = st.status.get(a.id);
    const done = s?.status === 'Finished' && s.actualStart !== null;
    if (!done) {
      missed++;
      continue;
    }
    const actualFinish = cal.toOffset(s.actualStart!) + s.actualDurH;
    if (actualFinish > baseline.byId.get(a.id)!.ef + 1e-6) missed++;
  }
  for (const s of st.status.values()) if (s.status === 'Finished') finished++;
  const toBaseline = baseline.finish - status;
  const toForecast = st.schedule.finish - status;
  return [
    check('Missed tasks', 'activities due by the status date that finished late or are not finished', missed, due.length, { max: 0.05 }),
    check('BEI (baseline execution index)', 'activities finished, against activities due by the status date', finished, due.length, { min: 0.95, index: true }),
    check(
      'CPLI (critical path length index)',
      'working time from the status date to the baseline finish, against the time to the forecast finish',
      Math.round(toBaseline / cal.hoursPerDay),
      Math.round(toForecast / cal.hoursPerDay),
      { min: 0.95, index: true },
      toForecast > 1e-6 ? toBaseline / toForecast : null,
    ),
  ];
}
