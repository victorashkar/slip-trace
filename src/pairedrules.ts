// Two watch lists compared project by project.
//
// "Median project caught 69.7% with list A and 64.3% with list B" compares two
// separate medians, usually of two different projects. It does not say that
// the typical project did worse with B. The paired view asks, for each project,
// whether B caught more or fewer of that project's driving activities than A,
// and how much of the overall difference a few projects account for.
import { catchRate, type RuleCounts } from './rulestudy.js';
import { median } from './projectgroups.js';

export interface PairedInput {
  code: string;
  /** Status periods of the project. */
  periods: number;
  a: RuleCounts;
  b: RuleCounts;
}

export interface PairedComparison {
  /** Projects with at least one driving activity to catch. */
  projects: number;
  /** Projects where B caught more, the same number, fewer driving activities than A. */
  better: number;
  same: number;
  worse: number;
  /** Median over projects of (B's catch rate - A's catch rate). */
  medianDifference: number | null;
  /** Median of B's rates minus median of A's rates: not a per-project comparison. */
  differenceOfMedians: number | null;
  /** Sum over projects of B's caught minus A's caught. */
  netExtraCaught: number;
  /** The projects with the largest extra catches, largest first. */
  largest: { code: string; extraCaught: number }[];
}

export function comparePaired(list: PairedInput[], largestCount = 3): PairedComparison {
  const ps = list.filter((p) => p.a.truth > 0);
  const extra = (p: PairedInput) => p.b.caught - p.a.caught;
  const ratesA = ps.map((p) => catchRate(p.a)!);
  const ratesB = ps.map((p) => catchRate(p.b)!);
  const medA = median(ratesA);
  const medB = median(ratesB);
  return {
    projects: ps.length,
    better: ps.filter((p) => extra(p) > 0).length,
    same: ps.filter((p) => extra(p) === 0).length,
    worse: ps.filter((p) => extra(p) < 0).length,
    medianDifference: median(ps.map((_, i) => ratesB[i] - ratesA[i])),
    differenceOfMedians: medA === null || medB === null ? null : medB - medA,
    netExtraCaught: ps.reduce((n, p) => n + extra(p), 0),
    largest: ps
      .map((p) => ({ code: p.code, extraCaught: extra(p) }))
      .sort((x, y) => y.extraCaught - x.extraCaught || x.code.localeCompare(y.code))
      .slice(0, largestCount),
  };
}

export const LENGTH_BANDS = ['up to 10 status periods', '11 to 20 status periods', 'more than 20 status periods'];

/** Project length by its number of status periods: the reporting history a coordinator can see. */
export function lengthBand(periods: number): string {
  return LENGTH_BANDS[periods <= 10 ? 0 : periods <= 20 ? 1 : 2];
}

/** The paired comparison for each length band, shortest first; empty bands are left out. */
export function compareByLength(list: PairedInput[]): ({ band: string } & PairedComparison)[] {
  return LENGTH_BANDS.map((band) => ({ band, ...comparePaired(list.filter((p) => lengthBand(p.periods) === band)) })).filter((g) => g.projects > 0);
}
