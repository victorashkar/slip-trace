import { describe, expect, it } from 'vitest';
import { WorkCalendar, standardSpec } from '../src/calendar.js';
import { ScheduleError, drivingPath, requiredStart, schedule, type CpmActivity } from '../src/cpm.js';
import type { Link, LinkType } from '../src/types.js';

const fs = (pred: string, succ: string, lagH = 0, type: LinkType = 'FS'): Link => ({ pred, succ, type, lagH });

// SYNTHETIC eight-activity network, worked by hand in docs/HOW_IT_WORKS.md.
// Durations in days. Forward pass: A 0-3, B 3-7, C 3-5, D 7-12, E 5-8, F 5-9,
// G 12-14, H 14-17. Backward pass from 17 gives the late dates below.
const acts: CpmActivity[] = [
  { id: 'A', duration: 3 },
  { id: 'B', duration: 4 },
  { id: 'C', duration: 2 },
  { id: 'D', duration: 5 },
  { id: 'E', duration: 3 },
  { id: 'F', duration: 4 },
  { id: 'G', duration: 2 },
  { id: 'H', duration: 3 },
];
const links = [fs('A', 'B'), fs('A', 'C'), fs('B', 'D'), fs('C', 'E'), fs('C', 'F'), fs('D', 'G'), fs('E', 'G'), fs('F', 'H'), fs('G', 'H')];

describe('hand-calculated network', () => {
  const s = schedule(acts, links);
  const hand: Record<string, [number, number, number, number, number, number]> = {
    //   ES  EF  LS  LF  TF  FF
    A: [0, 3, 0, 3, 0, 0],
    B: [3, 7, 3, 7, 0, 0],
    C: [3, 5, 7, 9, 4, 0],
    D: [7, 12, 7, 12, 0, 0],
    E: [5, 8, 9, 12, 4, 4],
    F: [5, 9, 10, 14, 5, 5],
    G: [12, 14, 12, 14, 0, 0],
    H: [14, 17, 14, 17, 0, 0],
  };

  it('matches the worked sheet for every activity', () => {
    for (const [id, [es, ef, ls, lf, tf, ff]] of Object.entries(hand)) {
      const a = s.byId.get(id)!;
      expect([a.es, a.ef, a.ls, a.lf, a.totalFloat, a.freeFloat], id).toEqual([es, ef, ls, lf, tf, ff]);
    }
  });

  it('finds the project finish and the critical path A-B-D-G-H', () => {
    expect(s.finish).toBe(17);
    expect(s.critical).toEqual(['A', 'B', 'D', 'G', 'H']);
    expect(drivingPath(s, links)).toEqual(['A', 'B', 'D', 'G', 'H']);
  });
});

describe('link types and lags (two-activity cases worked by hand)', () => {
  const two = (pd: number, sd: number, l: Link) => schedule([{ id: 'P', duration: pd }, { id: 'S', duration: sd }], [l]);

  it('FS with positive and negative lag', () => {
    expect(two(5, 3, fs('P', 'S', 2)).byId.get('S')).toMatchObject({ es: 7, ef: 10 });
    const lead = two(5, 3, fs('P', 'S', -2));
    expect(lead.byId.get('S')).toMatchObject({ es: 3, ef: 6 });
    expect(lead.finish).toBe(6);
  });

  it('SS+2: S may start two units after P starts', () => {
    const s = two(5, 3, fs('P', 'S', 2, 'SS'));
    expect(s.byId.get('S')).toMatchObject({ es: 2, ef: 5, totalFloat: 0 });
    expect(s.byId.get('P')).toMatchObject({ lf: 5, totalFloat: 0 });
  });

  it('FF+1: S must finish one unit after P finishes', () => {
    const s = two(5, 2, fs('P', 'S', 1, 'FF'));
    expect(s.byId.get('S')).toMatchObject({ es: 4, ef: 6 });
    expect(s.finish).toBe(6);
    expect(s.byId.get('P')).toMatchObject({ lf: 5, totalFloat: 0 });
  });

  it('SF+5: S must finish five units after P starts', () => {
    const s = two(4, 3, fs('P', 'S', 5, 'SF'));
    expect(s.byId.get('S')).toMatchObject({ es: 2, ef: 5, totalFloat: 0 });
    // P: LS <= LF_S - 5 = 0, so LF = 4 although the project ends at 5
    expect(s.byId.get('P')).toMatchObject({ ls: 0, lf: 4, totalFloat: 0, freeFloat: 0 });
  });

  it('an FF link never pulls a start before the project start', () => {
    const s = two(1, 5, fs('P', 'S', 0, 'FF'));
    expect(s.byId.get('S')).toMatchObject({ es: 0, ef: 5 });
    expect(s.byId.get('P')).toMatchObject({ totalFloat: 4 });
  });

  it('requiredStart follows the four definitions', () => {
    // predecessor ES 10, EF 15; successor duration 4; lag 2
    expect(requiredStart(fs('p', 's', 2, 'FS'), 10, 15, 4)).toBe(17);
    expect(requiredStart(fs('p', 's', 2, 'SS'), 10, 15, 4)).toBe(12);
    expect(requiredStart(fs('p', 's', 2, 'FF'), 10, 15, 4)).toBe(13);
    expect(requiredStart(fs('p', 's', 2, 'SF'), 10, 15, 4)).toBe(8);
  });
});

