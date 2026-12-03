// One-page status report for a status date, laid out for printing on A4:
// headline, KPI tiles, why the finish is where it is, the five activities
// furthest behind their baseline finish, and the critical-path changes.
import type { Row } from '../src/db.js';
import { esc, table } from './html.js';

export interface ReportInput {
  code: string;
  name: string;
  periodNo: number;
  periodCount: number;
  statusDate: string;
  baselineFinish: string;
  forecastFinish: string;
  slipDays: number;
  /** Slip at the previous status date (0 before the first). */
  previousSlipDays: number;
  tiles: { title: string; value: string }[];
  /** Rows of sql/driving_path.sql. */
  driving: Row[];
  /** Rows of sql/slippage_table.sql. */
  slip: Row[];
}

const signed = (d: number) => `${d > 0 ? '+' : ''}${Math.round(d * 10) / 10}`;
const ids = (rows: Row[], change: string) => rows.filter((r) => String(r.path_change ?? '').split(' ').includes(change)).map((r) => String(r.id));

/** The plain-words summary at the top of the report. */
export function headline(r: ReportInput): string {
  const change = r.slipDays - r.previousSlipDays;
  const vs =
    Math.abs(r.slipDays) < 0.05
      ? 'on the baseline finish'
      : `${Math.abs(r.slipDays)} working days ${r.slipDays > 0 ? 'later' : 'earlier'} than the baseline finish ${r.baselineFinish}`;
  const since = Math.abs(change) < 0.05 ? 'unchanged since the last status date' : `${signed(change)} working days since the last status date`;
  const joined = ids(r.slip, 'entered');
  const left = ids(r.slip, 'left');
  const path = joined.length || left.length ? ` Critical path: ${[joined.length ? `${joined.join(', ')} joined` : '', left.length ? `${left.join(', ')} left` : ''].filter(Boolean).join('; ')}.` : '';
  const first = r.driving[0];
  const driver = first ? ` The driving path now starts at ${first.id} (${first.name}): ${first.reason}` : '';
  return `Forecast finish ${r.forecastFinish}, ${vs}; ${since}.${path}${driver}`;
}

/** The five unfinished activities furthest behind their baseline finish. */
export function furthestBehind(slip: Row[], n = 5): Row[] {
  return slip
    .filter((r) => r.status !== 'Finished' && (r.finish_var as number) > 0)
    .sort((a, b) => (b.finish_var as number) - (a.finish_var as number) || String(a.id).localeCompare(String(b.id), 'en', { numeric: true }))
    .slice(0, n);
}

export function reportHtml(r: ReportInput): string {
  return `<h1>Status report: ${esc(r.code)} ${esc(r.name)}</h1>
<p class="meta">Status date ${r.statusDate} (period ${r.periodNo} of ${r.periodCount}). Replayed from the DSLIB tracking data; dates are working-calendar dates, variances in working days.</p>
<p class="headline">${esc(headline(r))}</p>
<div class="report-tiles">${r.tiles.map((t) => `<div><div class="t">${esc(t.title)}</div><div class="v">${esc(t.value)}</div></div>`).join('')}</div>
<h2>Why the finish is where it is</h2>
${table(r.driving, { cols: [['id', 'ID'], ['name', 'Activity'], ['start', 'Start'], ['finish', 'Finish'], ['finish_var', 'Finish var.'], ['reason', 'Reason']], empty: 'No driving path: everything is finished.' })}
<h2>Furthest behind the baseline finish</h2>
${table(furthestBehind(r.slip), { cols: [['id', 'ID'], ['name', 'Activity'], ['status', 'Status'], ['finish_var', 'Finish var.'], ['moved', 'Moved since last'], ['float_now', 'Float now']], empty: 'No unfinished activity is behind its baseline finish.' })}
<p class="meta">Data: DSLIB empirical project database, Operations Research &amp; Scheduling group, Ghent University (Batselier &amp; Vanhoucke 2015). Produced by slip-trace.</p>`;
}
