// Duration forecasts on the SYNTHETIC hand project (test/helpers/handproject.ts),
// 8-hour days, all costs 100 per day of duration (budget 2,600), no fixed costs.
// Planned duration PD = 17 days = 136 h. The project finishes on day 19 (152 h).
//
// Status 3, end of day 12 (AT = 96 h), earned value 1,700, planned value 2,100.
// Planned value at hour 64: A 300 + B 400 + C 200 + D 100 + E 300 + F 300 = 1,600;
// after hour 64 only D and F accrue, 12.5 per hour each, so 100 more takes 4 h:
// ES = 68 h and SPI(t) = 68 / 96.
//   CPM replay              152 h (day 19)
//   PD / SPI                136 x 2,100 / 1,700 = 168 h
//   ES, rest at plan pace   96 + (136 - 68)     = 164 h
//   ES, rest at current pace 136 / (68 / 96)    = 192 h
import { describe, expect, it } from 'vitest';
import { METHODS, accuracyByStage, earnedSchedule, forecastAt, plannedSpans, plannedValue, scoreProject, stageOf, type PlannedSpan, type ScoredForecast } from '../src/durationforecast.js';
import { buildModel, replayAll } from '../src/replay.js';
import { handProject } from './helpers/handproject.js';

const model = buildModel(handProject());
const states = replayAll(model);
const spans = plannedSpans(model);

describe('planned value curve', () => {
  it('matches the planned value stored in every status period of the hand project', () => {
    for (const st of states) {
      let stored = 0;
      for (const r of st.status.values()) stored += r.pv;
      expect(plannedValue(spans, st.statusH - model.startH)).toBeCloseTo(stored, 9);
    }
  });

  it('charges the fixed cost at the start and spreads the rest: 3,832 + 10,912 x 40 / 176 = 6,312', () => {
    // DSLIB C2011-10, activity 2 at its first status date
    const s: PlannedSpan[] = [{ es: 0, ef: 176, cost: 14744, fixedCost: 3832 }];
    expect(plannedValue(s, 40)).toBeCloseTo(6312, 9);
    expect([plannedValue(s, -1), plannedValue(s, 0), plannedValue(s, 176)]).toEqual([0, 3832, 14744]);
  });
});

describe('earned schedule', () => {
  it('finds the hour at which the plan had earned 1,700: 68 h', () => {
    expect(earnedSchedule(spans, 1700, 136)).toBeCloseTo(68, 9);
  });

  it('is 0 when the plan had earned that much at the start, and PD once the budget is earned', () => {
    const s: PlannedSpan[] = [{ es: 0, ef: 10, cost: 100, fixedCost: 40 }];
    expect([earnedSchedule(s, 40, 10), earnedSchedule(s, 100, 10), earnedSchedule(s, 0, 10)]).toEqual([0, 10, 0]);
    // 40 fixed at hour 0, then 6 per hour: 70 is reached at hour 5
    expect(earnedSchedule(s, 70, 10)).toBeCloseTo(5, 9);
  });
});

describe('four forecasts at status 3 (end of day 12)', () => {
  const f = forecastAt(model, spans, states[2]);

  it('AT 96 h, PV 2,100, EV 1,700, ES 68 h', () => {
    expect([f.at, f.pv, f.ev]).toEqual([96, 2100, 1700]);
    expect(f.es).toBeCloseTo(68, 9);
    expect(f.spi).toBeCloseTo(1700 / 2100, 12);
    expect(f.spiT).toBeCloseTo(68 / 96, 9);
  });

  it('CPM 152 h, SPI 168 h, ES plan pace 164 h, ES current pace 192 h', () => {
    expect(f.forecast.cpm).toBe(152);
    expect(f.forecast.spi).toBeCloseTo(168, 9);
    expect(f.forecast.esPlanPace).toBeCloseTo(164, 9);
    expect(f.forecast.esCurrentPace).toBeCloseTo(192, 6);
  });

  it('SPI is back to 1 once everything is earned, so PD / SPI says 136 h for a project that took 152 h', () => {
    const last = forecastAt(model, spans, states[3]);
    expect([last.spi, last.forecast.spi, last.forecast.esPlanPace]).toEqual([1, 136, 160]);
  });
});

describe('accuracy', () => {
  it('stages cut at a third and two thirds of the budget earned', () => {
    expect([0, 0.333, 1 / 3, 0.66, 2 / 3, 1].map(stageOf)).toEqual([0, 0, 1, 1, 2, 2]);
  });

  it('scores the three status dates with unfinished work against the as-built 152 h', () => {
    // earned share: 700 / 2,600 early; 1,340 and 1,700 / 2,600 middle
    const pts = scoreProject(model, states);
    expect(pts.map((p) => [p.stage, p.actual])).toEqual([
      [0, 152],
      [1, 152],
      [1, 152],
    ]);
    const [early, middle, , all] = accuracyByStage(pts);
    // status 1: every method says 136 h, 16 / 152 off
    for (const m of METHODS) expect(early.meanError[m]).toBeCloseTo(16 / 152, 12);
    expect(middle.dates).toBe(2);
    // status 3 alone: CPM exact; status 2 CPM 136 h
    expect(middle.meanError.cpm).toBeCloseTo(16 / 152 / 2, 12);
    expect(middle.meanError.esPlanPace).toBeCloseTo((Math.abs(150 + 14 / 15 - 152) + 12) / 152 / 2, 9);
    expect(all.dates).toBe(3);
  });

  it('leaves out dates where a method has no forecast, for every method', () => {
    const pts: ScoredForecast[] = [
      { stage: 2, actual: 100, forecast: { cpm: 110, spi: 90, esPlanPace: 100, esCurrentPace: 120 } },
      { stage: 2, actual: 100, forecast: { cpm: 150, spi: null, esPlanPace: 100, esCurrentPace: 100 } },
    ];
    const late = accuracyByStage(pts)[2];
    expect([late.dates, late.meanError.cpm, late.medianError.esCurrentPace]).toEqual([1, 0.1, 0.2]);
    expect(accuracyByStage(pts)[0]).toMatchObject({ dates: 0, meanError: { cpm: null }, medianError: { cpm: null } });
  });
});
