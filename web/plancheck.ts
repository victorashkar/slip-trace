// The plan check section: for the selected project, which stored baseline
// starts are not what the network logic gives, and which predecessor sets the
// logic date. Computed in the page from the project model (agreement.ts).
import type { Agreement } from '../src/agreement.js';
import { isoDate } from '../src/calendar.js';
import type { Row } from '../src/db.js';
import type { ProjectModel } from '../src/replay.js';
import { table } from './html.js';

const days = (h: number, hpd: number) => Math.round((h / hpd) * 100) / 100;

/** One row per mismatch: logic first, largest difference first, then duration mismatches. */
export function mismatchRows(model: ProjectModel, a: Agreement): Row[] {
  const start = new Map(model.project.activities.map((x) => [x.id, x.baselineStart]));
  return [...a.mismatches]
    .sort((x, y) => (x.kind === y.kind ? Math.abs(y.differenceH) - Math.abs(x.differenceH) : x.kind === 'logic' ? -1 : 1))
    .map((m) => ({
      id: m.id,
      name: m.name,
      stored_start: isoDate(start.get(m.id)!),
      difference_days: days(m.differenceH, model.hoursPerDay),
      cause: m.cause,
      set_by: m.kind === 'logic' ? (m.setBy ?? 'project start') : '',
    }));
}

export function planCheckHtml(a: Agreement, rows: Row[]): string {
  const later = a.logic['later than logic (levelling or manual date)'];
  const earlier = a.logic['earlier than logic (link not respected)'];
  const duration = a.activities - a.durationMatches;
  const summary =
    `Of ${a.activities} activities, ${a.logic['matches logic']} start exactly when their predecessors allow, ` +
    `<b>${later}</b> start later (levelled or set by hand: the plan holds them back) and ` +
    `<b>${earlier}</b> start earlier than a link allows (the published plan breaks its own logic). ` +
    `${duration ? `<b>${duration}</b> stored finishes do not equal start plus duration on the calendar.` : 'Every stored finish equals start plus duration on the calendar.'}`;
  return `<p>${summary}</p>${table(rows, {
    cols: [
      ['id', 'ID'],
      ['name', 'Activity'],
      ['stored_start', 'Stored start'],
      ['difference_days', 'Stored minus logic (working days)'],
      ['cause', 'Cause'],
      ['set_by', 'Logic date set by'],
    ],
    empty: 'Every stored start is what the logic gives.',
  })}`;
}
