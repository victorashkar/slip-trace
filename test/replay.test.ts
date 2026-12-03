import { describe, expect, it } from 'vitest';
import { buildModel, replayAll } from '../src/replay.js';
import { asBuiltPath, catchRate, falseAlarmRate, poolRules, studyProject } from '../src/rulestudy.js';
import { slippageReport } from '../src/slippage.js';
import { dayEnd, handProject } from './helpers/handproject.js';

const model = buildModel(handProject());
const states = replayAll(model);
const report = slippageReport(model, states);
const day = (h: number) => (h - model.startH) / 8;

describe('baseline of the hand project', () => {
  it('finishes after 17 working days on Tue 30 Aug 2011 17:00 with path A-B-D-G-H', () => {
    expect(day(model.baseline.finish)).toBe(17);
    expect(model.cal.toSerial(model.baseline.finish, 'finish')).toBeCloseTo(dayEnd(16), 6);
    expect([...model.baselineCritical]).toEqual(['A', 'B', 'D', 'G', 'H']);
  });
});

describe('replay of the four status periods', () => {
  it('period 1: on track, F has 5 days of float', () => {
    const s = states[0].schedule;
    expect(day(s.finish)).toBe(17);
    expect(s.byId.get('F')!.totalFloat / 8).toBe(5);
    expect(s.byId.get('E')!.totalFloat / 8).toBe(4);
    expect([...states[0].critical]).toEqual(['B', 'D', 'G', 'H']);
  });

  it('period 2: F not started yet, its float is down to 1 day; E overran but has 2 days left', () => {
    const s = states[1].schedule;
    expect(day(s.finish)).toBe(17);
    expect(s.byId.get('F')).toMatchObject({ es: model.startH + 72, totalFloat: 8 });
    expect(s.byId.get('E')!.totalFloat / 8).toBe(2);
  });

  it('period 3: F still not started, takes over the path and the finish slips 2 days', () => {
    const s = states[2].schedule;
    expect(day(s.finish)).toBe(19);
    expect([...states[2].critical].sort()).toEqual(['F', 'H']);
    expect(states[2].driving).toEqual(['F', 'H']);
    expect(s.byId.get('G')!.totalFloat / 8).toBe(2);
  });

  it('period 4: everything finished on day 19', () => {
    expect(states[3].unfinished.size).toBe(0);
    expect(day(states[3].schedule.finish)).toBe(19);
  });
});

describe('slippage report', () => {
  it('shows the slip by period and when it happened', () => {
    expect(report.map((r) => r.slipDays)).toEqual([0, 0, 2, 2]);
    expect(report.map((r) => r.slipChangeDays)).toEqual([0, 0, 2, 0]);
  });

  it('records the path change in period 3: F and H in, D, G out of the comparison set', () => {
    const p3 = report[2];
    expect(p3.criticalChanged).toBe(true);
    expect(p3.entered).toEqual(['F']);
    expect(p3.left).toEqual(['G']); // D finished, so it is not counted as leaving
    expect(p3.drivers).toEqual(['F', 'H']);
    const f = p3.activities.find((a) => a.id === 'F')!;
    expect(f).toMatchObject({ newlyCritical: true, baselineCritical: false, startVarDays: 7, finishVarDays: 7, baselineFloatDays: 5, floatDays: 0, floatUsedDays: 5, finishMoveDays: 3 });
  });

  it('does not flag a change when only finished work leaves the path', () => {
    expect(report[0].criticalChanged).toBe(false);
    expect(report[1].criticalChanged).toBe(false);
  });
});

describe('rule study on the hand project (threshold 5 working days)', () => {
  const st = studyProject(model, states, 5);

  it('traces the as-built driving path A-C-F-H', () => {
    expect(st.asBuilt).toEqual(['A', 'C', 'F', 'H']);
  });

  it('matches the hand count per period', () => {
    expect(st.periods.map((p) => p.truth)).toEqual([['F', 'H'], ['F', 'H'], ['F', 'H']]);
    expect(st.periods.map((p) => [p.rules.baselineCritical.flagged, p.rules.baselineCritical.caught])).toEqual([[4, 1], [3, 1], [2, 1]]);
    expect(st.periods.map((p) => [p.rules.currentCritical.flagged, p.rules.currentCritical.caught])).toEqual([[4, 1], [3, 1], [2, 2]]);
    expect(st.periods.map((p) => [p.rules.lowFloat.flagged, p.rules.lowFloat.caught])).toEqual([[6, 2], [5, 2], [3, 2]]);
  });

  it('gives catch and false-alarm rates of 3/6 and 6/9, 4/6 and 5/9, 6/6 and 8/14', () => {
    const t = st.totals;
    expect([catchRate(t.baselineCritical), falseAlarmRate(t.baselineCritical)]).toEqual([3 / 6, 6 / 9]);
    expect([catchRate(t.currentCritical), falseAlarmRate(t.currentCritical)]).toEqual([4 / 6, 5 / 9]);
    expect([catchRate(t.lowFloat), falseAlarmRate(t.lowFloat)]).toEqual([6 / 6, 8 / 14]);
  });

  it('pools projects by adding counts, not by averaging rates', () => {
    const one = { baselineCritical: { flagged: 4, caught: 1, truth: 2 }, currentCritical: { flagged: 1, caught: 1, truth: 1 }, lowFloat: { flagged: 0, caught: 0, truth: 0 } };
    const p = poolRules([st.totals, one]);
    // baseline: (3 + 1) / (6 + 2) = 50%, not the mean of 50% and 50%; current: (4 + 1) / (6 + 1) = 5/7
    expect(p.baselineCritical).toEqual({ flagged: 13, caught: 4, truth: 8 });
    expect(catchRate(p.currentCritical)).toBe(5 / 7);
    expect(p.lowFloat).toEqual(st.totals.lowFloat);
  });

  it('stops the as-built trace at a gap longer than the limit: C finished on day 5, F started on day 12', () => {
    const final = states[3].schedule;
    expect(asBuiltPath(final, model.project.links, 7 * 8)).toEqual(['A', 'C', 'F', 'H']); // gap of exactly 7 days is kept
    expect(asBuiltPath(final, model.project.links, 5 * 8)).toEqual(['F', 'H']);
    // A and C were finished at every scored status date, so the scores do not change
    expect(studyProject(model, states, 5, 5).totals).toEqual(st.totals);
  });

  it('refuses a project whose last period is not complete', () => {
    expect(() => studyProject(model, states.slice(0, 3), 5)).toThrow(/unfinished/);
  });
});
