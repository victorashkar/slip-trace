// The duration forecast panel: four forecasts of the finish at the selected
// status date (src/durationforecast.ts), each with its arithmetic, and the
// as-built finish of the project for comparison.
import { isoDate } from '../src/calendar.js';
import type { Row } from '../src/db.js';
import { METHODS, METHOD_LABELS, forecastAt, plannedSpans, type Method } from '../src/durationforecast.js';
import type { PeriodState, ProjectModel } from '../src/replay.js';
import { esc, table } from './html.js';

const d1 = (x: number) => Math.round(x * 10) / 10;

export interface ForecastPanel {
  rows: Row[];
  /** One line with the earned-value inputs, in working days and money. */
  inputs: string;
}

export function forecastPanel(model: ProjectModel, state: PeriodState, finalState: PeriodState): ForecastPanel {
  const hpd = model.hoursPerDay;
  const f = forecastAt(model, plannedSpans(model), state);
  const pd = model.cal.toOffset(model.project.baselineFinish) - model.startH;
  const days = (h: number) => d1(h / hpd);
  const [AT, PD, ES] = [days(f.at), days(pd), days(f.es)];
  const spi = f.spi === null ? null : f.spi.toFixed(2);
  const spiT = f.spiT === null ? null : f.spiT.toFixed(2);
  const how: Record<Method, string> = {
    cpm: 'forecast finish of the schedule recalculated from actual dates and reported remaining durations',
    spi: spi ? `PD ${PD} / SPI ${spi}` : 'no planned value yet: no SPI',
    esPlanPace: `AT ${AT} + (PD ${PD} - ES ${ES})`,
    esCurrentPace: spiT && f.spiT ? `PD ${PD} / SPI(t) ${spiT}` : 'nothing earned beyond the start: no SPI(t)',
  };
  const row = (method: string, h: number | null, text: string): Row => ({
    method,
    finish: h === null ? 'n/a' : isoDate(model.cal.toSerial(model.startH + h, 'finish')),
    duration_days: h === null ? null : days(h),
    vs_baseline_days: h === null ? null : days(h - pd),
    how: text,
  });
  const rows = METHODS.map((m) => row(METHOD_LABELS[m], f.forecast[m], how[m]));
  if (finalState.unfinished.size === 0) rows.push(row('As built (known once the project finished)', finalState.schedule.finish - model.startH, 'actual finish of the last activity'));
  const money = (x: number) => Math.round(x).toLocaleString('en-US');
  return {
    rows,
    inputs: `At this status date: actual time AT ${AT} working days, planned duration PD ${PD}, planned value ${money(f.pv)}, earned value ${money(f.ev)}, earned schedule ES ${ES} working days (the day the plan expected to have earned ${money(f.ev)}), SPI ${spi ?? 'n/a'}, SPI(t) ${spiT ?? 'n/a'}.`,
  };
}

export function forecastHtml(panel: ForecastPanel): string {
  return `<p class="hint">${esc(panel.inputs)}</p>${table(panel.rows, {
    cols: [
      ['method', 'Method'],
      ['finish', 'Forecast finish'],
      ['duration_days', 'Duration (working days)'],
      ['vs_baseline_days', 'Against the baseline (days)'],
      ['how', 'How it is computed'],
    ],
  })}`;
}
