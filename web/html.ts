// Small HTML helpers shared by the page, the study section and the printed report.
import type { Row } from '../src/db.js';

export const esc = (s: unknown) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

export const pct = (x: number | null) => (x === null || Number.isNaN(x) ? 'n/a' : `${(100 * x).toFixed(1)}%`);

/**
 * A table of query rows. Columns default to the row keys; columns whose values
 * are all numbers are right-aligned, and long text columns may wrap.
 */
export function table(rows: Row[], opts: { cols?: [key: string, label: string][]; empty?: string } = {}): string {
  if (!rows.length) return `<p class="hint">${esc(opts.empty ?? 'No rows.')}</p>`;
  const cols = opts.cols ?? Object.keys(rows[0]).map((k): [string, string] => [k, k]);
  const isNum = (c: string) => rows.every((r) => r[c] === null || typeof r[c] === 'number');
  const cls = (c: string) => (isNum(c) ? 'num' : c === 'name' || c === 'reason' ? 'name' : '');
  return `<table><thead><tr>${cols.map(([k, l]) => `<th class="${isNum(k) ? 'num' : ''}">${esc(l)}</th>`).join('')}</tr></thead><tbody>${rows
    .map((r) => `<tr>${cols.map(([k]) => `<td class="${cls(k)}">${esc(r[k])}</td>`).join('')}</tr>`)
    .join('')}</tbody></table>`;
}
