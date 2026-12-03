// What a person can type or paste into the page: the URL, the SQL panel, and
// what comes out of the export buttons.
import { beforeAll, describe, expect, it } from 'vitest';
import type { Database } from 'sql.js';
import { toCsv } from '../src/csv.js';
import { insertProject, query, runUserQuery } from '../src/db.js';
import { buildModel, replayAll } from '../src/replay.js';
import { slippageReport } from '../src/slippage.js';
import { openDatabase } from '../src/sqlfiles.js';
import { resolveSelection } from '../web/selection.js';
import { handProject } from './helpers/handproject.js';

describe('URL selection', () => {
  const projects = [
    { code: 'P1', periods: [{ no: 1 }, { no: 2 }, { no: 3 }], firstChange: 2 },
    { code: 'P2', periods: [{ no: 1 }, { no: 2 }], firstChange: null },
  ];
  const pick = (q: string) => resolveSelection(projects, new URLSearchParams(q));

  it('opens the first project at its first path change when nothing is asked', () => {
    expect(pick('')).toEqual({ code: 'P1', periodNo: 2, notice: undefined });
    expect(pick('project=P2')).toEqual({ code: 'P2', periodNo: 1, notice: undefined });
  });
  it('takes a valid project and period as given', () => {
    expect(pick('project=P1&period=3')).toEqual({ code: 'P1', periodNo: 3, notice: undefined });
  });
  it('names an unknown project and lists the ones there are', () => {
    expect(pick('project=X9&period=1')).toEqual({
      code: 'P1',
      periodNo: 1,
      notice: 'There is no project "X9" on this page (choose one of P1, P2); showing P1.',
    });
  });
  it('rejects a period that is out of range, not a number or not whole, with the valid range', () => {
    for (const bad of ['7', 'abc', '1.5', '-1'])
      expect(pick(`project=P2&period=${bad}`)).toEqual({
        code: 'P2',
        periodNo: 1,
        notice: `Project P2 has status periods 1 to 2; "${bad}" is not one of them, so period 1 is shown.`,
      });
  });
});

describe('SQL typed into the page', () => {
  let db: Database;
  beforeAll(async () => {
    db = await openDatabase();
    const model = buildModel(handProject());
    const states = replayAll(model);
    insertProject(db, model, states, slippageReport(model, states));
  });
  const run = (sql: string) => runUserQuery(db, sql, { code: 'HAND-01', period: 3 });

  it('runs a query with the page parameters', () => {
    expect(run('SELECT slip_days FROM period WHERE code = :code AND period_no = :period;')).toEqual({ ok: true, rows: [{ slip_days: 2 }] });
  });
  it('asks for a query when the box is empty or holds only comments', () => {
    for (const sql of ['', '   ', '-- nothing\n', '/* x */ ;'])
      expect(run(sql)).toEqual({ ok: false, message: 'Write a query first, for example SELECT * FROM period WHERE code = :code.' });
  });
  it('passes on the SQLite error for a wrong table or column', () => {
    expect(run('SELECT * FROM nosuch')).toEqual({ ok: false, message: 'SQLite: no such table: nosuch' });
    expect(run('SELECT nosuch FROM period')).toEqual({ ok: false, message: 'SQLite: no such column: nosuch' });
  });
  it('refuses a second statement, but not a semicolon inside a string', () => {
    expect(run('SELECT 1; DROP TABLE period')).toMatchObject({ ok: false, message: expect.stringMatching(/^One statement at a time/) });
    expect(run("SELECT 'a;b' AS x")).toEqual({ ok: true, rows: [{ x: 'a;b' }] });
  });
  it('rolls back anything that writes, so the page data cannot be changed', () => {
    expect(run('DELETE FROM period')).toEqual({ ok: true, rows: [] });
    expect(run("UPDATE period SET slip_days = 99 WHERE code = 'HAND-01'")).toEqual({ ok: true, rows: [] });
    expect(query(db, 'SELECT COUNT(*) AS n, MAX(slip_days) AS worst FROM period')).toEqual([{ n: 4, worst: 2 }]);
  });
});

describe('CSV export', () => {
  it('writes a header and one CRLF line per row, quoting commas, quotes and line breaks', () => {
    const csv = toCsv([
      { id: 'F', name: 'Floor 4, east', finish_var: 7, reason: 'Starts when "C" finishes' },
      { id: 'H', name: 'two\nlines', finish_var: -0.5, reason: null },
    ]);
    expect(csv).toBe('id,name,finish_var,reason\r\nF,"Floor 4, east",7,"Starts when ""C"" finishes"\r\nH,"two\nlines",-0.5,\r\n');
  });
  it('gives an empty file for no rows', () => {
    expect(toCsv([])).toBe('');
  });
});