describe('working calendar with weekend and holiday', () => {
  // Fri 5 Aug 2011 = 40760; Mon 15 Aug 2011 = 40770 marked as a holiday.
  const cal = new WorkCalendar(standardSpec([40770]), 40753);
  const t0 = cal.toOffset(40760 + 8 / 24);

  it('a 1-day FS lag after a Friday finish starts on Tuesday', () => {
    const s = schedule([{ id: 'P', duration: 8 }, { id: 'S', duration: 8 }], [fs('P', 'S', 8)], { start: t0 });
    const p = s.byId.get('P')!;
    const q = s.byId.get('S')!;
    expect(cal.toSerial(p.ef, 'finish')).toBeCloseTo(40760 + 17 / 24, 6); // Fri 17:00
    expect(cal.toSerial(q.es, 'start')).toBeCloseTo(40764 + 8 / 24, 6); // Tue 9 Aug 08:00
  });

  it('a 5-day activity starting Friday 12 Aug skips the weekend and the holiday', () => {
    const start = cal.toOffset(40767 + 8 / 24); // Fri 12 Aug
    const s = schedule([{ id: 'X', duration: 40 }], [], { start });
    // Fri 12 (1), Tue 16 to Thu 18 (2-4), Fri 19 (5)
    expect(cal.toSerial(s.byId.get('X')!.ef, 'finish')).toBeCloseTo(40774 + 17 / 24, 6);
  });
});

describe('bad networks are reported by name and produce no schedule', () => {
  it('names a cycle', () => {
    const l = [fs('A', 'B'), fs('B', 'C'), fs('C', 'A')];
    const a = ['A', 'B', 'C'].map((id) => ({ id, duration: 1 }));
    expect(() => schedule(a, l)).toThrow(ScheduleError);
    expect(() => schedule(a, l)).toThrow('cycle: A -> B -> C -> A');
  });

  it('names a missing predecessor', () => {
    try {
      schedule([{ id: 'A', duration: 1 }], [fs('Z', 'A')]);
      expect.unreachable();
    } catch (e) {
      expect((e as ScheduleError).problems).toEqual(['activity A names missing predecessor Z']);
    }
  });
});

describe('fixed progress and status date', () => {
  it('keeps fixed activities and starts the rest no earlier than the status date', () => {
    const s = schedule(acts, links, { fixed: new Map([['A', { es: 0, ef: 6 }]]), notBefore: 6 });
    expect(s.byId.get('A')).toMatchObject({ es: 0, ef: 6, fixed: true });
    expect(s.byId.get('B')).toMatchObject({ es: 6, ef: 10 });
    expect(s.finish).toBe(20);
  });
});

// Property test on random SYNTHETIC networks with a seeded generator.
function mulberry32(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

describe('property: random acyclic networks', () => {
  const types: LinkType[] = ['FS', 'SS', 'FF', 'SF'];
  for (let seed = 1; seed <= 200; seed++) {
    const rnd = mulberry32(seed);
    const n = 2 + Math.floor(rnd() * 25);
    const a: CpmActivity[] = Array.from({ length: n }, (_, i) => ({ id: `a${i}`, duration: Math.floor(rnd() * 10) }));
    const l: Link[] = [];
    for (let j = 1; j < n; j++)
      for (let i = 0; i < j; i++)
        if (rnd() < 0.2) l.push({ pred: `a${i}`, succ: `a${j}`, type: types[Math.floor(rnd() * 4)], lagH: Math.floor(rnd() * 7) - 3 });

    it(`seed ${seed}: every link holds, floats are non-negative, the driving path has zero float`, () => {
      const s = schedule(a, l);
      for (const x of l) {
        const p = s.byId.get(x.pred)!;
        const q = s.byId.get(x.succ)!;
        expect(q.es).toBeGreaterThanOrEqual(requiredStart(x, p.es, p.ef, q.duration) - 1e-9);
      }
      for (const v of s.byId.values()) {
        expect(v.es).toBeGreaterThanOrEqual(0);
        expect(v.totalFloat).toBeGreaterThanOrEqual(0);
        expect(v.freeFloat).toBeLessThanOrEqual(v.totalFloat + 1e-9);
      }
      const path = drivingPath(s, l);
      expect(path.length).toBeGreaterThan(0);
      for (const id of path) expect(s.byId.get(id)!.totalFloat).toBe(0);
    });
  }
});

describe('start-no-earlier-than dates', () => {
  it('holds an activity back and reduces its float by the same amount', () => {
    const s = schedule(acts, links, { earliest: new Map([['F', 8]]) });
    expect(s.byId.get('F')).toMatchObject({ es: 8, ef: 12, totalFloat: 2 });
    expect(s.finish).toBe(17);
    // the driving path does not pass through F, whose start is set by its date
    expect(drivingPath(s, links)).toEqual(['A', 'B', 'D', 'G', 'H']);
  });
});
