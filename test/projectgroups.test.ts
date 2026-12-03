import * as XLSX from 'xlsx';
import { describe, expect, it } from 'vitest';
import { readAnalysisSheet } from '../src/analysissheet.js';
import { SP_BANDS, median, sectorGroup, spBand, summarizeGroups, type GroupInput } from '../src/projectgroups.js';

describe('sector and network shape', () => {
  it('keeps the sector before the bracket and normalises case', () => {
    expect(sectorGroup('Construction (commercial building)')).toBe('Construction');
    expect(sectorGroup('Event management')).toBe('Event Management');
    expect(sectorGroup('IT')).toBe('IT');
    expect(sectorGroup('')).toBe('Unknown');
  });

  it('puts SP into quarters, boundaries going up', () => {
    expect([0, 0.2499, 0.25, 0.5, 0.74, 0.75, 1, null].map(spBand)).toEqual([SP_BANDS[0], SP_BANDS[0], SP_BANDS[1], SP_BANDS[2], SP_BANDS[2], SP_BANDS[3], SP_BANDS[3], 'unknown']);
  });
});

const rules = (caught: number, truth: number) => ({
  baselineCritical: { flagged: 10, caught, truth },
  currentCritical: { flagged: 10, caught: truth, truth },
  lowFloat: { flagged: 20, caught: truth, truth },
});
const p = (group: string, pathChanges: number, caught: number, truth: number): GroupInput => ({ group, periodsCompared: 10, pathChanges, rules: rules(caught, truth) });

describe('group summaries', () => {
  // A: two projects, path moved in one; B: three, moved in two; C and D: one each -> Other
  const list = [p('A', 0, 4, 4), p('A', 3, 1, 4), p('B', 1, 2, 5), p('B', 2, 2, 5), p('B', 0, 5, 5), p('C', 1, 0, 2), p('D', 0, 2, 2)];
  const out = summarizeGroups(list, 2);

  it('merges groups below the minimum into Other, last; the rest largest first', () => {
    expect(out.map((g) => [g.group, g.projects, g.projectsPathMoved, g.periodsCompared, g.pathChanges])).toEqual([
      ['B', 3, 2, 30, 3],
      ['A', 2, 1, 20, 3],
      ['Other', 2, 1, 20, 1],
    ]);
  });

  it('adds counts: group A baseline list caught 4 + 1 of 4 + 4 driving activities', () => {
    expect(out[1].rules.baselineCritical).toEqual({ flagged: 20, caught: 5, truth: 8 });
    expect(out[2].rules.baselineCritical).toEqual({ flagged: 20, caught: 2, truth: 4 });
  });

  it('gives each project one vote in the median: A 4/4 and 1/4 -> 0.625; B 2/5, 2/5, 5/5 -> 0.4; Other 0/2 and 2/2 -> 0.5', () => {
    expect(out.map((g) => g.medianCatchRate.baselineCritical)).toEqual([0.4, 0.625, 0.5]);
    expect(out.map((g) => g.medianCatchRate.currentCritical)).toEqual([1, 1, 1]);
  });

  it('median of nothing is null', () => {
    expect([median([]), median([3]), median([1, 4]), median([5, 1, 3])]).toEqual([null, 3, 2.5, 3]);
  });

  it('follows a given order', () => {
    expect(summarizeGroups(list, 2, ['A', 'B']).map((g) => g.group)).toEqual(['A', 'B', 'Other']);
  });
});

describe('analysis sheet reader (SYNTHETIC two-project sheet in the DSLIB layout)', () => {
  const sheet = (rows: unknown[][]) => {
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rows), 'DSLIB');
    return new Uint8Array(XLSX.write(wb, { type: 'array', bookType: 'xlsx' }));
  };
  const header = ['Code', 'Project name', 'Sector', '# activities', 'SP'];

  it('reads sector, activity count and SP by column name below the title rows, skipping non-project rows', () => {
    const m = readAnalysisSheet(sheet([['Project database'], [], header, ['C2011-01', 'X', 'Construction (road)', 153, 0.61], ['C2011-02', 'Y', 'IT', 'N/A', 'N/A'], ['Total', null, null, null, null]]));
    expect([...m]).toEqual([
      ['C2011-01', { sector: 'Construction (road)', activities: 153, sp: 0.61 }],
      ['C2011-02', { sector: 'IT', activities: null, sp: null }],
    ]);
  });

  it('says which column is missing', () => {
    expect(() => readAnalysisSheet(sheet([['Code', 'Sector']]))).toThrow('no "SP" column');
    expect(() => readAnalysisSheet(sheet([['Code', 'Sector', 'SP']]))).toThrow('no "# activities" column');
  });
});
