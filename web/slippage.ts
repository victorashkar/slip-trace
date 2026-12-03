// The slippage table: one row per unfinished activity that moved, is critical,
// or changed role on the path, with plain-word flags for that role.
import type { Row } from '../src/db.js';
import { esc } from './html.js';

const CHANGE_LABELS: Record<string, string> = { driver: 'moved the finish', entered: 'joined path', left: 'left path' };

export function pathFlags(r: Row): string {
  return [
    r.critical ? '<span class="flag crit">critical</span>' : '',
    r.critical && !r.bl_critical ? '<span class="flag new">new critical</span>' : '',
    ...String(r.path_change ?? '')
      .split(' ')
      .filter(Boolean)
      .map((c) => `<span class="flag">${CHANGE_LABELS[c]}</span>`),
  ].join('');
}

export function slippageTableHtml(rows: Row[]): string {
  if (!rows.length) return '<p class="hint">Nothing moved and nothing critical is left.</p>';
  const body = rows
    .map(
      (r) =>
        `<tr><td>${esc(r.id)}</td><td class="name">${esc(r.name)}</td><td>${esc(r.status)}</td><td class="num">${r.start_var}</td><td class="num">${r.finish_var}</td><td class="num">${r.moved}</td><td class="num">${r.float_now}</td><td class="num">${r.float_used}</td><td>${pathFlags(r)}</td></tr>`,
    )
    .join('');
  return `<table><thead><tr><th>ID</th><th>Activity</th><th>Status</th><th class="num">Start var.</th><th class="num">Finish var.</th><th class="num">Moved since last</th><th class="num">Float now</th><th class="num">Float used</th><th>Path</th></tr></thead><tbody>${body}</tbody></table>`;
}
