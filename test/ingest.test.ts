import { describe, expect, it } from 'vitest';
import { IngestError, readProject } from '../src/ingest.js';
import { fakeWorkbook } from './helpers/workbook.js';

const MON = 40763; // Mon 8 Aug 2011
const at = (d: number, h: number) => d + h / 24;

const base = {
  project: { name: 'Synthetic', start: at(MON, 8), end: at(MON + 4, 17) },
  activities: [
    { id: 10, name: 'Phase A', wbs: '1.1' }, // summary row: has children 1.1.1, 1.1.2
    { id: 1, name: 'Dig', wbs: '1.1.1', start: at(MON, 8), end: at(MON + 1, 17), dur: '2d', cost: 100, fixedCost: 30 },
    { id: 2, name: 'Pour', wbs: '1.1.2', preds: '1FS', start: at(MON + 2, 8), end: at(MON + 2, 12), dur: '4h', cost: 50 },
    { id: 3, name: 'Cure', wbs: '1.2', preds: '2SS+1d;1FF-2h', start: at(MON + 3, 8), end: at(MON + 4, 17), dur: '2d' },
    { id: 4, name: 'Bad', wbs: '1.3', start: at(MON, 8), end: at(MON, 8), dur: 'soon' },
    { id: 5, name: 'Odd link', wbs: '1.4', preds: '3XX', start: at(MON, 8), end: at(MON, 8), dur: '0' },
  ],
  periods: [
    {
      index: 2,
      statusDate: at(MON + 1, 17),
      rows: [
        { id: 1, tracking: 'Finished', actualStart: at(MON, 8), actualDur: '2d', pct: 1, ev: 100, pv: 100, ac: 90 },
        { id: 2, tracking: 'Not Started', remaining: '4h' },
        { id: 3, tracking: 'Started', actualStart: null, remaining: '1d' },
      ],
    },
    {
      index: 1,
      statusDate: at(MON, 17),
      sheetName: 'Project Control - TP1 ',
      rows: [{ id: 1, tracking: 'Started', actualStart: at(MON, 8), actualDur: '1d', remaining: '1d 2h', pct: 0.5 }],
    },
  ],
};

describe('readProject on a synthetic DSLIB-shaped workbook', () => {
  const p = readProject('X-01', 'Synthetic', fakeWorkbook(base));

  it('reads the calendar from the Agenda sheet', () => {
    expect(p.calendar.workHours.filter(Boolean)).toHaveLength(8);
    expect(p.calendar.workDays).toEqual([true, true, true, true, true, false, false]);
  });

  it('skips summary rows and keeps work activities with durations in hours', () => {
    expect(p.activities.map((a) => a.id)).toEqual(['1', '2', '3', '5']);
    expect(p.activities.find((a) => a.id === '1')!.durationH).toBe(16);
    expect(p.activities.find((a) => a.id === '2')!.durationH).toBe(4);
  });

  it('reads the total cost and the fixed part charged at the start (0 when the cell is empty)', () => {
    expect(p.activities.slice(0, 2).map((a) => [a.cost, a.fixedCost])).toEqual([
      [100, 30],
      [50, 0],
    ]);
  });

  it('reads every link with its type and lag', () => {
    expect(p.links).toEqual([
      { pred: '1', succ: '2', type: 'FS', lagH: 0 },
      { pred: '2', succ: '3', type: 'SS', lagH: 8 },
      { pred: '1', succ: '3', type: 'FF', lagH: -2 },
    ]);
  });

  it('rejects bad rows with a stated reason instead of guessing', () => {
    expect(p.rejected).toContainEqual({ where: 'activity 4', reason: 'unreadable duration "soon"' });
    expect(p.rejected).toContainEqual({ where: 'activity 5', reason: 'cannot read predecessor "3XX"' });
    expect(p.rejected).toContainEqual({ where: 'TP2 activity 3', reason: 'Started but no actual start' });
  });

  it('reads tracking periods in order, including sheets named "Project Control - TP1 "', () => {
    expect(p.periods.map((t) => t.index)).toEqual([1, 2]);
    const tp1 = p.periods[0].rows[0];
    expect(tp1).toMatchObject({ id: '1', status: 'Started', actualDurH: 8, remainingH: 10, pctComplete: 0.5 });
    const tp2 = p.periods[1].rows;
    expect(tp2.find((r) => r.id === '1')).toMatchObject({ status: 'Finished', remainingH: 0, ev: 100, pv: 100, ac: 90 });
    expect(tp2.find((r) => r.id === '2')).toMatchObject({ status: 'Not Started', actualStart: null, remainingH: 4 });
  });
});

describe('project-level failures', () => {
  it('needs a calendar', () => {
    expect(() => readProject('X', 'x', fakeWorkbook({ ...base, agenda: false }))).toThrow(IngestError);
  });
  it('needs baseline dates on the project row', () => {
    const wb = fakeWorkbook({ ...base, project: { name: 'x', start: null, end: null } });
    expect(() => readProject('X', 'x', wb)).toThrow(/no baseline dates/);
  });
});
