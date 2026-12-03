// Loads replayed projects into a SQLite database (sql.js, the same engine the
// browser uses), so every KPI is a plain SQL query over these tables.
import type { Database } from 'sql.js';
import { explainFinish } from './explain.js';
import type { PeriodState, ProjectModel } from './replay.js';
import type { PeriodReport } from './slippage.js';

export function insertProject(db: Database, model: ProjectModel, states: PeriodState[], reports: PeriodReport[]): void {
  const { project: p, cal, baseline } = model;
  const run = (sql: string, rows: unknown[][]) => {
    const st = db.prepare(sql);
    for (const r of rows) st.run(r as (string | number | null)[]);
    st.free();
  };
  db.run('BEGIN');
  run('INSERT INTO project VALUES (?,?,?,?,?,?,?,?)', [
    [p.code, p.name, model.mode, model.hoursPerDay, p.start, model.startH, p.baselineFinish, baseline.finish],
  ]);
  run(
    'INSERT INTO activity VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
    p.activities.map((a) => {
      const b = baseline.byId.get(a.id)!;
      return [p.code, a.id, a.name, a.wbs, a.durationH, a.cost, a.baselineStart, a.baselineFinish, cal.toOffset(a.baselineStart), cal.toOffset(a.baselineFinish), b.es, b.ef, b.totalFloat, b.critical ? 1 : 0];
    }),
  );
  run('INSERT INTO link VALUES (?,?,?,?,?)', p.links.map((l) => [p.code, l.pred, l.succ, l.type, l.lagH]));
  states.forEach((st, i) => {
    const rep = reports[i];
    run('INSERT INTO period VALUES (?,?,?,?,?,?,?,?,?)', [
      [p.code, st.period.index, st.period.name, st.period.statusDate, st.statusH, st.schedule.finish, rep.finishDate, rep.slipDays, rep.criticalChanged ? 1 : 0],
    ]);
    run('INSERT INTO period_change VALUES (?,?,?,?)', [
      ...rep.entered.map((id) => [p.code, st.period.index, id, 'entered']),
      ...rep.left.map((id) => [p.code, st.period.index, id, 'left']),
      ...rep.drivers.map((id) => [p.code, st.period.index, id, 'driver']),
    ]);
    run(
      'INSERT INTO driving_step VALUES (?,?,?,?,?,?,?)',
      explainFinish(model, st).map((d, k) => [p.code, st.period.index, k + 1, d.id, d.driver.kind, d.driver.kind === 'link' ? d.driver.link.pred : null, d.reason]),
    );
    run(
      'INSERT INTO activity_period VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
      p.activities.map((a) => {
        const s = st.status.get(a.id);
        const x = st.schedule.byId.get(a.id)!;
        const unfinished = st.unfinished.has(a.id);
        const started = s && s.status !== 'Not Started';
        return [
          p.code,
          st.period.index,
          a.id,
          s?.status ?? 'Not Started',
          started ? x.es : null,
          s?.status === 'Finished' ? x.ef : null,
          s ? s.remainingH : a.durationH,
          s?.pctComplete ?? 0,
          s?.pv ?? 0,
          s?.ev ?? 0,
          s?.ac ?? 0,
          x.es,
          x.ef,
          cal.toSerial(x.es, 'start'),
          cal.toSerial(x.ef, x.ef > x.es ? 'finish' : 'start'),
          unfinished ? x.totalFloat : 0,
          st.critical.has(a.id) ? 1 : 0,
        ];
      }),
    );
  });
  db.run('COMMIT');
}

export type Row = Record<string, string | number | null>;

/** Run one query with named parameters and return plain row objects. */
export function query(db: Database, sql: string, params: Record<string, string | number> = {}): Row[] {
  const st = db.prepare(sql);
  const bound: Record<string, string | number> = {};
  for (const [k, v] of Object.entries(params)) if (sql.includes(`:${k}`)) bound[`:${k}`] = v;
  st.bind(bound);
  const out: Row[] = [];
  while (st.step()) out.push(st.getAsObject() as Row);
  st.free();
  return out;
}

export type QueryResult = { ok: true; rows: Row[] } | { ok: false; message: string };

/**
 * Run SQL typed by a person. Empty input and SQLite errors come back as a
 * message, and the query runs inside a savepoint that is always rolled back,
 * so an UPDATE or DROP cannot change the data the page shows.
 */
export function runUserQuery(db: Database, sql: string, params: Record<string, string | number>): QueryResult {
  const body = sql.replace(/--[^\n]*/g, '').replace(/\/\*[\s\S]*?\*\//g, '').trim();
  if (!body.replace(/;/g, '').trim()) return { ok: false, message: 'Write a query first, for example SELECT * FROM period WHERE code = :code.' };
  if (/;\s*\S/.test(body.replace(/'(?:[^']|'')*'/g, "''"))) return { ok: false, message: 'One statement at a time: remove everything after the first semicolon.' };
  db.run('SAVEPOINT user_query');
  try {
    return { ok: true, rows: query(db, sql, params) };
  } catch (e) {
    return { ok: false, message: `SQLite: ${(e as Error).message}` };
  } finally {
    db.run('ROLLBACK TO user_query');
    db.run('RELEASE user_query');
  }
}
