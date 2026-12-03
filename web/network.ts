// Network view: the remaining driving path at a status date drawn as an
// activity-on-node diagram, with the activities linked directly to it, so a
// reader can see which neighbours feed the path and how much float they have.
// Columns are progressive levels (src/topology.ts) of the activities shown;
// the driving path runs along the top row. Built as an SVG string so it can be
// tested without a browser.
import { topology } from '../src/topology.js';
import type { PeriodState, ProjectModel } from '../src/replay.js';
import type { LinkType } from '../src/types.js';
import { esc } from './html.js';

export interface NetworkNode {
  id: string;
  name: string;
  column: number;
  row: number;
  onPath: boolean;
  /** On the driving path now but not critical in the baseline. */
  newOnPath: boolean;
  status: 'Not Started' | 'Started' | 'Finished';
  /** Total float in working days, one decimal; null when finished. */
  floatDays: number | null;
}

export interface NetworkEdge {
  from: string;
  to: string;
  /** "FS", or the type and lag when it is not a plain finish-to-start, e.g. "SS +2d". */
  label: string;
  /** Both ends on the driving path, one after the other. */
  driving: boolean;
}

export interface NetworkView {
  nodes: NetworkNode[];
  edges: NetworkEdge[];
  /** Path activities left out beyond `maxPath`, and neighbours left out beyond `maxNodes`. */
  hiddenPath: number;
  hiddenNeighbours: number;
  /** Drawn path activities with no link at all in the file: nothing feeds them or follows them. */
  unlinked: string[];
}

const lagLabel = (type: LinkType, lagH: number, hpd: number) => {
  const d = Math.round((lagH / hpd) * 10) / 10;
  return d === 0 ? type : `${type} ${d > 0 ? '+' : ''}${d}d`;
};

/**
 * The first `maxPath` activities of the remaining driving path (the work a
 * coordinator acts on next) and their direct predecessors and successors, up
 * to `maxNodes` in all. Neighbours with the least float are kept first;
 * finished ones last.
 */
export function networkView(model: ProjectModel, st: PeriodState, maxPath = 15, maxNodes = 40): NetworkView {
  const { project, hoursPerDay: hpd } = model;
  const path = st.driving.slice(0, maxPath);
  const onPath = new Set(path);
  const float = (id: string) => (st.unfinished.has(id) ? st.schedule.byId.get(id)!.totalFloat / hpd : Infinity);
  const near = new Set<string>();
  for (const l of project.links) {
    if (onPath.has(l.succ) && !onPath.has(l.pred)) near.add(l.pred);
    if (onPath.has(l.pred) && !onPath.has(l.succ)) near.add(l.succ);
  }
  const neighbours = [...near].sort((a, b) => float(a) - float(b) || a.localeCompare(b, undefined, { numeric: true }));
  const kept = neighbours.slice(0, Math.max(0, maxNodes - path.length));
  const shown = new Set([...path, ...kept]);
  const links = project.links.filter((l) => shown.has(l.pred) && shown.has(l.succ));
  const levels = topology([...shown], links).progressive;

  const names = new Map(project.activities.map((a) => [a.id, a.name]));
  const nextRow = new Map<number, number>();
  const node = (id: string): NetworkNode => {
    const column = levels.get(id)! - 1;
    const row = onPath.has(id) ? 0 : (nextRow.get(column) ?? 1);
    if (!onPath.has(id)) nextRow.set(column, row + 1);
    const f = float(id);
    return {
      id,
      name: names.get(id) ?? '',
      column,
      row,
      onPath: onPath.has(id),
      newOnPath: onPath.has(id) && !model.baselineCritical.has(id),
      status: st.status.get(id)?.status ?? 'Not Started',
      floatDays: Number.isFinite(f) ? Math.round(f * 10) / 10 : null,
    };
  };
  const step = new Map(path.map((id, k) => [id, k]));
  return {
    nodes: [...path, ...kept].map(node),
    edges: links.map((l) => ({
      from: l.pred,
      to: l.succ,
      label: lagLabel(l.type, l.lagH, hpd),
      driving: step.has(l.pred) && step.get(l.succ) === step.get(l.pred)! + 1,
    })),
    hiddenPath: st.driving.length - path.length,
    hiddenNeighbours: neighbours.length - kept.length,
    unlinked: path.filter((id) => !project.links.some((l) => l.pred === id || l.succ === id)),
  };
}

