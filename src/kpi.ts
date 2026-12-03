// The named KPI queries. The SQL lives in sql/*.sql so it can be read, copied
// and edited on its own; this file only says how to summarise each result in a
// tile. Works in Node and in the browser (no file system access here).
import type { Row } from './db.js';

export interface KpiDef {
  file: string;
  title: string;
  /** One-line plain-English meaning shown under the tile. */
  help: string;
  tile: (rows: Row[]) => string;
}

const n = (v: unknown, digits = 2) => (typeof v === 'number' ? v.toFixed(digits) : 'n/a');

export const KPIS: KpiDef[] = [
  {
    file: 'slip_trend.sql',
    title: 'Finish slip',
    help: 'Forecast finish minus baseline finish, working days',
    tile: (r) => (r.length ? `${n(r[r.length - 1].slip_days, 1)} d` : 'n/a'),
  },
  {
    file: 'spi.sql',
    title: 'SPI',
    help: 'Earned value / planned value (below 1 = behind)',
    tile: (r) => n(r[0]?.spi, 3),
  },
  {
    file: 'schedule_variance.sql',
    title: 'Schedule variance',
    help: 'Earned value minus planned value, budget units',
    tile: (r) => (typeof r[0]?.schedule_variance === 'number' ? Math.round(r[0].schedule_variance as number).toLocaleString('en-US') : 'n/a'),
  },
  {
    file: 'milestone_hit_rate.sql',
    title: 'Milestone hit rate',
    help: 'Milestones due by now that finished on or before their baseline date',
    tile: (r) => (r[0] && r[0].milestones_due ? `${r[0].hit} / ${r[0].milestones_due}` : 'none due'),
  },
  {
    file: 'overdue_activities.sql',
    title: 'Overdue activities',
    help: 'Past baseline finish, or not started past baseline start',
    tile: (r) => String(r.length),
  },
  {
    file: 'float_erosion.sql',
    title: 'Float erosion',
    help: 'Unfinished activities that lost float since baseline (top 15)',
    tile: (r) => String(r.length),
  },
  {
    file: 'early_warning.sql',
    title: 'Early warning',
    help: 'Not critical yet: float at or below 5 d and shrinking since last status date',
    tile: (r) => String(r.length),
  },
];
