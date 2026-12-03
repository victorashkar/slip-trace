// The plan check rows and summary on the hand project with three planted
// mismatches (the same ones as test/agreement.test.ts).
import { describe, expect, it } from 'vitest';
import { checkAgreement } from '../src/agreement.js';
import { buildModel } from '../src/replay.js';
import { mismatchRows, planCheckHtml } from '../web/plancheck.js';
import { dayEnd, dayStart, handProject } from './helpers/handproject.js';

function planted() {
  const p = handProject();
  const set = (id: string, start: number | null, finish: number) => {
    const a = p.activities.find((x) => x.id === id)!;
    if (start !== null) a.baselineStart = start;
    a.baselineFinish = finish;
  };
  set('F', dayStart(7), dayEnd(10)); // logic allows day 5: held back 2 days
  set('E', dayStart(4), dayEnd(6)); // C finishes at the end of day 4: starts 1 day early
  set('H', null, dayEnd(17)); // 3-day activity stored as 4 days
  return buildModel(p, 'levelled');
}

describe('plan check', () => {
  const m = planted();
  const a = checkAgreement(m);
  const rows = mismatchRows(m, a);

  it('lists logic mismatches largest first, then durations, with the predecessor that sets the logic date', () => {
    expect(rows).toEqual([
      { id: 'F', name: 'Activity F', stored_start: '2011-08-17', difference_days: 2, cause: 'later than logic (levelling or manual date)', set_by: 'C' },
      { id: 'E', name: 'Activity E', stored_start: '2011-08-12', difference_days: -1, cause: 'earlier than logic (link not respected)', set_by: 'C' },
      { id: 'H', name: 'Activity H', stored_start: '2011-08-26', difference_days: 1, cause: 'stored finish differs from start + duration on the calendar', set_by: '' },
    ]);
  });

  it('summarises the counts in words', () => {
    const text = planCheckHtml(a, rows).replace(/<[^>]+>/g, '');
    expect(text).toContain('Of 8 activities, 6 start exactly when their predecessors allow, 1 start later');
    expect(text).toContain('1 start earlier than a link allows');
    expect(text).toContain('1 stored finishes do not equal start plus duration');
  });

  it('says so when the stored plan is exactly the logic', () => {
    const clean = buildModel(handProject(), 'levelled');
    const html = planCheckHtml(checkAgreement(clean), mismatchRows(clean, checkAgreement(clean)));
    expect(html).toContain('Every stored start is what the logic gives.');
    expect(html).toContain('Every stored finish equals start plus duration');
  });
});
