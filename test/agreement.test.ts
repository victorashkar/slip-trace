import { describe, expect, it } from 'vitest';
import { checkAgreement } from '../src/agreement.js';
import { buildModel } from '../src/replay.js';
import { dayEnd, dayStart, handProject } from './helpers/handproject.js';

describe('agreement with stored dates (synthetic hand project)', () => {
  it('finds no mismatch when stored dates are the early dates', () => {
    const a = checkAgreement(buildModel(handProject(), 'logic'));
    expect(a.activities).toBe(8);
    expect(a.durationMatches).toBe(8);
    expect(a.earlyStartMatches).toBe(8);
    expect(a.logic['matches logic']).toBe(8);
    expect(a.mismatches).toEqual([]);
  });

  it('classifies a held-back start, an early start and a wrong finish', () => {
    const p = handProject();
    const f = p.activities.find((x) => x.id === 'F')!;
    f.baselineStart = dayStart(7); // logic allows day 5: held back two days
    f.baselineFinish = dayEnd(10);
    const e = p.activities.find((x) => x.id === 'E')!;
    e.baselineStart = dayStart(4); // C finishes at the end of day 4 (index): one day early
    e.baselineFinish = dayEnd(6);
    const h = p.activities.find((x) => x.id === 'H')!;
    h.baselineFinish = dayEnd(17); // 3-day activity stored as 4 days
    const a = checkAgreement(buildModel(p, 'logic'));
    expect(a.durationMatches).toBe(7);
    expect(a.logic).toEqual({
      'matches logic': 6,
      'later than logic (levelling or manual date)': 1,
      'earlier than logic (link not respected)': 1,
    });
    expect(a.earlyStartMatches).toBe(6);
    expect(a.mismatches.map((m) => [m.id, m.kind, m.differenceH])).toEqual([
      ['E', 'logic', -8],
      ['F', 'logic', 16],
      ['H', 'duration', 8],
    ]);
    // E's start is set by C (finish-to-start), F's too; H's mismatch is a duration, so no link is named
    expect(a.mismatches.map((m) => m.setBy)).toEqual(['C', 'C', undefined]);
  });

  it('in levelled mode the held-back start becomes the baseline and float shrinks', () => {
    const p = handProject();
    const f = p.activities.find((x) => x.id === 'F')!;
    f.baselineStart = dayStart(7);
    const m = buildModel(p, 'levelled');
    expect(m.baseline.byId.get('F')!.totalFloat / 8).toBe(3);
    expect((m.baseline.finish - m.startH) / 8).toBe(17);
  });
});
