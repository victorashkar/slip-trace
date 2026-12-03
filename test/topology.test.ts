// SYNTHETIC networks; every level and SP below was worked out by hand.
import { describe, expect, it } from 'vitest';
import { spDifference } from '../src/analysissheet.js';
import { topology } from '../src/topology.js';
import type { Link, LinkType } from '../src/types.js';
import { handProject } from './helpers/handproject.js';

const link = (pred: string, succ: string, type: LinkType = 'FS', lagH = 0): Link => ({ pred, succ, type, lagH });

describe('progressive levels and SP', () => {
  // A -> C -> E -> F -> H, A and B -> D -> F, B -> G -> H
  // levels: A, B 1; C, D, G 2; E 3; F 4; H 5
  // n = 8, m = 5, SP = (5 - 1) / (8 - 1) = 4/7
  const ids = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'];
  const links = [link('A', 'C'), link('A', 'D'), link('B', 'D'), link('C', 'E'), link('D', 'F'), link('E', 'F'), link('B', 'G'), link('F', 'H'), link('G', 'H')];
  const t = topology(ids, links);

  it('puts each activity one level after its highest predecessor', () => {
    expect(Object.fromEntries(t.progressive)).toEqual({ A: 1, B: 1, C: 2, D: 2, E: 3, F: 4, G: 2, H: 5 });
    expect(t.levels).toBe(5);
    expect(t.sp).toBeCloseTo(4 / 7, 12);
  });

  it('gives the levels of the HOW_IT_WORKS example: A; B, C; D, E, F; G; H', () => {
    const p = handProject();
    const h = topology(p.activities.map((a) => a.id), p.links);
    expect(Object.fromEntries(h.progressive)).toEqual({ A: 1, B: 2, C: 2, D: 3, E: 3, F: 3, G: 4, H: 5 });
    expect(h.sp).toBeCloseTo(4 / 7, 12);
  });

  it('ignores link type, lag and redundant links: only who follows whom counts', () => {
    const other = links.map((l, i) => link(l.pred, l.succ, (['SS', 'FF', 'SF', 'FS'] as const)[i % 4], -8 * i));
    expect(topology(ids, [...other, link('A', 'H')]).progressive).toEqual(t.progressive);
  });

  it('gives 1 for a single chain and 0 when nothing is linked', () => {
    expect(topology(['a', 'b', 'c', 'd'], [link('a', 'b'), link('b', 'c'), link('c', 'd')]).sp).toBe(1);
    expect(topology(['a', 'b', 'c', 'd'], []).sp).toBe(0);
    expect(topology(['a'], []).sp).toBe(1);
  });

  it('skips links to activities not in the list and refuses a cycle', () => {
    expect(topology(['a', 'b'], [link('a', 'b'), link('x', 'a')]).levels).toBe(2);
    expect(() => topology(['a', 'b'], [link('a', 'b'), link('b', 'a')])).toThrow('cycle');
  });
});

describe('SP against the analysis sheet', () => {
  const facts = (sp: number | null, activities: number | null = 49) => ({ sector: 'IT', sp, activities });

  it('agrees within the sheet\'s two decimals, cut off or rounded', () => {
    expect(spDifference(0.429, 49, 60, facts(0.42))).toBeNull();
    expect(spDifference(0.569, 49, 60, facts(0.57))).toBeNull();
  });

  it('names the likeliest cause of a difference', () => {
    expect(spDifference(0, 17, 0, facts(0.37))).toBe('the workbook has no links');
    expect(spDifference(0.511, 46, 60, facts(0.47))).toBe('activity count differs: sheet 49, workbook 46');
    expect(spDifference(0.5, 49, 60, facts(0.45))).toBe('same activities, different longest chain');
    expect(spDifference(0.5, 49, 60, facts(null))).toBe('the sheet gives no SP');
    expect(spDifference(0.5, 49, 60, undefined)).toBe('the sheet gives no SP');
  });
});
