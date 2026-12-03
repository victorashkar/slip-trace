import { describe, expect, it } from 'vitest';
import { schedule } from '../src/cpm.js';
import { insertProject, query } from '../src/db.js';
import { explainFinish } from '../src/explain.js';
import { buildModel, replayAll } from '../src/replay.js';
import { slippageReport } from '../src/slippage.js';
import { openDatabase, readSql } from '../src/sqlfiles.js';
import type { Link } from '../src/types.js';
import { handProject } from './helpers/handproject.js';

const link = (pred: string, succ: string, type: Link['type'], lagH = 0): Link => ({ pred, succ, type, lagH });

describe('what set each early start (forward pass)', () => {
  it('names the link that pushed the start furthest', () => {
    // P 0-5; Q 0-2; S (3 h) after P FS and after Q SS+1: P wins at 5
    const s = schedule(
      [{ id: 'P', duration: 5 }, { id: 'Q', duration: 2 }, { id: 'S', duration: 3 }],
      [link('P', 'S', 'FS'), link('Q', 'S', 'SS', 1)],
    );
    expect(s.byId.get('S')!.drivenBy).toEqual({ kind: 'link', link: link('P', 'S', 'FS') });
    expect(s.byId.get('P')!.drivenBy).toEqual({ kind: 'projectStart' });
  });

  it('prefers a link over a "not earlier than" date at the same time, and the date when it is later', () => {
    const acts = [{ id: 'P', duration: 4 }, { id: 'S', duration: 2 }];
    const tie = schedule(acts, [link('P', 'S', 'FS')], { earliest: new Map([['S', 4]]) });
    expect(tie.byId.get('S')!.drivenBy.kind).toBe('link');
    const held = schedule(acts, [link('P', 'S', 'FS')], { earliest: new Map([['S', 6]]) });
    expect(held.byId.get('S')).toMatchObject({ es: 6, drivenBy: { kind: 'earliest' } });
  });

  it('blames the status date when nothing else is later, and actual dates for fixed work', () => {
    const s = schedule([{ id: 'P', duration: 4 }, { id: 'S', duration: 2 }], [link('P', 'S', 'FS')], { notBefore: 10, fixed: new Map([['P', { es: 0, ef: 6 }]]) });
    expect(s.byId.get('P')!.drivenBy).toEqual({ kind: 'actual' });
    expect(s.byId.get('S')).toMatchObject({ es: 10, drivenBy: { kind: 'statusDate' } });
  });
});

describe('driving path explained on the hand project (synthetic)', () => {
  const model = buildModel(handProject());
  const states = replayAll(model);

  it('period 1 (end of day 5): A-B-D-G-H, B in progress with 2 days left', () => {
    expect(explainFinish(model, states[0]).map((d) => [d.id, d.reason])).toEqual([
      ['A', 'Finished: actual dates (started 2011-08-08).'],
      ['B', 'In progress since 2011-08-11; finishes after the 2 working days reported as remaining.'],
      ['D', 'Starts when B finishes (finish-to-start).'],
      ['G', 'Starts when D finishes (finish-to-start).'],
      ['H', 'Starts when G finishes (finish-to-start).'],
    ]);
  });

  it('period 3 (end of day 12): F was not started, so the status date drives F and F drives H', () => {
    expect(explainFinish(model, states[2]).map((d) => [d.id, d.driver.kind, d.reason])).toEqual([
      ['F', 'statusDate', 'Not started by the status date 2011-08-23, so it can start no earlier than 2011-08-24.'],
      ['H', 'link', 'Starts when F finishes (finish-to-start).'],
    ]);
  });

  it('is stored in SQLite and read back by sql/driving_path.sql with dates and finish variance', async () => {
    const db = await openDatabase();
    insertProject(db, model, states, slippageReport(model, states));
    const rows = query(db, readSql('driving_path.sql'), { code: 'HAND-01', period: 3 });
    // F: baseline days 5-8, now days 12-15 (Wed 24 Aug to Mon 29 Aug), 7 days late
    // H: baseline days 14-16, now days 16-18 (Tue 30 Aug to Thu 1 Sep), 2 days late
    expect(rows.map((r) => [r.seq, r.id, r.start, r.finish, r.finish_var])).toEqual([
      [1, 'F', '2011-08-24', '2011-08-29', 7],
      [2, 'H', '2011-08-30', '2011-09-01', 2],
    ]);
  });
});

describe('lags and leads in the wording', () => {
  // Period 3 of the hand project with the F -> H link replaced. F runs days 12-15,
  // G days 12-13, so G alone would let H (3 days) start on day 14.
  const hWith = (l: Link) => {
    const p = handProject();
    p.links = p.links.map((x) => (x.pred === 'F' && x.succ === 'H' ? l : x));
    const model = buildModel(p);
    return explainFinish(model, replayAll(model)[2]).find((d) => d.id === 'H')!.reason;
  };

  it('SS + 3 days: H starts on day 15, set by F', () => {
    expect(hWith(link('F', 'H', 'SS', 24))).toBe('Starts when F starts + 3 d lag (start-to-start).');
  });
  it('FS with a 1-day lead: day 16 - 1 = 15, still later than G', () => {
    expect(hWith(link('F', 'H', 'FS', -8))).toBe('Starts when F finishes - 1 d lead (finish-to-start).');
  });
  it('FF + 2 days: H must finish by day 18, so it starts on day 15', () => {
    expect(hWith(link('F', 'H', 'FF', 16))).toBe('Cannot finish before F finishes + 2 d lag (finish-to-finish).');
  });
  it('FF + 1 day ties with G on day 14; F finishes later (day 16 against 14), so F is named', () => {
    expect(hWith(link('F', 'H', 'FF', 8))).toBe('Cannot finish before F finishes + 1 d lag (finish-to-finish).');
  });
});
