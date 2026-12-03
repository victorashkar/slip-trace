// Critical path method on an activity-on-node network with finish-to-start,
// start-to-start, finish-to-finish and start-to-finish links and lags.
// Times are plain numbers (working hours in this project); the calendar module
// turns them into dates. Nothing here knows about dates.
import type { Link } from './types.js';

export interface CpmActivity {
  id: string;
  duration: number;
}

/** Times that are already known (used when replaying progress). */
export interface Fixed {
  es: number;
  ef: number;
}

export interface CpmOptions {
  /** Earliest time any activity may start. Default 0. */
  start?: number;
  /** Lower bound on the start of activities that are not fixed (a status date). */
  notBefore?: number;
  /** Activities whose start and finish are already decided. */
  fixed?: Map<string, Fixed>;
  /** Per-activity "start no earlier than" dates (e.g. a resource-levelled baseline start). */
  earliest?: Map<string, number>;
}

/**
 * What set an activity's early start in the forward pass. When several
 * constraints give the same time, a link wins (it names the activity to look
 * at), then a "not earlier than" date, then the status date.
 */
export type StartDriver =
  | { kind: 'actual' }
  | { kind: 'link'; link: Link }
  | { kind: 'earliest' }
  | { kind: 'statusDate' }
  | { kind: 'projectStart' };

export interface ScheduledActivity {
  id: string;
  duration: number;
  es: number;
  ef: number;
  ls: number;
  lf: number;
  totalFloat: number;
  freeFloat: number;
  critical: boolean;
  fixed: boolean;
  drivenBy: StartDriver;
}

export interface Schedule {
  finish: number;
  byId: Map<string, ScheduledActivity>;
  /** Topological order used by both passes. */
  order: string[];
  /** Activities with zero (or negative) total float, in topological order. */
  critical: string[];
}

export class ScheduleError extends Error {
  constructor(readonly problems: string[]) {
    super(problems.join('; '));
  }
}

const EPS = 1e-6;
const ACTUAL: StartDriver = { kind: 'actual' };
const STATUS_DATE: StartDriver = { kind: 'statusDate' };
const EARLIEST: StartDriver = { kind: 'earliest' };
const PROJECT_START: StartDriver = { kind: 'projectStart' };

/** Missing predecessors, duplicate IDs, self links and cycles, each by name. */
export function validateNetwork(acts: CpmActivity[], links: Link[]): string[] {
  const problems: string[] = [];
  const ids = new Set<string>();
  for (const a of acts) {
    if (ids.has(a.id)) problems.push(`duplicate activity ${a.id}`);
    ids.add(a.id);
    if (!(a.duration >= 0)) problems.push(`activity ${a.id} has invalid duration ${a.duration}`);
  }
  for (const l of links) {
    if (!ids.has(l.pred)) problems.push(`activity ${l.succ} names missing predecessor ${l.pred}`);
    if (!ids.has(l.succ)) problems.push(`link from ${l.pred} names missing successor ${l.succ}`);
    if (l.pred === l.succ) problems.push(`activity ${l.pred} is linked to itself`);
  }
  if (problems.length) return problems;
  const cycle = findCycle(acts, links);
  if (cycle) problems.push(`cycle: ${cycle.join(' -> ')}`);
  return problems;
}

function findCycle(acts: CpmActivity[], links: Link[]): string[] | null {
  const succ = new Map<string, string[]>(acts.map((a) => [a.id, []]));
  for (const l of links) succ.get(l.pred)!.push(l.succ);
  const state = new Map<string, 0 | 1 | 2>(); // 0 new, 1 on stack, 2 done
  const stack: string[] = [];
  for (const root of acts.map((a) => a.id)) {
    if (state.get(root)) continue;
    // iterative DFS keeping the path so the cycle can be named
    const it: { id: string; next: number }[] = [{ id: root, next: 0 }];
    state.set(root, 1);
    stack.push(root);
    while (it.length) {
      const top = it[it.length - 1];
      const out = succ.get(top.id)!;
      if (top.next < out.length) {
        const n = out[top.next++];
        const s = state.get(n) ?? 0;
        if (s === 1) return [...stack.slice(stack.indexOf(n)), n];
        if (s === 0) {
          state.set(n, 1);
          stack.push(n);
          it.push({ id: n, next: 0 });
        }
      } else {
        state.set(top.id, 2);
        stack.pop();
        it.pop();
      }
    }
  }
  return null;
}

function topoOrder(acts: CpmActivity[], links: Link[]): string[] {
  const indeg = new Map<string, number>(acts.map((a) => [a.id, 0]));
  const succ = new Map<string, string[]>(acts.map((a) => [a.id, []]));
  for (const l of links) {
    indeg.set(l.succ, indeg.get(l.succ)! + 1);
    succ.get(l.pred)!.push(l.succ);
  }
  const queue = acts.filter((a) => indeg.get(a.id) === 0).map((a) => a.id);
  const order: string[] = [];
  for (let i = 0; i < queue.length; i++) {
    const id = queue[i];
    order.push(id);
    for (const s of succ.get(id)!) {
      const d = indeg.get(s)! - 1;
      indeg.set(s, d);
      if (d === 0) queue.push(s);
    }
  }
  return order;
}

/** Earliest start of `succ` allowed by one link, given the predecessor's times. */
export function requiredStart(l: Link, predEs: number, predEf: number, succDur: number): number {
  switch (l.type) {
    case 'FS':
      return predEf + l.lagH;
    case 'SS':
      return predEs + l.lagH;
    case 'FF':
      return predEf + l.lagH - succDur;
    case 'SF':
      return predEs + l.lagH - succDur;
  }
}

