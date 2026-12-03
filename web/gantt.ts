// SVG Gantt chart, drawn by hand (no chart library): baseline ghost bars under
// current bars, critical work in red, activities that became critical after the
// baseline outlined and labelled "new", and the status date as a vertical line.
import type { Row } from '../src/db.js';

const NS = 'http://www.w3.org/2000/svg';
const ROW = 20;
const LABEL_W = 250;
const TOP = 26;

export const toDate = (serial: number) => new Date(Date.UTC(1899, 11, 30) + Math.round(serial * 86400000));
export const fmtDate = (serial: number) => toDate(serial).toISOString().slice(0, 10);

function el<K extends keyof SVGElementTagNameMap>(name: K, attrs: Record<string, string | number>, parent?: Element): SVGElementTagNameMap[K] {
  const e = document.createElementNS(NS, name);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v));
  parent?.appendChild(e);
  return e;
}

export function drawGantt(host: HTMLElement, rows: Row[], statusDate: number): void {
  host.innerHTML = '';
  const num = (r: Row, k: string) => r[k] as number;
  let lo = statusDate;
  let hi = statusDate;
  for (const r of rows) {
    lo = Math.min(lo, num(r, 'bl_start_date'), num(r, 'start_date'));
    hi = Math.max(hi, num(r, 'bl_finish_date'), num(r, 'finish_date'));
  }
  lo = Math.floor(lo) - 3;
  hi = Math.ceil(hi) + 10;
  const width = Math.max(900, host.clientWidth - 4);
  const plotW = width - LABEL_W - 90; // room for the "new critical" label
  const x = (s: number) => LABEL_W + ((s - lo) / (hi - lo)) * plotW;
  const height = TOP + rows.length * ROW + 6;
  const svg = el('svg', { width, height, role: 'img', 'aria-label': 'Gantt chart of the project at the selected status date' });

  // month grid
  const axis = el('g', { class: 'axis' }, svg);
  const d0 = toDate(lo);
  const spanDays = hi - lo;
  const step = spanDays > 900 ? 3 : spanDays > 400 ? 2 : 1;
  for (let m = new Date(Date.UTC(d0.getUTCFullYear(), d0.getUTCMonth() + 1, 1)); ; m = new Date(Date.UTC(m.getUTCFullYear(), m.getUTCMonth() + step, 1))) {
    const s = m.getTime() / 86400000 + 25569;
    if (s > hi) break;
    el('line', { x1: x(s), x2: x(s), y1: TOP - 6, y2: height, stroke: 'var(--grid)' }, axis);
    const t = el('text', { x: x(s) + 3, y: TOP - 10 }, axis);
    t.textContent = m.toISOString().slice(0, 7);
  }

  rows.forEach((r, i) => {
    const y = TOP + i * ROW;
    const g = el('g', {}, svg);
    const crit = num(r, 'critical') === 1;
    const fresh = crit && num(r, 'bl_critical') === 0;
    const done = r.status === 'Finished';
    if (i % 2 === 1) el('rect', { x: 0, y, width, height: ROW, fill: '#fafaf8' }, g);
    const label = el('text', { x: 4, y: y + 14 }, g);
    const name = String(r.name);
    label.textContent = `${r.id}  ${name.length > 34 ? name.slice(0, 33) + '...' : name}`;

    const tip = el('title', {}, g);
    tip.textContent =
      `${r.id} ${name}\nstatus: ${r.status}\nbaseline: ${fmtDate(num(r, 'bl_start_date'))} to ${fmtDate(num(r, 'bl_finish_date'))}\n` +
      `now: ${fmtDate(num(r, 'start_date'))} to ${fmtDate(num(r, 'finish_date'))}\n` +
      (done ? 'finished' : `total float: ${r.float_days} working days${crit ? ' (critical)' : ''}${fresh ? ', not critical at baseline' : ''}`);

    const milestone = num(r, 'duration_h') === 0;
    // baseline ghost bar (thin, under the current bar)
    if (milestone) {
      const bx = x(num(r, 'bl_finish_date'));
      el('path', { d: `M${bx} ${y + 12} l4 4 l-4 4 l-4 -4 z`, fill: 'var(--ghost)' }, g);
    } else {
      el('rect', { x: x(num(r, 'bl_start_date')), y: y + 14, width: Math.max(2, x(num(r, 'bl_finish_date')) - x(num(r, 'bl_start_date'))), height: 4, rx: 2, fill: 'var(--ghost)' }, g);
    }
    const fill = crit ? (done ? 'var(--critical-done)' : 'var(--critical)') : done ? 'var(--bar-done)' : 'var(--bar)';
    const sx = x(num(r, 'start_date'));
    const ex = x(num(r, 'finish_date'));
    if (milestone) {
      el('path', { d: `M${sx} ${y + 2} l5 5 l-5 5 l-5 -5 z`, fill, stroke: fresh ? 'var(--text)' : 'none', 'stroke-width': 1.5 }, g);
    } else {
      el('rect', { x: sx, y: y + 3, width: Math.max(2, ex - sx), height: 10, rx: 3, fill, stroke: fresh ? 'var(--text)' : 'none', 'stroke-width': 1.5 }, g);
    }
    if (fresh) {
      const t = el('text', { x: Math.max(sx, ex) + 6, y: y + 12, 'font-weight': 600 }, g);
      t.textContent = 'new critical';
    }
  });

  const sx = x(statusDate);
  el('line', { x1: sx, x2: sx, y1: TOP - 6, y2: height, stroke: 'var(--text)', 'stroke-dasharray': '4 3' }, svg);
  const st = el('text', { x: sx + 4, y: height - 4, 'font-weight': 600 }, svg);
  st.textContent = `status ${fmtDate(statusDate)}`;
  host.appendChild(svg);
}

export function legend(host: HTMLElement): void {
  host.innerHTML = [
    ['var(--ghost)', 'Baseline (stored dates)'],
    ['var(--bar)', 'Not critical'],
    ['var(--critical)', 'Critical (float 0)'],
    ['var(--bar-done)', 'Finished'],
  ]
    .map(([c, t]) => `<span style="--sw:${c}">${t}</span>`)
    .join('') + '<span style="--sw:var(--critical);--ol:1.5px solid var(--text)">Critical now, not at baseline ("new critical")</span>';
}
