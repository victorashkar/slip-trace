// The early-warning signals on the hand project, counted by hand.
// Unfinished, non-critical work and its float (working days):
//   status 1 (day 5):  E 4, F 5      (baseline: E 4, F 5)
//   status 2 (day 9):  E 2, F 1
//   status 3 (day 12): G 2           (G was critical at status 2)
// The path moves to new work once: F becomes critical at status 3.
import { describe, expect, it } from 'vitest';
import { hitRate, namedRate, poolWarnings, scoreWarnings, warningList } from '../src/leadindicator.js';
import { buildModel, replayAll } from '../src/replay.js';
import { slippageReport } from '../src/slippage.js';
import { handProject } from './helpers/handproject.js';

const model = buildModel(handProject());
const reports = slippageReport(model, replayAll(model));

describe('warning lists', () => {
  it('near-critical at k = 5 lists E and F at status 1 and 2, G at status 3', () => {
    expect([0, 1, 2, 3].map((i) => warningList(reports, i, 'nearCritical', 5))).toEqual([['E', 'F'], ['E', 'F'], ['G'], []]);
  });

  it('k = 2 drops E (4) and F (5) at status 1', () => {
    expect(warningList(reports, 0, 'nearCritical', 2)).toEqual([]);
    expect(warningList(reports, 1, 'nearCritical', 2)).toEqual(['E', 'F']);
  });

  it('eroding needs the float to shrink: nothing at status 1 (equal to baseline), E and F at 2, not G at 3 (0 to 2 is growth)', () => {
    expect([0, 1, 2].map((i) => warningList(reports, i, 'eroding', 5))).toEqual([[], ['E', 'F'], []]);
  });
});

describe('scores', () => {
  it('near-critical (k = 5): 3 pairs, 1 move, 3 warnings, the move named; F listed 2 dates ahead', () => {
    const c = scoreWarnings(reports, 'nearCritical', 5);
    expect(c).toEqual({ pairs: 3, moves: 1, warned: 3, named: 1, leadPeriods: [2] });
    expect([namedRate(c), hitRate(c)]).toEqual([1, 1 / 3]);
  });

  it('eroding (k = 5): 1 warning and it is the hit; F listed 1 date ahead', () => {
    const c = scoreWarnings(reports, 'eroding', 5);
    expect(c).toEqual({ pairs: 3, moves: 1, warned: 1, named: 1, leadPeriods: [1] });
    expect([namedRate(c), hitRate(c)]).toEqual([1, 1]);
  });

  it('k = 0 warns of nothing and misses the move', () => {
    const c = scoreWarnings(reports, 'nearCritical', 0);
    expect(c).toEqual({ pairs: 3, moves: 1, warned: 0, named: 0, leadPeriods: [0] });
    expect([namedRate(c), hitRate(c)]).toEqual([0, null]);
  });

  it('pools by adding counts', () => {
    const a = scoreWarnings(reports, 'nearCritical', 5);
    expect(poolWarnings([a, a])).toEqual({ pairs: 6, moves: 2, warned: 6, named: 2, leadPeriods: [2, 2] });
  });
});