/** Latest finish of `pred` allowed by one link, given the successor's late times. */
function allowedFinish(l: Link, succLs: number, succLf: number, predDur: number): number {
  switch (l.type) {
    case 'FS':
      return succLs - l.lagH;
    case 'SS':
      return succLs - l.lagH + predDur;
    case 'FF':
      return succLf - l.lagH;
    case 'SF':
      return succLf - l.lagH + predDur;
  }
}

export function schedule(acts: CpmActivity[], links: Link[], opts: CpmOptions = {}): Schedule {
  const problems = validateNetwork(acts, links);
  if (problems.length) throw new ScheduleError(problems);

  const start = opts.start ?? 0;
  const fixed = opts.fixed ?? new Map<string, Fixed>();
  const dur = new Map(acts.map((a) => [a.id, a.duration]));
  const preds = new Map<string, Link[]>(acts.map((a) => [a.id, []]));
  const succs = new Map<string, Link[]>(acts.map((a) => [a.id, []]));
  for (const l of links) {
    preds.get(l.succ)!.push(l);
    succs.get(l.pred)!.push(l);
  }
  const order = topoOrder(acts, links);

  // forward pass
  const es = new Map<string, number>();
  const ef = new Map<string, number>();
  const drivenBy = new Map<string, StartDriver>();
  for (const id of order) {
    const f = fixed.get(id);
    if (f) {
      es.set(id, f.es);
      ef.set(id, f.ef);
      drivenBy.set(id, ACTUAL);
      continue;
    }
    const d = dur.get(id)!;
    let t = start;
    let by = PROJECT_START;
    const bound = (time: number, why: StartDriver) => {
      if (time > t - EPS) [t, by] = [Math.max(t, time), why];
    };
    if (opts.notBefore !== undefined) bound(opts.notBefore, STATUS_DATE);
    const nel = opts.earliest?.get(id);
    if (nel !== undefined) bound(nel, EARLIEST);
    // among links that tie, the predecessor that finishes latest drives
    let drivingEf = -Infinity;
    for (const l of preds.get(id)!) {
      const req = requiredStart(l, es.get(l.pred)!, ef.get(l.pred)!, d);
      const pef = ef.get(l.pred)!;
      if (req > t + EPS || (req > t - EPS && pef > drivingEf)) {
        bound(req, { kind: 'link', link: l });
        drivingEf = pef;
      }
    }
    es.set(id, t);
    ef.set(id, t + d);
    drivenBy.set(id, by);
  }
  let finish = start;
  for (const id of order) finish = Math.max(finish, ef.get(id)!);

  // backward pass (fixed activities use their actual span as duration)
  const span = (id: string) => ef.get(id)! - es.get(id)!;
  const ls = new Map<string, number>();
  const lf = new Map<string, number>();
  for (let i = order.length - 1; i >= 0; i--) {
    const id = order[i];
    const d = span(id);
    let t = finish;
    for (const l of succs.get(id)!) t = Math.min(t, allowedFinish(l, ls.get(l.succ)!, lf.get(l.succ)!, d));
    lf.set(id, t);
    ls.set(id, t - d);
  }

  const byId = new Map<string, ScheduledActivity>();
  for (const id of order) {
    const out = succs.get(id)!;
    let freeFloat = finish - ef.get(id)!;
    for (const l of out) {
      const req = requiredStart(l, es.get(id)!, ef.get(id)!, span(l.succ));
      freeFloat = Math.min(freeFloat, es.get(l.succ)! - req);
    }
    const totalFloat = lf.get(id)! - ef.get(id)!;
    byId.set(id, {
      id,
      duration: dur.get(id)!,
      es: es.get(id)!,
      ef: ef.get(id)!,
      ls: ls.get(id)!,
      lf: lf.get(id)!,
      totalFloat: clean(totalFloat),
      freeFloat: clean(Math.max(0, freeFloat)),
      critical: totalFloat <= EPS,
      fixed: fixed.has(id),
      drivenBy: drivenBy.get(id)!,
    });
  }
  return { finish, byId, order, critical: order.filter((id) => byId.get(id)!.critical) };
}

function clean(x: number): number {
  return Math.abs(x) < EPS ? 0 : Math.round(x * 1e6) / 1e6;
}

/**
 * The driving path: start from the activity that finishes last and walk back
 * through the link that set each start in the forward pass. Work already
 * started is followed back through the predecessor whose link would have put it
 * exactly at its actual start (the latest-finishing one on a tie). The path
 * stops at an activity held by the status date, a "not earlier than" date or
 * the project start. Returns IDs from first to last.
 */
export function drivingPath(s: Schedule, links: Link[], skip: (id: string) => boolean = () => false): string[] {
  const preds = new Map<string, Link[]>();
  for (const l of links) (preds.get(l.succ) ?? preds.set(l.succ, []).get(l.succ)!).push(l);
  let end: ScheduledActivity | undefined;
  for (const id of s.order) {
    const a = s.byId.get(id)!;
    if (skip(id)) continue;
    if (!end || a.ef > end.ef + EPS) end = a;
  }
  const path: string[] = [];
  const seen = new Set<string>();
  let cur = end;
  while (cur && !seen.has(cur.id)) {
    path.push(cur.id);
    seen.add(cur.id);
    const by = cur.drivenBy;
    if (by.kind === 'link') {
      cur = s.byId.get(by.link.pred);
      continue;
    }
    if (by.kind !== 'actual') break;
    // work already started: the predecessor whose link would have put it exactly there
    let best: ScheduledActivity | undefined;
    for (const l of preds.get(cur.id) ?? []) {
      const p = s.byId.get(l.pred)!;
      const req = requiredStart(l, p.es, p.ef, cur.ef - cur.es);
      if (Math.abs(req - cur.es) <= EPS && (!best || p.ef > best.ef)) best = p;
    }
    cur = best;
  }
  return path.reverse();
}
