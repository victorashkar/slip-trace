// Splits the rule study by project sector and by network shape, adding counts
// (never averaging rates) so that each group's rates are pooled like the whole.
import { RULES, catchRate, poolRules, type RuleCounts, type RuleName } from './rulestudy.js';

/** Groups with fewer projects than this are reported together as "Other". */
export const MIN_GROUP = 5;

/** "Construction (commercial building)" -> "Construction"; "Event management" -> "Event Management"; "IT" stays. */
export function sectorGroup(sector: string): string {
  const s = sector.split('(')[0].trim();
  if (!s) return 'Unknown';
  return s.split(/\s+/).map((w) => (w === w.toUpperCase() ? w : w[0].toUpperCase() + w.slice(1).toLowerCase())).join(' ');
}

export const SP_BANDS = ['SP below 0.25 (mostly parallel)', 'SP 0.25 to 0.5', 'SP 0.5 to 0.75', 'SP 0.75 or more (mostly serial)'];

/** Network shape from the serial/parallel indicator, in quarters. */
export function spBand(sp: number | null): string {
  return sp === null ? 'unknown' : SP_BANDS[Math.min(3, Math.floor(sp * 4))];
}

export interface GroupInput {
  group: string;
  periodsCompared: number;
  pathChanges: number;
  rules: Record<RuleName, RuleCounts>;
}

export interface GroupSummary {
  group: string;
  projects: number;
  /** Projects where the critical path changed at least once between status dates. */
  projectsPathMoved: number;
  periodsCompared: number;
  pathChanges: number;
  rules: Record<RuleName, RuleCounts>;
  /**
   * Median of the projects' own catch rates (projects with nothing to catch
   * left out). Pooled counts weigh long projects heavily; the median gives
   * each project one vote.
   */
  medianCatchRate: Record<RuleName, number | null>;
}

export function median(xs: number[]): number | null {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

/** Each rule's median of the projects' own catch rates; projects with nothing to catch are left out. */
export function medianCatchRates(projects: Record<RuleName, RuleCounts>[]): Record<RuleName, number | null> {
  return Object.fromEntries(RULES.map((r) => [r, median(projects.map((p) => catchRate(p[r])).filter((x): x is number => x !== null))])) as Record<RuleName, number | null>;
}

/**
 * One summary per group, in `order` if given, else largest first. Groups
 * smaller than `minGroup` are merged into "Other" (placed last), so no rate
 * rests on two or three projects.
 */
export function summarizeGroups(list: GroupInput[], minGroup = MIN_GROUP, order?: string[]): GroupSummary[] {
  const rank = (g: string) => (g === 'Other' ? Infinity : order ? order.indexOf(g) : 0);
  const size = new Map<string, number>();
  for (const p of list) size.set(p.group, (size.get(p.group) ?? 0) + 1);
  const name = (g: string) => (size.get(g)! < minGroup ? 'Other' : g);
  const groups = new Map<string, GroupInput[]>();
  for (const p of list) (groups.get(name(p.group)) ?? groups.set(name(p.group), []).get(name(p.group))!).push(p);
  return [...groups]
    .map(([group, ps]) => ({
      group,
      projects: ps.length,
      projectsPathMoved: ps.filter((p) => p.pathChanges > 0).length,
      periodsCompared: ps.reduce((n, p) => n + p.periodsCompared, 0),
      pathChanges: ps.reduce((n, p) => n + p.pathChanges, 0),
      rules: poolRules(ps.map((p) => p.rules)),
      medianCatchRate: medianCatchRates(ps.map((p) => p.rules)),
    }))
    .sort((a, b) => rank(a.group) - rank(b.group) || b.projects - a.projects || a.group.localeCompare(b.group));
}