const W = 128;
const H = 46;
const GAP_X = 64;
const GAP_Y = 18;
const PAD = 8;

const cut = (s: string, n: number) => (s.length > n ? s.slice(0, n - 1) + '…' : s);

function nodeText(n: NetworkNode): string {
  if (n.status === 'Finished') return 'finished';
  const f = n.floatDays === 0 ? 'no float' : `float ${n.floatDays} d`;
  return n.status === 'Started' ? `in progress, ${f}` : f;
}

export function networkSvg(v: NetworkView): string {
  if (!v.nodes.length) return '<p class="hint">Every activity is finished at this status date: there is no remaining driving path to draw.</p>';
  const at = new Map(v.nodes.map((n) => [n.id, { x: PAD + n.column * (W + GAP_X), y: PAD + n.row * (H + GAP_Y) }]));
  const width = Math.max(...[...at.values()].map((p) => p.x)) + W + PAD;
  const height = Math.max(...[...at.values()].map((p) => p.y)) + H + PAD;
  const edges = v.edges.map((e) => {
    const a = at.get(e.from)!;
    const b = at.get(e.to)!;
    const [x1, y1, x2, y2] = [a.x + W, a.y + H / 2, b.x, b.y + H / 2];
    const mid = (x1 + x2) / 2;
    const label = e.label === 'FS' ? '' : `<text class="link-label" x="${mid}" y="${(y1 + y2) / 2 - 4}">${esc(e.label)}</text>`;
    return `<path class="link${e.driving ? ' driving' : ''}" d="M${x1} ${y1} C${mid} ${y1} ${mid} ${y2} ${x2 - 4} ${y2}" marker-end="url(#arrow)"><title>${esc(`${e.from} to ${e.to}: ${e.label}`)}</title></path>${label}`;
  });
  const nodes = v.nodes.map((n) => {
    const { x, y } = at.get(n.id)!;
    const cls = ['node', n.onPath ? 'path' : n.floatDays !== null && n.floatDays <= 0 ? 'critical' : '', n.newOnPath ? 'new' : '', n.status === 'Finished' ? 'done' : ''].filter(Boolean).join(' ');
    return (
      `<g class="${cls}" data-id="${esc(n.id)}"><title>${esc(`${n.id} ${n.name}\n${nodeText(n)}${n.newOnPath ? '\nnot critical in the baseline' : ''}`)}</title>` +
      `<rect x="${x}" y="${y}" width="${W}" height="${H}" rx="4"/>` +
      `<text x="${x + 6}" y="${y + 14}" class="nid">${esc(n.id)}${n.newOnPath ? ' (new)' : ''}</text>` +
      `<text x="${x + 6}" y="${y + 27}">${esc(cut(n.name, 21))}</text>` +
      `<text x="${x + 6}" y="${y + 40}" class="nfloat">${esc(nodeText(n))}</text></g>`
    );
  });
  const more = [
    v.hiddenPath ? `${v.hiddenPath} later activities on the driving path` : '',
    v.hiddenNeighbours ? `${v.hiddenNeighbours} neighbours with more float` : '',
  ].filter(Boolean);
  return (
    `<svg class="network" width="${width}" height="${height}" role="img" aria-label="Network of the remaining driving path and the activities linked to it">` +
    `<defs><marker id="arrow" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="8" markerHeight="8" markerUnits="userSpaceOnUse" orient="auto"><path d="M0 0 L8 4 L0 8 z"/></marker></defs>` +
    edges.join('') +
    nodes.join('') +
    `</svg>` +
    (more.length ? `<p class="hint">Not drawn: ${more.join('; ')}.</p>` : '') +
    (v.unlinked.length
      ? `<p class="hint">No links in the file for ${esc(v.unlinked.join(', '))}: nothing comes before or after ${v.unlinked.length > 1 ? 'these activities' : 'this activity'}, so the dates come from the plan, the status date or progress alone. A schedule with missing logic cannot show how a delay spreads.</p>`
      : '')
  );
}
