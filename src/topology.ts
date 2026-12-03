// Network shape indicators of Vanhoucke et al. (2008), computed from the
// activities and links alone (durations and link types play no part).
//
// Every activity gets a progressive level: 1 if it has no predecessor,
// otherwise one more than its highest predecessor. The number of levels m is
// the most activities that follow each other in a chain.
//
// SP (serial/parallel) = (m - 1) / (n - 1): 1 for one chain, 0 when all n
// activities could run side by side. The DSLIB analysis sheet gives the
// authors' SP for each project; the study checks this one against it.
import type { Link } from './types.js';

export interface Topology {
  activities: number;
  /** Number of progressive levels (longest chain counted in activities). */
  levels: number;
  progressive: Map<string, number>;
  sp: number;
}

/** Levels and indicators of an acyclic network; links naming unknown activities are ignored. */
export function topology(ids: string[], links: Link[]): Topology {
  const known = new Set(ids);
  const preds = new Map<string, string[]>(ids.map((id) => [id, []]));
  const succs = new Map<string, string[]>(ids.map((id) => [id, []]));
  for (const l of links) {
    if (!known.has(l.pred) || !known.has(l.succ)) continue;
    preds.get(l.succ)!.push(l.pred);
    succs.get(l.pred)!.push(l.succ);
  }
  const order = topoOrder(ids, preds, succs);
  const progressive = new Map<string, number>();
  for (const id of order) progressive.set(id, 1 + Math.max(0, ...preds.get(id)!.map((p) => progressive.get(p)!)));
  const n = ids.length;
  const m = Math.max(0, ...progressive.values());
  return { activities: n, levels: m, progressive, sp: n > 1 ? (m - 1) / (n - 1) : 1 };
}

function topoOrder(ids: string[], preds: Map<string, string[]>, succs: Map<string, string[]>): string[] {
  const waiting = new Map(ids.map((id) => [id, preds.get(id)!.length]));
  const order = ids.filter((id) => waiting.get(id) === 0);
  for (let i = 0; i < order.length; i++) {
    for (const s of succs.get(order[i])!) {
      waiting.set(s, waiting.get(s)! - 1);
      if (waiting.get(s) === 0) order.push(s);
    }
  }
  if (order.length < ids.length) throw new Error('network has a cycle; levels are undefined');
  return order;
}
