import { beforeAll, describe, expect, it } from 'vitest';
import type { Database } from 'sql.js';
import { insertProject, query } from '../src/db.js';
import { buildModel, replayAll } from '../src/replay.js';
import { slippageReport } from '../src/slippage.js';
import { openDatabase, readSql } from '../src/sqlfiles.js';
import { furthestBehind, headline, reportHtml, type ReportInput } from '../web/report.js';
import { handProject } from './helpers/handproject.js';

// The SYNTHETIC hand project at period 3 (end of day 12): finish day 19 against 17.
let db: Database;
beforeAll(async () => {
  db = await openDatabase();
  const model = buildModel(handProject());
  const states = replayAll(model);
  insertProject(db, model, states, slippageReport(model, states));
});
const input = (period: number, previousSlipDays: number, slipDays: number, forecastFinish: string): ReportInput => ({
  code: 'HAND-01',
  name: 'Hand-checked example (synthetic)',
  periodNo: period,
  periodCount: 4,
  statusDate: '2011-08-23',
  baselineFinish: '2011-08-30',
  forecastFinish,
  slipDays,
  previousSlipDays,
  tiles: [{ title: 'Finish slip', value: `${slipDays.toFixed(1)} d` }],
  driving: query(db, readSql('driving_path.sql'), { code: 'HAND-01', period }),
  slip: query(db, readSql('slippage_table.sql'), { code: 'HAND-01', period }),
});

describe('status report', () => {
  it('period 3: 2 days late, all of it new, F took over the path because it had not started', () => {
    expect(headline(input(3, 0, 2, '2011-09-01'))).toBe(
      'Forecast finish 2011-09-01, 2 working days later than the baseline finish 2011-08-30; +2 working days since the last status date. ' +
        'Critical path: F joined; G left. ' +
        'The driving path now starts at F (Activity F): Not started by the status date 2011-08-23, so it can start no earlier than 2011-08-24.',
    );
  });

  it('period 1: on the baseline finish, nothing changed', () => {
    expect(headline(input(1, 0, 0, '2011-08-30'))).toBe(
      'Forecast finish 2011-08-30, on the baseline finish; unchanged since the last status date. ' +
        'The driving path now starts at A (Activity A): Finished: actual dates (started 2011-08-08).',
    );
  });

  it('lists the unfinished work furthest behind its baseline finish: F 7 days, H 2 days (G is on time)', () => {
    expect(furthestBehind(input(3, 0, 2, '').slip).map((r) => [r.id, r.finish_var])).toEqual([
      ['F', 7],
      ['H', 2],
    ]);
  });

  it('keeps only the top n, largest first, ties by ID in numeric order', () => {
    const rows = [5, 9, 9, 1, 3, 7].map((v, i) => ({ id: String(10 - i), status: 'Started', finish_var: v }));
    expect(furthestBehind(rows, 3).map((r) => r.id)).toEqual(['8', '9', '5']);
  });

  it('escapes activity names in the printed page', () => {
    const r = input(3, 0, 2, '2011-09-01');
    r.driving = [{ ...r.driving[0], name: '<b>Roof</b> & walls' }];
    expect(reportHtml(r)).toContain('&lt;b&gt;Roof&lt;/b&gt; &amp; walls');
  });
});
