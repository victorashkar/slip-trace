// Checks the scheduling engine against the dates stored in the source file.
//
// Two questions, answered per activity:
// 1. Duration: starting at its stored baseline start, does the activity finish
//    at its stored baseline finish on the project calendar? (Tests the
//    calendar and duration reading.)
// 2. Logic: is the stored start exactly what its predecessors' stored dates
//    require? If later, something other than logic held it back (resource
//    levelling or a date set by hand); if earlier, the stored plan breaks a link.
import { requiredStart } from './cpm.js';
import type { ProjectModel } from './replay.js';

export type LogicCause = 'matches logic' | 'later than logic (levelling or manual date)' | 'earlier than logic (link not respected)';

export interface Mismatch {
  id: string;
  name: string;
  kind: 'duration' | 'logic';
  cause: string;
  /** Working hours: stored minus computed. */
  differenceH: number;
  /** Logic mismatches: the predecessor whose link sets the earliest start, or null for the project start. */
  setBy?: string | null;
}

export interface Agreement {
  activities: number;
  durationMatches: number;
  logic: Record<LogicCause, number>;
  /** Activities whose full CPM early start equals the stored start. */
  earlyStartMatches: number;
  mismatches: Mismatch[];
}

const TOL = 1 / 1440; // one minute, in days

export function checkAgreement(model: ProjectModel): Agreement {
  const { cal, project } = model;
  const stored = new Map(project.activities.map((a) => [a.id, { es: cal.toOffset(a.baselineStart), ef: cal.toOffset(a.baselineFinish) }]));
  const out: Agreement = {
    activities: project.activities.length,
    durationMatches: 0,
    logic: { 'matches logic': 0, 'later than logic (levelling or manual date)': 0, 'earlier than logic (link not respected)': 0 },
    earlyStartMatches: 0,
    mismatches: [],
  };
  const predLinks = new Map<string, typeof project.links>();
  for (const l of project.links) (predLinks.get(l.succ) ?? predLinks.set(l.succ, []).get(l.succ)!).push(l);

  for (const a of project.activities) {
    const s = stored.get(a.id)!;
    const end = cal.toSerial(s.es + a.durationH, 'finish');
    // a zero-length activity may be stored at the start or at the previous finish
    const okDur = Math.abs(end - a.baselineFinish) < TOL || (a.durationH === 0 && Math.abs(cal.toSerial(s.es, 'start') - a.baselineFinish) < TOL);
    if (okDur) out.durationMatches++;
    else out.mismatches.push({ id: a.id, name: a.name, kind: 'duration', cause: 'stored finish differs from start + duration on the calendar', differenceH: s.ef - (s.es + a.durationH) });

    let req = model.startH;
    let setBy: string | null = null;
    for (const l of predLinks.get(a.id) ?? []) {
      const p = stored.get(l.pred)!;
      const r = requiredStart(l, p.es, p.ef, a.durationH);
      if (r > req) [req, setBy] = [r, l.pred];
    }
    const diff = s.es - req;
    const cause: LogicCause = Math.abs(diff) < 1e-6 ? 'matches logic' : diff > 0 ? 'later than logic (levelling or manual date)' : 'earlier than logic (link not respected)';
    out.logic[cause]++;
    if (cause !== 'matches logic') out.mismatches.push({ id: a.id, name: a.name, kind: 'logic', cause, differenceH: diff, setBy });

    const early = model.baseline.byId.get(a.id)!.es;
    if (model.mode === 'logic' && Math.abs(early - s.es) < 1e-6) out.earlyStartMatches++;
  }
  if (model.mode !== 'logic') out.earlyStartMatches = NaN;
  return out;
}
