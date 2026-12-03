import { describe, expect, it } from 'vitest';
import { LENGTH_BANDS, compareByLength, comparePaired, lengthBand, type PairedInput } from '../src/pairedrules.js';

const c = (caught: number, truth: number) => ({ flagged: 30, caught, truth });
const p = (code: string, periods: number, a: [number, number], b: [number, number]): PairedInput => ({ code, periods, a: c(...a), b: c(...b) });

describe('paired comparison of two watch lists', () => {
  // A rates .60 .70 .80 (median .70); B rates .65 .75 .10 (median .65).
  // Separate medians: B is 5 points worse. Per project: +.05, +.05, -.70 -> median +5 points.
  const flip = [p('X', 5, [12, 20], [13, 20]), p('Y', 5, [14, 20], [15, 20]), p('Z', 5, [16, 20], [2, 20])];
  const out = comparePaired(flip);

  it('the difference of medians and the median difference can have opposite signs', () => {
    expect(out.differenceOfMedians).toBeCloseTo(-0.05, 12);
    expect(out.medianDifference).toBeCloseTo(0.05, 12);
  });

  it('counts better, same and worse projects and the net extra catches: 1 + 1 - 14 = -12', () => {
    expect([out.projects, out.better, out.same, out.worse, out.netExtraCaught]).toEqual([3, 2, 0, 1, -12]);
  });

  it('lists the largest extra catches first, ties by code', () => {
    expect(out.largest).toEqual([
      { code: 'X', extraCaught: 1 },
      { code: 'Y', extraCaught: 1 },
      { code: 'Z', extraCaught: -14 },
    ]);
    expect(comparePaired(flip, 1).largest).toEqual([{ code: 'X', extraCaught: 1 }]);
  });

  it('leaves out projects with nothing to catch and counts ties as same', () => {
    const r = comparePaired([p('T', 3, [2, 2], [2, 2]), p('N', 3, [0, 0], [0, 0])]);
    expect([r.projects, r.better, r.same, r.worse, r.medianDifference, r.netExtraCaught]).toEqual([1, 0, 1, 0, 0, 0]);
  });

  it('gives nulls for an empty list', () => {
    const r = comparePaired([]);
    expect([r.projects, r.medianDifference, r.differenceOfMedians, r.largest]).toEqual([0, null, null, []]);
  });
});

describe('project length bands', () => {
  it('cuts at 10 and 20 status periods, upper bound inclusive', () => {
    expect([1, 10, 11, 20, 21, 118].map(lengthBand)).toEqual([LENGTH_BANDS[0], LENGTH_BANDS[0], LENGTH_BANDS[1], LENGTH_BANDS[1], LENGTH_BANDS[2], LENGTH_BANDS[2]]);
  });

  it('compares within each band and drops empty bands', () => {
    const list = [p('S1', 4, [1, 2], [2, 2]), p('S2', 9, [3, 3], [2, 3]), p('L1', 34, [10, 40], [30, 40])];
    const out = compareByLength(list);
    expect(out.map((g) => [g.band, g.projects, g.better, g.worse, g.netExtraCaught])).toEqual([
      [LENGTH_BANDS[0], 2, 1, 1, 0],
      [LENGTH_BANDS[2], 1, 1, 0, 20],
    ]);
    // short band: +.5 and -1/3 -> median (0.5 - 1/3) / 2
    expect(out[0].medianDifference).toBeCloseTo((0.5 - 1 / 3) / 2, 12);
  });
});
