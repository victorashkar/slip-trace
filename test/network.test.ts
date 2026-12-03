// The network view on the SYNTHETIC hand project (test/helpers/handproject.ts).
// Expected values worked by hand; days are working days.
import { describe, expect, it } from 'vitest';
import { buildModel, replay } from '../src/replay.js';
import { networkSvg, networkView } from '../web/network.js';
import { handProject } from './helpers/handproject.js';

const model = buildModel(handProject(), 'levelled');
const at = (no: number) => replay(model, model.project.periods.find((p) => p.index === no)!);
const brief = (v: ReturnType<typeof networkView>) => v.nodes.map((n) => [n.id, n.column, n.row, n.floatDays]);

describe('network view', () => {
  it('status date 2 (start of day 9): path D, G, H on the top row; neighbours below by float', () => {
    // D: 3 days left, days 9-11; G 12-13; H 14-16, the baseline finish.
    // E: 1 day left, done day 9, G needs it by day 12: float 2.
    // F: 4 days, earliest day 9, done day 12, H needs it by day 14: float 1.
    // B: finished, no float. F, E and B share the first column, least float on top.
    const v = networkView(model, at(2));
    expect(brief(v)).toEqual([
      ['D', 1, 0, 0],
      ['G', 2, 0, 0],
      ['H', 3, 0, 0],
      ['F', 0, 1, 1],
      ['E', 0, 2, 2],
      ['B', 0, 3, null],
    ]);
    expect(v.edges.filter((e) => e.driving).map((e) => `${e.from}-${e.to}`)).toEqual(['D-G', 'G-H']);
    expect(v.edges).toHaveLength(5);
  });

  it('status date 3: F has taken over the path and is marked as not critical in the baseline', () => {
    const v = networkView(model, at(3));
    expect(v.nodes.filter((n) => n.onPath).map((n) => [n.id, n.newOnPath])).toEqual([
      ['F', true],
      ['H', false],
    ]);
    expect(networkSvg(v)).toContain('F (new)');
  });

  it('keeps the first path activities and the neighbours with least float, and says what it left out', () => {
    // status date 1: path B, D, G, H. With 2 path activities: B, D; neighbours A (finished) and G (float 0).
    const v = networkView(model, at(1), 2, 3);
    expect(v.nodes.map((n) => n.id)).toEqual(['B', 'D', 'G']);
    expect([v.hiddenPath, v.hiddenNeighbours]).toEqual([2, 1]);
    expect(networkSvg(v)).toContain('Not drawn: 2 later activities on the driving path; 1 neighbours with more float.');
  });

  it('labels links that are not plain finish-to-start with their type and lag', () => {
    const p = handProject();
    p.links = p.links.map((l) => (l.pred === 'G' ? { ...l, type: 'SS' as const, lagH: 16 } : l));
    const m = buildModel(p, 'levelled');
    const v = networkView(m, replay(m, p.periods[0]));
    expect(v.edges.find((e) => e.from === 'G')!.label).toBe('SS +2d');
  });

  it('names path activities that have no links in the file', () => {
    const p = handProject();
    p.links = p.links.filter((l) => l.pred !== 'F' && l.succ !== 'F');
    p.periods[2].rows.find((r) => r.id === 'F')!.remainingH = 8 * 20; // F alone sets the finish
    const m = buildModel(p, 'levelled');
    const v = networkView(m, replay(m, p.periods[2]));
    expect([v.nodes.map((n) => n.id), v.unlinked]).toEqual([['F'], ['F']]);
    expect(networkSvg(v)).toContain('No links in the file for F: nothing comes before or after this activity');
    expect(networkView(model, at(2)).unlinked).toEqual([]);
  });

  it('says so when nothing is left to draw, and escapes activity names', () => {
    expect(networkSvg(networkView(model, at(4)))).toContain('Every activity is finished');
    const p = handProject();
    p.activities[3].name = 'Walls <east> & "roof"';
    const m = buildModel(p, 'levelled');
    expect(networkSvg(networkView(m, replay(m, p.periods[1])))).toContain('Walls &lt;east&gt; &amp; &quot;roof&quot;');
  });
});
