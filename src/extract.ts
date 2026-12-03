// The committed extract: a few real projects already read from the DSLIB
// workbooks, stored as JSON so tests and the demo run without the raw files.
import type { Project } from './types.js';

export interface ExtractFile {
  source: string;
  release: string;
  retrieved: string;
  note: string;
  projects: Project[];
}

const r6 = (x: number) => Math.round(x * 1e6) / 1e6;

/** Round floats so the JSON stays small and stable between runs. */
export function compactProject(p: Project): Project {
  return {
    ...p,
    start: r6(p.start),
    baselineFinish: r6(p.baselineFinish),
    activities: p.activities.map((a) => ({ ...a, baselineStart: r6(a.baselineStart), baselineFinish: r6(a.baselineFinish), cost: Math.round(a.cost * 100) / 100, fixedCost: Math.round(a.fixedCost * 100) / 100 })),
    periods: p.periods.map((t) => ({
      ...t,
      statusDate: r6(t.statusDate),
      rows: t.rows.map((r) => ({
        ...r,
        actualStart: r.actualStart === null ? null : r6(r.actualStart),
        pctComplete: r6(r.pctComplete),
        pv: Math.round(r.pv * 100) / 100,
        ev: Math.round(r.ev * 100) / 100,
        ac: Math.round(r.ac * 100) / 100,
      })),
    })),
  };
}
