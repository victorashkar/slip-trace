// Slip warnings on the SYNTHETIC hand project (test/helpers/handproject.ts).
// From the hand-checked status-date tests (schedulequality.test.ts):
//   status 1: BEI 1.0, CPLI 1.0, slip 0
//   status 2: BEI 0.6 (E and F due, not finished), CPLI 1.0, slip 0
//   status 3: BEI 5/6, CPLI 5/7, slip 2 (F takes the finish from day 17 to 19)
//   status 4: all finished, slip 2
// Pairs scored: 1->2 (no growth), 2->3 (grew by 2), 3->4 (no growth).
import { describe, expect, it } from 'vitest';
import { buildModel, replayAll } from '../src/replay.js';
import { slippageReport } from '../src/slippage.js';
import { baseRate, poolSlipWarnings, precision, recall, scoreSlipWarnings, statusPoints, warns, type StatusPoint } from '../src/slipwarning.js';
import { handProject } from './helpers/handproject.js';

const model = buildModel(handProject(), 'levelled');
const states = replayAll(model);
const points = statusPoints(model, states, slippageReport(model, states));

describe('status points', () => {
  it('carry BEI, CPLI and slip per status date', () => {
    expect(points.map((p) => [p.bei, p.cpli, p.slipDays, p.complete])).toEqual([
      [1, 1, 0, false],
      [0.6, 1, 0, false],
      [5 / 6, 5 / 7, 2, false],
      [1, null, 2, true],
    ]);
  });
});

describe('scores on the hand project', () => {
  it('BEI warns at status 2 and 3; the warning at 2 comes before the slip appears', () => {
    const c = scoreSlipWarnings(points, 'bei');
    expect(c).toEqual({ pairs: 3, grew: 1, warned: 2, hits: 1 });
    expect([baseRate(c), precision(c), recall(c)]).toEqual([1 / 3, 1 / 2, 1]);
  });

  it('CPLI and slip growth only warn at status 3, once the slip is there, and miss', () => {
    expect(scoreSlipWarnings(points, 'cpli')).toEqual({ pairs: 3, grew: 1, warned: 1, hits: 0 });
    expect(scoreSlipWarnings(points, 'slipGrew')).toEqual({ pairs: 3, grew: 1, warned: 1, hits: 0 });
  });

  it('a minimum growth of 3 days makes the 2-day slip not count', () => {
    expect(scoreSlipWarnings(points, 'bei', 3)).toEqual({ pairs: 3, grew: 0, warned: 2, hits: 0 });
  });
});

describe('rules', () => {
  const pt = (bei: number | null, cpli: number | null, slipDays: number, slipChangeDays: number, complete = false): StatusPoint => ({ bei, cpli, slipDays, slipChangeDays, complete });

  it('the 0.95 threshold is strict and a missing index never warns', () => {
    expect([warns(pt(0.95, null, 0, 0), 'bei'), warns(pt(0.949, null, 0, 0), 'bei'), warns(pt(null, null, 0, 0), 'bei'), warns(pt(null, null, 0, 0), 'cpli')]).toEqual([false, true, false, false]);
  });

  it('skips pairs that start complete and pools by adding counts', () => {
    const a = scoreSlipWarnings([pt(0.5, 1, 0, 0), pt(1, 1, 1, 1, true), pt(1, null, 5, 4, true)], 'bei');
    expect(a).toEqual({ pairs: 1, grew: 1, warned: 1, hits: 1 });
    const pooled = poolSlipWarnings([a, scoreSlipWarnings(points, 'bei')]);
    expect(pooled).toEqual({ pairs: 4, grew: 2, warned: 3, hits: 2 });
    expect([baseRate({ pairs: 0, grew: 0, warned: 0, hits: 0 }), precision({ pairs: 1, grew: 0, warned: 0, hits: 0 })]).toEqual([null, null]);
  });
});
