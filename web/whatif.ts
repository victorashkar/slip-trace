// The what-if panel: per unfinished activity a remaining-duration box and, if
// it has not started, a "cannot start before" date; then the result of the
// recalculation in both scheduling modes with the new driving path.
import { isoDate } from '../src/calendar.js';
import type { Row } from '../src/db.js';
import type { ProjectModel } from '../src/replay.js';
import type { TrackingPeriod } from '../src/types.js';
import { parseEdits, reportedRemainingDays, whatIf, type TypedEdit, type WhatIf } from '../src/whatif.js';
import { esc, table } from './html.js';

const shown = (d: number) => String(Math.round(d * 100) / 100);

export function inputsHtml(model: ProjectModel, period: TrackingPeriod): string {
  const remaining = reportedRemainingDays(model, period);
  if (!remaining.size) return '<p class="hint">Every activity is finished at this status date, so there is nothing left to change.</p>';
  const status = new Map(period.rows.map((r) => [r.id, r.status]));
  const firstDay = isoDate(Math.floor(period.statusDate) + 1);
  const rows = model.project.activities
    .filter((a) => remaining.has(a.id))
    .map((a) => {
      const d = shown(remaining.get(a.id)!);
      const st = status.get(a.id) ?? 'Not Started';
      const id = esc(a.id);
      const date = st === 'Not Started' ? `<input class="start-date" type="date" min="${firstDay}" data-id="${id}" data-reported="" aria-label="Cannot start before, for ${id}" />` : '';
      return `<tr><td>${id}</td><td class="name">${esc(a.name)}</td><td>${esc(st)}</td><td class="num">${d}</td><td class="num"><input class="remaining" data-id="${id}" data-reported="${d}" value="${d}" inputmode="decimal" aria-label="New remaining working days for ${id}" /></td><td>${date}</td></tr>`;
    })
    .join('');
  return `<table><thead><tr><th>ID</th><th>Activity</th><th>Status</th><th class="num">Reported remaining</th><th class="num">New remaining</th><th>Cannot start before</th></tr></thead><tbody>${rows}</tbody></table>`;
}

/** The boxes whose text differs from what the file reports, merged by activity. */
export function changedInputs(root: HTMLElement): TypedEdit[] {
  const edits = new Map<string, TypedEdit>();
  for (const i of root.querySelectorAll<HTMLInputElement>('input.remaining, input.start-date')) {
    if (i.value.trim() === i.dataset.reported) continue;
    const id = i.dataset.id!;
    const e = edits.get(id) ?? edits.set(id, { id }).get(id)!;
    if (i.classList.contains('remaining')) e.remaining = i.value;
    else e.startNotBefore = i.value;
  }
  return [...edits.values()];
}

/** "F remaining 6 days, H not before 2011-08-23" */
export function describeEdits(edits: TypedEdit[]): string {
  return edits
    .flatMap((e) => [e.remaining !== undefined ? `${e.id} remaining ${e.remaining.trim()} days` : '', e.startNotBefore ? `${e.id} not before ${e.startNotBefore}` : ''])
    .filter(Boolean)
    .join(', ');
}

const ids = (list: string[]) => (list.length ? list.join(', ') : '-');

export function comparisonRows(byMode: [label: string, w: WhatIf][]): Row[] {
  return byMode.map(([mode, w]) => ({
    mode,
    finish_before: isoDate(w.finishBefore),
    finish_after: isoDate(w.finishAfter),
    change_days: w.changeDays,
    slip_after_days: w.slipAfterDays,
    joined_path: ids(w.entered),
    left_path: ids(w.left),
  }));
}

/** The driving path after the edit, in the same columns as sql/driving_path.sql. */
export function drivingRows(model: ProjectModel, w: WhatIf): Row[] {
  const { cal, baseline, hoursPerDay } = model;
  return w.why.map((d, k) => {
    const a = w.after.schedule.byId.get(d.id)!;
    return {
      seq: k + 1,
      id: d.id,
      name: d.name,
      status: d.status,
      start: isoDate(cal.toSerial(a.es, 'start')),
      finish: isoDate(cal.toSerial(a.ef, 'finish')),
      finish_var: Math.round(((a.ef - baseline.byId.get(d.id)!.ef) / hoursPerDay) * 10) / 10,
      reason: d.reason,
    };
  });
}

export type PanelResult = { ok: true; message: string; comparison: Row[]; why: Row[] } | { ok: false; message: string };

/** Everything the Recalculate button shows, for both scheduling modes; no page access, so it can be tested. */
export function recalculate(models: { levelled: ProjectModel; logic: ProjectModel }, periodNo: number, edits: TypedEdit[]): PanelResult {
  if (!edits.length) return { ok: false, message: 'Nothing to recalculate: change a remaining duration or enter a start date first.' };
  const at = (m: ProjectModel) => m.project.periods.find((t) => t.index === periodNo)!;
  const parsed = parseEdits(models.levelled, at(models.levelled), edits);
  if (!parsed.ok) return { ok: false, message: parsed.messages.join(' ') };
  const levelled = whatIf(models.levelled, at(models.levelled), parsed.update);
  const logic = whatIf(models.logic, at(models.logic), parsed.update);
  return {
    ok: true,
    message: `Recalculated with ${describeEdits(edits)}.`,
    comparison: comparisonRows([
      ['levelled (plan dates kept)', levelled],
      ['logic only', logic],
    ]),
    why: drivingRows(models.levelled, levelled),
  };
}

export function resultHtml(comparison: Row[], why: Row[]): string {
  return `${table(comparison, {
    cols: [
      ['mode', 'Scheduling mode'],
      ['finish_before', 'Forecast finish before'],
      ['finish_after', 'After'],
      ['change_days', 'Change (working days)'],
      ['slip_after_days', 'Slip vs baseline after'],
      ['joined_path', 'Joined critical path'],
      ['left_path', 'Left critical path'],
    ],
  })}<h3>Why the finish would be ${esc(comparison[0].finish_after)} (levelled mode)</h3>${table(why)}`;
}
