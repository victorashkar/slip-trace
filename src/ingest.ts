// Reads one DSLIB project workbook (the Excel export of a ProTrack file) into a
// Project. Sheets used: "Baseline Schedule" (activities, links, baseline dates),
// "Agenda" (working hours, working days, holidays) and the tracking-period
// sheets "TP1".."TPn" (status per activity at each status date).
import * as XLSX from 'xlsx';
import { parseDuration, parseLinkToken, type Units } from './durations.js';
import type { Activity, ActivityStatus, CalendarSpec, Link, Progress, Project, Rejection, TrackingPeriod } from './types.js';

export class IngestError extends Error {}

type Row = unknown[];

function rows(ws: XLSX.WorkSheet): Row[] {
  return XLSX.utils.sheet_to_json<Row>(ws, { header: 1, raw: true, defval: null });
}

function sheet(wb: XLSX.WorkBook, ...names: string[]): XLSX.WorkSheet | undefined {
  for (const want of names) {
    const hit = wb.SheetNames.find((n) => n.trim() === want);
    if (hit) return wb.Sheets[hit];
  }
  return undefined;
}

const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const str = (v: unknown): string => (v === null || v === undefined ? '' : String(v).trim());

export function readCalendar(ws: XLSX.WorkSheet | undefined): CalendarSpec {
  if (!ws) throw new IngestError('no Agenda sheet, so no working calendar');
  const r = rows(ws);
  const workHours: boolean[] = [];
  for (let h = 0; h < 24; h++) {
    const label = str(r[h + 1]?.[0]);
    if (!label.startsWith(`${h}:00`)) throw new IngestError(`Agenda row for hour ${h} not found`);
    workHours.push(str(r[h + 1]?.[1]) === 'Yes');
  }
  const days = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
  const workDays = days.map((d, i) => {
    if (str(r[i + 1]?.[3]) !== d) throw new IngestError(`Agenda row for ${d} not found`);
    return str(r[i + 1]?.[4]) === 'Yes';
  });
  const holidays: number[] = [];
  for (const row of r.slice(1)) {
    const v = num(row[6]);
    if (v !== null) holidays.push(Math.floor(v));
  }
  return { workHours, workDays, holidays };
}

/** A WBS code is a summary (grouping) row when another row sits below it. */
function summaryWbs(wbsCodes: string[]): Set<string> {
  const out = new Set<string>();
  const all = new Set(wbsCodes);
  for (const w of all) {
    const i = w.lastIndexOf('.');
    if (i > 0) out.add(w.slice(0, i));
  }
  return out;
}

export interface IngestOptions {
  /** Hours in a lag of "1w". Default: working days per week x hours per day. */
  hoursPerWeek?: number;
}

export function readProject(code: string, name: string, data: ArrayBuffer | Uint8Array, opts: IngestOptions = {}): Project {
  const wb = XLSX.read(data, { type: 'array' });
  const calendar = readCalendar(sheet(wb, 'Agenda'));
  const hoursPerDay = calendar.workHours.filter(Boolean).length;
  const units: Units = {
    hoursPerDay,
    hoursPerWeek: opts.hoursPerWeek ?? hoursPerDay * calendar.workDays.filter(Boolean).length,
  };

  const bs = sheet(wb, 'Baseline Schedule', 'Baseline Schedule1');
  if (!bs) throw new IngestError('no Baseline Schedule sheet');
  const body = rows(bs).slice(2).filter((r) => r[0] !== null && r[0] !== '');
  const projectRow = body.find((r) => str(r[0]) === '0');
  if (!projectRow) throw new IngestError('no project row (ID 0) in Baseline Schedule');
  const start = num(projectRow[5]);
  const baselineFinish = num(projectRow[6]);
  if (start === null || baselineFinish === null) throw new IngestError('project row has no baseline dates');

  const rejected: Rejection[] = [];
  const summaries = summaryWbs(body.filter((r) => r !== projectRow).map((r) => str(r[2])));
  const activities: Activity[] = [];
  const links: Link[] = [];
  const seen = new Set<string>();
  for (const r of body) {
    if (r === projectRow) continue;
    const id = str(r[0]);
    const where = `activity ${id}`;
    if (summaries.has(str(r[2]))) continue; // grouping row, not work
    if (seen.has(id)) {
      rejected.push({ where, reason: 'duplicate activity ID' });
      continue;
    }
    const durationH = parseDuration(r[7], units);
    const bStart = num(r[5]);
    const bFinish = num(r[6]);
    if (durationH === null || durationH < 0) {
      rejected.push({ where, reason: `unreadable duration "${str(r[7])}"` });
      continue;
    }
    if (bStart === null || bFinish === null) {
      rejected.push({ where, reason: 'missing baseline start or end' });
      continue;
    }
    seen.add(id);
    activities.push({
      id,
      name: str(r[1]),
      wbs: str(r[2]),
      durationH,
      baselineStart: bStart,
      baselineFinish: bFinish,
      cost: num(r[13]) ?? 0,
      fixedCost: num(r[10]) ?? 0,
    });
    for (const tok of str(r[3]).split(';').map((t) => t.trim()).filter(Boolean)) {
      try {
        const p = parseLinkToken(tok, units);
        links.push({ pred: p.pred, succ: id, type: p.type, lagH: p.lagH });
      } catch (e) {
        rejected.push({ where, reason: (e as Error).message });
      }
    }
  }
  if (activities.length === 0) throw new IngestError('no activities');

  const periods = readPeriods(wb, new Set(activities.map((a) => a.id)), units, rejected);
  return { code, name, calendar, start, baselineFinish, activities, links, periods, rejected };
}

