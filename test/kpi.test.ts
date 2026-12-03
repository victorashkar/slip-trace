import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import type { Database } from 'sql.js';
import { insertProject, query } from '../src/db.js';
import type { ExtractFile } from '../src/extract.js';
import { KPIS } from '../src/kpi.js';
import { warningList } from '../src/leadindicator.js';
import { buildModel, replayAll } from '../src/replay.js';
import { slippageReport } from '../src/slippage.js';
import { openDatabase, readSql } from '../src/sqlfiles.js';
import { handProject } from './helpers/handproject.js';

// Tiny fixture database: the SYNTHETIC hand project. Expected values counted by hand.
let db: Database;
const code = 'HAND-01';
beforeAll(async () => {
  db = await openDatabase();
  const model = buildModel(handProject());
  const states = replayAll(model);
  insertProject(db, model, states, slippageReport(model, states));
});
const kpi = (file: string, period: number) => query(db, readSql(file), { code, period });

describe('earned-value KPIs at period 2 (end of day 9)', () => {
  // PV: A 300 + B 400 + C 200 + D 2/5 of 500 + E 300 + F 400 = 1800
  // EV: A 300 + B 400 + C 200 + D 40% of 500 + E 80% of 300 = 1340
  it('schedule variance = 1340 - 1800 = -460', () => {
    expect(kpi('schedule_variance.sql', 2)).toEqual([{ planned_value: 1800, earned_value: 1340, schedule_variance: -460 }]);
  });
  it('SPI = 1340 / 1800 = 0.744, CPI = 1 (actual cost equals earned value in the fixture)', () => {
    expect(kpi('spi.sql', 2)).toEqual([{ spi: 0.744, cpi: 1 }]);
  });
});

describe('overdue activities', () => {
  it('period 2: E is 1 day past its baseline finish, F started 4 days late (not yet)', () => {
    expect(kpi('overdue_activities.sql', 2).map((r) => [r.id, r.issue, r.days_late])).toEqual([
      ['F', 'late start', 4],
      ['E', 'past baseline finish', 1],
    ]);
  });
  it('period 3: F is 3 days past its baseline finish', () => {
    expect(kpi('overdue_activities.sql', 3).map((r) => [r.id, r.issue, r.days_late])).toEqual([['F', 'past baseline finish', 3]]);
  });
});

describe('float erosion', () => {
  it('period 2: F used 4 of its 5 days, E 2 of 4', () => {
    expect(kpi('float_erosion.sql', 2).map((r) => [r.id, r.baseline_float_days, r.float_days, r.float_used_days])).toEqual([
      ['F', 5, 1, 4],
      ['E', 4, 2, 2],
    ]);
  });
  it('period 3: only F, now critical; G gained float so it is not listed', () => {
    expect(kpi('float_erosion.sql', 3).map((r) => [r.id, r.float_used_days, r.critical])).toEqual([['F', 5, 1]]);
  });
});

describe('early warning (shrinking float, k = 5)', () => {
  it('period 1: nothing, every float equals its baseline float', () => {
    expect(kpi('early_warning.sql', 1)).toEqual([]);
  });
  it('period 2: F 5 to 1 and E 4 to 2, lowest float first', () => {
    expect(kpi('early_warning.sql', 2).map((r) => [r.id, r.float_before_days, r.float_days, r.float_lost_days])).toEqual([
      ['F', 5, 1, 4],
      ['E', 4, 2, 2],
    ]);
  });
  it('period 3: G has 2 days but gained them (it had 0), so nothing is listed', () => {
    expect(kpi('early_warning.sql', 3)).toEqual([]);
  });
  it('lists exactly what the study scores (src/leadindicator.ts) on every period of the real extract', async () => {
    const ex = JSON.parse(readFileSync('data/extract/projects.json', 'utf8')) as ExtractFile;
    const real = await openDatabase();
    for (const p of ex.projects) {
      const m = buildModel(p);
      const st = replayAll(m);
      const reports = slippageReport(m, st);
      insertProject(real, m, st, reports);
      reports.forEach((r, i) =>
        expect(query(real, readSql('early_warning.sql'), { code: p.code, period: r.index }).map((x) => x.id), `${p.code} ${r.index}`).toEqual(
          warningList(reports, i, 'eroding', 5).sort((a, b) => reports[i].activities.find((x) => x.id === a)!.floatDays - reports[i].activities.find((x) => x.id === b)!.floatDays || a.localeCompare(b)),
        ),
      );
    }
  });
});

describe('slip trend', () => {
  it('shows 0, 0, 2, 2 working days and the path change in period 3', () => {
    const r = kpi('slip_trend.sql', 4);
    expect(r.map((x) => [x.period_no, x.slip_days, x.critical_changed])).toEqual([
      [1, 0, 0],
      [2, 0, 0],
      [3, 2, 1],
      [4, 2, 0],
    ]);
    expect(r[0].status_date).toBe('2011-08-12');
    expect(r[3].forecast_finish).toBe('2011-09-01');
  });
});

describe('milestone hit rate', () => {
  it('counts due milestones and those met on time (two milestones added to the fixture)', async () => {
    const m = await openDatabase(db.export());
    // M due at start+40h, finished 8h late; N due at start+56h, finished on time; Q due after the status date.
    const start = (query(m, 'SELECT start_h FROM project')[0].start_h as number) ?? 0;
    m.run(`INSERT INTO activity VALUES ('${code}','M','M','1.M',0,0,0,0,${start + 40},${start + 40},0,0,0,0),
      ('${code}','N','N','1.N',0,0,0,0,${start + 56},${start + 56},0,0,0,0),
      ('${code}','Q','Q','1.Q',0,0,0,0,${start + 200},${start + 200},0,0,0,0)`);
    m.run(`INSERT INTO activity_period VALUES ('${code}',2,'M','Finished',${start + 48},${start + 48},0,1,0,0,0,0,0,0,0,0,0),
      ('${code}',2,'N','Finished',${start + 56},${start + 56},0,1,0,0,0,0,0,0,0,0,0),
      ('${code}',2,'Q','Not Started',NULL,NULL,0,0,0,0,0,0,0,0,0,0,0)`);
    expect(query(m, readSql('milestone_hit_rate.sql'), { code, period: 2 })).toEqual([{ milestones_due: 2, hit: 1, hit_rate: 0.5 }]);
    expect(query(m, readSql('milestone_hit_rate.sql'), { code, period: 1 })).toEqual([{ milestones_due: 0, hit: 0, hit_rate: null }]);
  });
});

describe('build step and browser give the same answers', () => {
  it('every KPI returns identical rows after the database is exported to bytes and reopened (as the web page does)', async () => {
    const reopened = await openDatabase(db.export());
    for (const k of KPIS)
      for (const period of [1, 2, 3, 4]) expect(query(reopened, readSql(k.file), { code, period })).toEqual(kpi(k.file, period));
  });

  it('every KPI has a tile summary (period 3: PV 2100, EV 1700)', () => {
    const tiles = KPIS.map((k) => k.tile(kpi(k.file, 3)));
    expect(tiles).toEqual(['2.0 d', '0.810', '-400', 'none due', '1', '1', '0']);
  });
});
