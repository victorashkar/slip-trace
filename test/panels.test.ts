// The page's what-if and slippage panels without a browser, on the SYNTHETIC
// hand project at status period 2 (end of day 9; see test/whatif.test.ts).
import { describe, expect, it } from 'vitest';
import { buildModel, replayAll } from '../src/replay.js';
import { pathFlags, slippageTableHtml } from '../web/slippage.js';
import { describeEdits, recalculate } from '../web/whatif.js';
import { handProject } from './helpers/handproject.js';

const models = { levelled: buildModel(handProject(), 'levelled'), logic: buildModel(handProject(), 'logic') };

describe('what-if panel', () => {
  it('F at 6 days: both modes 1 day later, F joins, D and G leave; the why rows start at F', () => {
    const r = recalculate(models, 2, [{ id: 'F', remaining: '6' }]);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.message).toBe('Recalculated with F remaining 6 days.');
    expect(r.comparison).toEqual([
      { mode: 'levelled (plan dates kept)', finish_before: '2011-08-30', finish_after: '2011-08-31', change_days: 1, slip_after_days: 1, joined_path: 'F', left_path: 'D, G' },
      { mode: 'logic only', finish_before: '2011-08-30', finish_after: '2011-08-31', change_days: 1, slip_after_days: 1, joined_path: 'F', left_path: 'D, G' },
    ]);
    // F: Fri 19 Aug to Fri 26 Aug (6 working days), baseline finish Thu 18 Aug: 6 days late
    expect(r.why.map((w) => [w.id, w.start, w.finish, w.finish_var])).toEqual([
      ['F', '2011-08-19', '2011-08-26', 6],
      ['H', '2011-08-29', '2011-08-31', 1],
    ]);
  });

  it('D at 1 day: the modes disagree (0 against -1 day) and the table shows both', () => {
    const r = recalculate(models, 2, [{ id: 'D', remaining: '1' }]);
    expect(r.ok && r.comparison.map((c) => c.change_days)).toEqual([0, -1]);
  });

  it('answers no edits and bad edits with a message and no tables', () => {
    expect(recalculate(models, 2, [])).toEqual({ ok: false, message: 'Nothing to recalculate: change a remaining duration or enter a start date first.' });
    const r = recalculate(models, 2, [{ id: 'A', remaining: '2' }, { id: 'F', remaining: 'x' }]);
    expect(r.ok).toBe(false);
    expect(r.message).toBe(
      'Activity A is already finished at this status date; its dates are actual and cannot be changed here. Remaining duration of activity F is "x": enter a number of working days, 0 or more.',
    );
  });

  it('describes both kinds of edit', () => {
    expect(describeEdits([{ id: 'F', remaining: ' 6 ', startNotBefore: '2011-08-23' }, { id: 'H', startNotBefore: '' }])).toBe('F remaining 6 days, F not before 2011-08-23');
  });
});

describe('slippage table', () => {
  it('flags new critical work and path changes in words', () => {
    const flags = pathFlags({ critical: 1, bl_critical: 0, path_change: 'entered driver' }).replace(/<[^>]+>/g, '|');
    expect(flags.split('|').filter(Boolean)).toEqual(['critical', 'new critical', 'joined path', 'moved the finish']);
    expect(pathFlags({ critical: 0, bl_critical: 1, path_change: 'left' })).toBe('<span class="flag">left path</span>');
  });

  it('says so when there is nothing to show, and escapes names', () => {
    expect(slippageTableHtml([])).toContain('Nothing moved');
    expect(slippageTableHtml([{ id: '1', name: 'A <b>', status: 'Started', start_var: 0, finish_var: 1, moved: 1, float_now: 0, float_used: 2, critical: 1, bl_critical: 1, path_change: null }])).toContain('A &lt;b&gt;');
  });
});

describe('forecast panel', () => {
  // status 3, end of day 12; the numbers are worked in test/durationforecast.test.ts.
  // Day 0 is Mon 8 Aug 2011: day 16 (baseline finish) is Tue 30 Aug, day 18 Thu 1 Sep,
  // day 20 Mon 5 Sep, day 23 Thu 8 Sep.
  it('gives the four forecasts in working days with their arithmetic, then the as-built finish', async () => {
    const { forecastPanel } = await import('../web/forecast.js');
    const m = models.levelled;
    const [, , third, last] = replayAll(m);
    const panel = forecastPanel(m, third, last);
    expect(panel.rows.map((r) => [r.finish, r.duration_days, r.vs_baseline_days])).toEqual([
      ['2011-09-01', 19, 2],
      ['2011-09-05', 21, 4],
      ['2011-09-05', 20.5, 3.5],
      ['2011-09-08', 24, 7],
      ['2011-09-01', 19, 2],
    ]);
    expect(panel.rows.slice(1, 4).map((r) => r.how)).toEqual(['PD 17 / SPI 0.81', 'AT 12 + (PD 17 - ES 8.5)', 'PD 17 / SPI(t) 0.71']);
    expect(panel.inputs).toContain('planned value 2,100, earned value 1,700, earned schedule ES 8.5 working days');
  });

  it('leaves out the as-built row while the project is still running', async () => {
    const { forecastPanel } = await import('../web/forecast.js');
    const m = models.levelled;
    const [, , third] = replayAll(m);
    expect(forecastPanel(m, third, third).rows).toHaveLength(4);
  });
});