const PROGRESS = new Set<Progress>(['Not Started', 'Started', 'Finished']);

function readPeriods(wb: XLSX.WorkBook, ids: Set<string>, units: Units, rejected: Rejection[]): TrackingPeriod[] {
  const tps = wb.SheetNames.map((n) => ({ n, m: /(?:^|\s)TP\s*(\d+)\s*$/.exec(n) }))
    .filter((x) => x.m)
    .map((x) => ({ sheetName: x.n, index: Number(x.m![1]) }))
    .sort((a, b) => a.index - b.index);
  const out: TrackingPeriod[] = [];
  for (const tp of tps) {
    const r = rows(wb.Sheets[tp.sheetName]);
    const statusDate = num(r[0]?.[2]);
    if (statusDate === null) {
      rejected.push({ where: `TP${tp.index}`, reason: 'no status date' });
      continue;
    }
    const header = (r[3] ?? []).map(str);
    const col = (h: string) => {
      const i = header.indexOf(h);
      if (i < 0) throw new IngestError(`TP${tp.index}: column "${h}" missing`);
      return i;
    };
    const c = {
      id: col('ID'),
      aStart: col('Actual Start'),
      aDur: col('Actual Duration'),
      rem: col('Remaining Duration'),
      pct: col('Percentage Completed'),
      trk: col('Tracking'),
      ev: col('Earned Value (EV)'),
      pv: col('Planned Value (PV)'),
      ac: col('Actual Cost'),
    };
    const statuses: ActivityStatus[] = [];
    for (const row of r.slice(4)) {
      const id = str(row[c.id]);
      if (!ids.has(id)) continue; // project row, summary rows
      const status = str(row[c.trk]) as Progress;
      const where = `TP${tp.index} activity ${id}`;
      if (!PROGRESS.has(status)) {
        rejected.push({ where, reason: `unknown tracking status "${str(row[c.trk])}"` });
        continue;
      }
      const actualStart = num(row[c.aStart]);
      if (status !== 'Not Started' && actualStart === null) {
        rejected.push({ where, reason: `${status} but no actual start` });
        continue;
      }
      const actualDurH = parseDuration(row[c.aDur], units) ?? 0;
      const remainingH = status === 'Finished' ? 0 : parseDuration(row[c.rem], units);
      if (remainingH === null) {
        rejected.push({ where, reason: `unreadable remaining duration "${str(row[c.rem])}"` });
        continue;
      }
      statuses.push({
        id,
        status,
        actualStart: status === 'Not Started' ? null : actualStart,
        actualDurH,
        remainingH,
        pctComplete: num(row[c.pct]) ?? 0,
        pv: num(row[c.pv]) ?? 0,
        ev: num(row[c.ev]) ?? 0,
        ac: num(row[c.ac]) ?? 0,
      });
    }
    out.push({ index: tp.index, name: str(r[0]?.[5]) || `TP${tp.index}`, statusDate, rows: statuses });
  }
  return out;
}
