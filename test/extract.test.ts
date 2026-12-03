import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { ExtractFile } from '../src/extract.js';
import { analyze } from '../src/pipeline.js';

// Real projects from DSLIB (see docs/DATA.md), committed as a small extract.
const extract = JSON.parse(readFileSync('data/extract/projects.json', 'utf8')) as ExtractFile;
const study = JSON.parse(readFileSync('data/derived/study.json', 'utf8'));

describe('committed extract of real DSLIB projects', () => {
  it('holds the six demo projects', () => {
    expect(extract.projects.map((p) => p.code)).toEqual(['C2011-07', 'C2013-03', 'C2014-01', 'C2015-31', 'C2017-06', 'C2019-04']);
  });

  for (const p of extract.projects) {
    it(`${p.code}: schedules, reproduces every stored finish and matches the recorded study`, () => {
      const o = analyze(p, 'levelled', study.thresholdDays);
      if (!o.ok) throw new Error(o.reason);
      const a = o.analysis;
      expect(a.agreement.durationMatches).toBe(p.activities.length);
      const recorded = study.levelled.perProject.find((x: { code: string }) => x.code === p.code);
      expect(a.study!.totals).toEqual(recorded.rules);
      expect(a.reports.map((r) => r.slipDays)).toEqual(recorded.slipByPeriod);
      // no unfinished work starts before its status date or before its predecessors allow
      for (const st of a.states)
        for (const id of st.unfinished) {
          const x = st.schedule.byId.get(id)!;
          if (st.status.get(id)?.status === 'Not Started') expect(x.es).toBeGreaterThanOrEqual(st.statusH - 1e-6);
        }
    });
  }
});
