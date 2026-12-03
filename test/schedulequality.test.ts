// Schedule quality checks on the SYNTHETIC hand project (test/helpers/handproject.ts)
// and small variations of it; every count below was made by hand.
import { describe, expect, it } from 'vitest';
import { buildModel, replay } from '../src/replay.js';
import { baselineChecks, statusChecks } from '../src/schedulequality.js';
import type { Project } from '../src/types.js';
import { handProject } from './helpers/handproject.js';

const model = (p: Project = handProject()) => buildModel(p, 'levelled');
const brief = (checks: ReturnType<typeof baselineChecks>) => checks.map((c) => [c.name, c.count, c.of, c.pass]);

describe('baseline network checks', () => {
  it('the hand project passes all six: one start (A), one finish (H), 9 plain FS links, float at most 5 days', () => {
    expect(brief(baselineChecks(model()))).toEqual([
      ['Logic', 0, 8, true],
      ['Leads', 0, 9, true],
      ['Lags', 0, 9, true],
      ['Relationship types', 9, 9, true],
      ['High float', 0, 8, true],
      ['High duration', 0, 8, true],
    ]);
  });

  it('without the links into and out of F and E, three more ends are open (E, F twice counted once each)', () => {
    // E loses C->E and E->G: no predecessor and no successor (counted once).
    // F loses C->F: no predecessor. C still has no successor left, H and A as before.
    // open ends: A, H, E, F, C = 5; minus one start and one finish = 3 of 8 = 37.5%
    const p = handProject();
    p.links = p.links.filter((l) => !['C-E', 'E-G', 'C-F'].includes(`${l.pred}-${l.succ}`));
    const logic = baselineChecks(model(p))[0];
    expect([logic.count, logic.of, logic.value, logic.pass]).toEqual([3, 8, 3 / 8, false]);
  });

  it('a network with no links fails logic with all but two activities open', () => {
    const p = handProject();
    p.links = [];
    expect(baselineChecks(model(p))[0].count).toBe(6);
  });

  it('counts leads, lags and non-FS links; one lead fails the zero limit', () => {
    const p = handProject();
    p.links = p.links.map((l) => (l.pred === 'A' && l.succ === 'C' ? { ...l, lagH: -8 } : l.pred === 'F' ? { ...l, type: 'SS' as const, lagH: 16 } : l));
    const [, leads, lags, types] = baselineChecks(model(p));
    expect([leads.count, leads.pass, lags.count, lags.value, types.count, types.value, types.pass]).toEqual([1, false, 1, 1 / 9, 8, 8 / 9, false]);
  });

  it('flags a 45-day activity and the float it gives its neighbour, but not 44 days', () => {
    // D at 45 days: B, D, G, H stay critical; C, E, F gain 40 days of float on top
    // of their own (E 4 + 40 = 44, not over; F 5 + 40 = 45, over).
    const p = handProject();
    p.activities.find((a) => a.id === 'D')!.durationH = 45 * 8;
    const m = buildModel(p, 'logic');
    const [, , , , float, duration] = baselineChecks(m);
    expect([float.count, duration.count]).toEqual([1, 1]);
    p.activities.find((a) => a.id === 'D')!.durationH = 44 * 8;
    expect(baselineChecks(buildModel(p, 'logic'))[5].count).toBe(0);
  });
});

describe('status-date checks', () => {
  const m = model();
  const at = (no: number) => statusChecks(m, replay(m, m.project.periods.find((p) => p.index === no)!));

  it('status date 2 (start of day 9): 5 due, E and F not finished, finish still on day 17', () => {
    // due: A (day 3), C (5), B (7), E (8), F (9); A, B, C finished on time
    const [missed, bei, cpli] = at(2);
    expect([missed.count, missed.of, missed.pass]).toEqual([2, 5, false]);
    expect([bei.count, bei.of, bei.value, bei.pass]).toEqual([3, 5, 0.6, false]);
    // 8 working days to the baseline finish, 8 to the forecast: 1.0
    expect([cpli.count, cpli.of, cpli.value, cpli.pass]).toEqual([8, 8, 1, true]);
  });

  it('status date 3 (start of day 12): D now due too, E finished 2 days late; F takes the finish to day 19', () => {
    // due: A, C, B, E, F, D (day 12); E took 5 days, done day 10 against 8; F not started
    const [missed, bei, cpli] = at(3);
    expect([missed.count, missed.of]).toEqual([2, 6]);
    expect([bei.count, bei.of, bei.value]).toEqual([5, 6, 5 / 6]);
    // 5 working days to the baseline finish (17), 7 to the forecast (19)
    expect([cpli.count, cpli.of, cpli.value, cpli.pass]).toEqual([5, 7, 5 / 7, false]);
  });

  it('status date 4, after the finish: everything due and done, E, F and H late; no CPLI', () => {
    const [missed, bei, cpli] = at(4);
    expect([missed.count, missed.of, bei.value, bei.pass]).toEqual([3, 8, 1, true]);
    expect([cpli.value, cpli.pass]).toEqual([null, null]);
  });
});

describe('schedule quality table in the page', () => {
  it('shows shares as percentages, BEI and CPLI as indices, and FAIL in capitals', async () => {
    const { qualityRows } = await import('../web/quality.js');
    const m = model();
    const rows = qualityRows([...baselineChecks(m), ...statusChecks(m, replay(m, m.project.periods[2]))]);
    expect(rows.map((r) => [r.check, r.value, r.result])).toEqual([
      ['Logic', '0.0%', 'pass'],
      ['Leads', '0.0%', 'pass'],
      ['Lags', '0.0%', 'pass'],
      ['Relationship types', '100.0%', 'pass'],
      ['High float', '0.0%', 'pass'],
      ['High duration', '0.0%', 'pass'],
      ['Missed tasks', '33.3%', 'FAIL'],
      ['BEI (baseline execution index)', '0.83', 'FAIL'],
      ['CPLI (critical path length index)', '0.71', 'FAIL'],
    ]);
    expect(rows.map((r) => r.threshold)).toEqual(['at most 5%', 'none', 'at most 5%', 'at least 90%', 'at most 5%', 'at most 5%', 'at most 5%', 'at least 0.95', 'at least 0.95']);
  });
});
