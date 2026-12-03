// What-if status updates on the hand project at status period 2 (end of day 9).
// Before any change: D is in progress with 3 days left (finishes day 12), E has
// 1 day left (day 10), F has not started (earliest day 9, 4 days, so day 13).
// G runs 12-14 and H 14-17: forecast finish day 17, no slip. Critical: D, G, H.
import { describe, expect, it } from 'vitest';
import { buildModel } from '../src/replay.js';
import { MAX_REMAINING_DAYS, parseEdits, reportedRemainingDays, whatIf, withRemaining } from '../src/whatif.js';
import { handProject } from './helpers/handproject.js';

const levelled = buildModel(handProject(), 'levelled');
const logic = buildModel(handProject(), 'logic');
const p2 = levelled.project.periods[1];
const days = (d: number) => d * 8;

describe('remaining durations reported at a status date', () => {
  it('lists only unfinished work: D 3, E 1, F 4, G 2, H 3 working days', () => {
    expect(Object.fromEntries(reportedRemainingDays(levelled, p2))).toEqual({ D: 3, E: 1, F: 4, G: 2, H: 3 });
  });
});

describe('what if F takes 6 days instead of 4 (levelled mode)', () => {
  const w = whatIf(levelled, p2, new Map([['F', days(6)]]));

  it('F runs days 9-15, H 15-18: the finish moves 1 working day later', () => {
    expect([w.slipBeforeDays, w.slipAfterDays, w.changeDays]).toEqual([0, 1, 1]);
    expect(w.finishAfter - w.finishBefore).toBeCloseTo(1, 6); // Tue 30 Aug to Wed 31 Aug 2011, both 17:00
  });

  it('F joins the critical path; D and G get 1 day of float and leave it', () => {
    expect(w.entered).toEqual(['F']);
    expect(w.left).toEqual(['D', 'G']);
    expect(w.after.schedule.byId.get('G')!.totalFloat).toBe(days(1));
  });

  it('explains the new finish: F waits for the status date, H waits for F', () => {
    expect(w.why.map((s) => [s.id, s.driver.kind])).toEqual([['F', 'statusDate'], ['H', 'link']]);
  });

  it('does not change the period it was given', () => {
    expect(p2.rows.find((r) => r.id === 'F')!.remainingH).toBe(days(4));
  });
});

describe('what if D finishes in 1 day instead of 3: the two scheduling modes disagree', () => {
  it('levelled: G is held to its planned start on day 12, so the finish stays at day 17; D gains 2 days of float', () => {
    const w = whatIf(levelled, p2, new Map([['D', days(1)]]));
    expect(w.changeDays).toBe(0);
    expect(w.left).toEqual(['D']);
    expect(w.after.schedule.byId.get('D')!.totalFloat).toBe(days(2));
    expect(w.why[0]).toMatchObject({ id: 'G', driver: { kind: 'earliest' } });
  });

  it('logic: G starts on day 10 when D and E finish, H waits for F (day 13) and the finish comes 1 day earlier', () => {
    const w = whatIf(logic, logic.project.periods[1], new Map([['D', days(1)]]));
    expect([w.slipAfterDays, w.changeDays]).toEqual([-1, -1]);
    expect(w.entered).toEqual(['F']);
    expect(w.left).toEqual(['D', 'G']);
  });
});

describe('edits that change nothing', () => {
  it('F at 0 days still finishes before G, so the finish and path stay', () => {
    const w = whatIf(levelled, p2, new Map([['F', 0]]));
    expect([w.changeDays, w.entered, w.left]).toEqual([0, [], []]);
  });

  it('no edits gives the replay result', () => {
    const w = whatIf(levelled, p2, new Map());
    expect(w.after.schedule.finish).toBe(w.before.schedule.finish);
  });
});

describe('reading typed remaining durations', () => {
  it('accepts working days with a point or a comma and converts them to hours', () => {
    const r = parseEdits(levelled, p2, [{ id: 'F', text: ' 6 ' }, { id: 'D', text: '2,5' }, { id: 'H', text: '0' }]);
    expect(r).toEqual({ ok: true, remainingH: new Map([['F', 48], ['D', 20], ['H', 0]]) });
  });

  it('names every problem by activity: unknown, finished, empty, negative, not a number, too large', () => {
    const r = parseEdits(levelled, p2, [
      { id: 'Z', text: '1' },
      { id: 'A', text: '1' },
      { id: 'F', text: '' },
      { id: 'G', text: '-1' },
      { id: 'H', text: '1e3' },
      { id: 'E', text: String(MAX_REMAINING_DAYS + 1) },
    ]);
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.messages).toHaveLength(6);
    expect(r.messages[0]).toMatch(/no activity "Z"/);
    expect(r.messages[1]).toMatch(/A is already finished/);
    expect(r.messages[2]).toMatch(/F is empty/);
    expect(r.messages[3]).toMatch(/G is "-1"/);
    expect(r.messages[4]).toMatch(/H is "1e3"/);
    expect(r.messages[5]).toMatch(/more than the 10000/);
  });

  it('adds a status row for an activity the period did not list', () => {
    const bare = { ...p2, rows: p2.rows.filter((r) => r.id !== 'H') };
    const out = withRemaining(levelled, bare, new Map([['H', days(5)]]));
    expect(out.rows.find((r) => r.id === 'H')).toMatchObject({ status: 'Not Started', remainingH: 40, actualStart: null });
  });
});
