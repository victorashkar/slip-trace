// What-if status updates on the hand project at status period 2 (end of day 9).
// Before any change: D is in progress with 3 days left (finishes day 12), E has
// 1 day left (day 10), F has not started (earliest day 9, 4 days, so day 13).
// G runs 12-14 and H 14-17: forecast finish day 17, no slip. Critical: D, G, H.
import { describe, expect, it } from 'vitest';
import { buildModel } from '../src/replay.js';
import { MAX_REMAINING_DAYS, parseEdits, reportedRemainingDays, serialOfIsoDate, whatIf, withRemaining, type StatusUpdate } from '../src/whatif.js';
import { handProject } from './helpers/handproject.js';

const levelled = buildModel(handProject(), 'levelled');
const logic = buildModel(handProject(), 'logic');
const p2 = levelled.project.periods[1];
const days = (d: number) => d * 8;
const remaining = (...e: [string, number][]): StatusUpdate => ({ remainingH: new Map(e), startNotBefore: new Map() });
const startsOn = (...e: [string, string][]): StatusUpdate => ({ remainingH: new Map(), startNotBefore: new Map(e.map(([id, d]) => [id, serialOfIsoDate(d)!])) });

describe('remaining durations reported at a status date', () => {
  it('lists only unfinished work: D 3, E 1, F 4, G 2, H 3 working days', () => {
    expect(Object.fromEntries(reportedRemainingDays(levelled, p2))).toEqual({ D: 3, E: 1, F: 4, G: 2, H: 3 });
  });
});

describe('what if F takes 6 days instead of 4 (levelled mode)', () => {
  const w = whatIf(levelled, p2, remaining(['F', days(6)]));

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
    const w = whatIf(levelled, p2, remaining(['D', days(1)]));
    expect(w.changeDays).toBe(0);
    expect(w.left).toEqual(['D']);
    expect(w.after.schedule.byId.get('D')!.totalFloat).toBe(days(2));
    expect(w.why[0]).toMatchObject({ id: 'G', driver: { kind: 'earliest' } });
  });

  it('logic: G starts on day 10 when D and E finish, H waits for F (day 13) and the finish comes 1 day earlier', () => {
    const w = whatIf(logic, logic.project.periods[1], remaining(['D', days(1)]));
    expect([w.slipAfterDays, w.changeDays]).toEqual([-1, -1]);
    expect(w.entered).toEqual(['F']);
    expect(w.left).toEqual(['D', 'G']);
  });
});

describe('edits that change nothing', () => {
  it('F at 0 days still finishes before G, so the finish and path stay', () => {
    const w = whatIf(levelled, p2, remaining(['F', 0]));
    expect([w.changeDays, w.entered, w.left]).toEqual([0, [], []]);
  });

  it('no edits gives the replay result', () => {
    const w = whatIf(levelled, p2, remaining());
    expect(w.after.schedule.finish).toBe(w.before.schedule.finish);
  });
});

describe('reading typed remaining durations', () => {
  it('accepts working days with a point or a comma and converts them to hours', () => {
    const r = parseEdits(levelled, p2, [{ id: 'F', remaining: ' 6 ' }, { id: 'D', remaining: '2,5' }, { id: 'H', remaining: '0' }]);
    expect(r).toEqual({ ok: true, update: { remainingH: new Map([['F', 48], ['D', 20], ['H', 0]]), startNotBefore: new Map() } });
  });

  it('names every problem by activity: unknown, finished, empty, negative, not a number, too large', () => {
    const r = parseEdits(levelled, p2, [
      { id: 'Z', remaining: '1' },
      { id: 'A', remaining: '1' },
      { id: 'F', remaining: '' },
      { id: 'G', remaining: '-1' },
      { id: 'H', remaining: '1e3' },
      { id: 'E', remaining: String(MAX_REMAINING_DAYS + 1) },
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
    const out = withRemaining(bare, new Map([['H', days(5)]]));
    expect(out.rows.find((r) => r.id === 'H')).toMatchObject({ status: 'Not Started', remainingH: 40, actualStart: null });
  });
});

describe('what if an activity cannot start before a date (status date: end of Thu 18 Aug 2011)', () => {
  it('reads 2011-08-08 as Excel serial 40763 and refuses dates that do not exist', () => {
    expect(serialOfIsoDate('2011-08-08')).toBe(40763);
    expect(serialOfIsoDate('2011-02-30')).toBeNull();
    expect(serialOfIsoDate('22/08/2011')).toBeNull();
  });

  it('F not before Tue 23 Aug (day 11): F runs 11-15, H 15-18, the finish moves 1 day in both modes', () => {
    for (const m of [levelled, logic]) {
      const w = whatIf(m, m.project.periods[1], startsOn(['F', '2011-08-23']));
      expect([w.changeDays, w.entered, w.left], m.mode).toEqual([1, ['F'], ['D', 'G']]);
      expect(w.why[0], m.mode).toMatchObject({ id: 'F', reason: 'Cannot start before 2011-08-23, the date entered in the what-if.' });
    }
  });

  it('F not before Mon 22 Aug (day 10) uses up its last day of float: no change in the finish, but F becomes critical', () => {
    const w = whatIf(levelled, p2, startsOn(['F', '2011-08-22']));
    expect([w.changeDays, w.entered, w.left]).toEqual([0, ['F'], []]);
  });

  it('a Saturday means the next working day: Sat 20 Aug gives the same schedule as Mon 22 Aug', () => {
    const sat = whatIf(levelled, p2, startsOn(['F', '2011-08-20']));
    expect(sat.after.schedule.byId.get('F')!.es).toBe(whatIf(levelled, p2, startsOn(['F', '2011-08-22'])).after.schedule.byId.get('F')!.es);
  });

  it('a date before the planned start changes nothing in levelled mode, and the reason stays the plan', () => {
    // G is planned to start on day 12 (Wed 24 Aug); "not before Mon 22 Aug" is weaker
    const w = whatIf(levelled, p2, startsOn(['G', '2011-08-22']));
    expect(w.changeDays).toBe(0);
    expect(w.why.find((s) => s.id === 'G')!.reason).toMatch(/^Starts when D finishes/);
  });

  it('combines a duration and a start date typed for different activities', () => {
    const r = parseEdits(levelled, p2, [{ id: 'F', startNotBefore: '2011-08-23' }, { id: 'H', remaining: '4' }]);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    // F 11-15, H 15-19: 2 days later
    expect(whatIf(levelled, p2, r.update).changeDays).toBe(2);
  });

  it('names every bad date: on the status date, not a date, too late, already started; an empty box is no change', () => {
    const r = parseEdits(levelled, p2, [
      { id: 'F', startNotBefore: '2011-08-18' },
      { id: 'G', startNotBefore: '2011-13-01' },
      { id: 'H', startNotBefore: '2031-08-23' },
      { id: 'D', startNotBefore: '2011-08-23' },
      { id: 'E', startNotBefore: '  ' },
    ]);
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.messages).toEqual([
      'Start date of activity F is 2011-08-18, on or before the status date 2011-08-18: work not started can already start no earlier than the status date.',
      'Start date of activity G is "2011-13-01": enter a date as YYYY-MM-DD.',
      'Start date of activity H is 2031-08-23, more than 3650 days after the status date.',
      'Activity D has already started, so a "cannot start before" date does not apply.',
    ]);
  });
});
