// SYNTHETIC hand-built project for the replay, slippage, rule-study and SQL
// tests. It is the eight-activity network of docs/HOW_IT_WORKS.md on an
// 8-hour Monday-to-Friday calendar starting Mon 8 Aug 2011 08:00, with four
// made-up status periods in which non-critical activity F starts late and takes
// over the critical path. Every expected value in the tests was counted by hand.
import { standardSpec } from '../../src/calendar.js';
import type { ActivityStatus, Link, Project } from '../../src/types.js';

const MON = 40763;
/** Serial at 08:00 of working day i (0 = Mon 8 Aug 2011). */
export const dayStart = (i: number) => MON + i + 2 * Math.floor(i / 5) + 8 / 24;
/** Serial at 17:00 of working day i. */
export const dayEnd = (i: number) => MON + i + 2 * Math.floor(i / 5) + 17 / 24;

const plan: [string, number, number][] = [
  // id, duration (days), baseline early start (day)
  ['A', 3, 0],
  ['B', 4, 3],
  ['C', 2, 3],
  ['D', 5, 7],
  ['E', 3, 5],
  ['F', 4, 5],
  ['G', 2, 12],
  ['H', 3, 14],
];

const L = (pred: string, succ: string): Link => ({ pred, succ, type: 'FS', lagH: 0 });

type S = [id: string, status: ActivityStatus['status'], startDay: number | null, actualDays: number, remainingDays: number];

/** Status rows; planned value = cost x share of the baseline span elapsed after `statusDay` days. */
function rows(statusDay: number, list: S[]): ActivityStatus[] {
  const given = new Map(list.map((s) => [s[0], s]));
  return plan.map(([id, dur, es]) => {
    const s = given.get(id) ?? [id, 'Not Started', null, 0, dur];
    const cost = dur * 100;
    const pct = s[1] === 'Finished' ? 1 : s[3] / (s[3] + s[4]);
    return {
      id,
      status: s[1],
      actualStart: s[2] === null ? null : dayStart(s[2]),
      actualDurH: s[3] * 8,
      remainingH: s[4] * 8,
      pctComplete: pct,
      ev: cost * pct,
      pv: cost * Math.min(1, Math.max(0, (statusDay - es) / dur)),
      ac: cost * pct,
    };
  });
}

export function handProject(): Project {
  return {
    code: 'HAND-01',
    name: 'Hand-checked example (synthetic)',
    calendar: standardSpec(),
    start: dayStart(0),
    baselineFinish: dayEnd(16),
    activities: plan.map(([id, dur, es]) => ({
      id,
      name: `Activity ${id}`,
      wbs: `1.${id}`,
      durationH: dur * 8,
      baselineStart: dayStart(es),
      baselineFinish: dayEnd(es + dur - 1),
      cost: dur * 100,
      fixedCost: 0,
    })),
    links: [L('A', 'B'), L('A', 'C'), L('B', 'D'), L('C', 'E'), L('C', 'F'), L('D', 'G'), L('E', 'G'), L('F', 'H'), L('G', 'H')],
    periods: [
      { index: 1, name: 'end of day 5', statusDate: dayEnd(4), rows: rows(5, [['A', 'Finished', 0, 3, 0], ['C', 'Finished', 3, 2, 0], ['B', 'Started', 3, 2, 2]]) },
      {
        index: 2,
        name: 'end of day 9',
        statusDate: dayEnd(8),
        rows: rows(9, [['A', 'Finished', 0, 3, 0], ['C', 'Finished', 3, 2, 0], ['B', 'Finished', 3, 4, 0], ['D', 'Started', 7, 2, 3], ['E', 'Started', 5, 4, 1]]),
      },
      {
        index: 3,
        name: 'end of day 12',
        statusDate: dayEnd(11),
        rows: rows(12, [['A', 'Finished', 0, 3, 0], ['C', 'Finished', 3, 2, 0], ['B', 'Finished', 3, 4, 0], ['D', 'Finished', 7, 5, 0], ['E', 'Finished', 5, 5, 0]]),
      },
      {
        index: 4,
        name: 'end of day 20',
        statusDate: dayEnd(19),
        rows: rows(20, [
          ['A', 'Finished', 0, 3, 0],
          ['C', 'Finished', 3, 2, 0],
          ['B', 'Finished', 3, 4, 0],
          ['D', 'Finished', 7, 5, 0],
          ['E', 'Finished', 5, 5, 0],
          ['F', 'Finished', 12, 4, 0],
          ['G', 'Finished', 12, 2, 0],
          ['H', 'Finished', 16, 3, 0],
        ]),
      },
    ],
    rejected: [],
  };
}
