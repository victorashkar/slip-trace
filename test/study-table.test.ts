import { describe, expect, it } from 'vitest';
import { table } from '../web/html.js';
import { projectRows, type StudyProject } from '../web/study.js';

const counts = (flagged: number, caught: number, truth: number) => ({ flagged, caught, truth });
const list: StudyProject[] = [
  { code: 'P1', name: 'moved', sector: 'IT', sp: 0.2, activities: 30, periods: 6, pathChanges: 2, finalSlipDays: 12, rules: { baselineCritical: counts(10, 3, 8), currentCritical: counts(9, 6, 8), lowFloat: counts(14, 7, 8) } },
  { code: 'P2', name: 'steady', sector: 'Construction', sp: 0.8, activities: 12, periods: 3, pathChanges: 0, finalSlipDays: 0, rules: { baselineCritical: counts(4, 3, 3), currentCritical: counts(4, 3, 3), lowFloat: counts(5, 3, 3) } },
  { code: 'P3', name: 'nothing left to catch', sector: 'Other', sp: null, activities: 5, periods: 2, pathChanges: 0, finalSlipDays: -1, rules: { baselineCritical: counts(2, 0, 0), currentCritical: counts(0, 0, 0), lowFloat: counts(1, 0, 0) } },
];

describe('per-project study table', () => {
  it('gives each rule its share of the driving activities caught, in percent to one decimal', () => {
    // P1: 3/8 = 37.5%, 6/8 = 75%, 7/8 = 87.5%; P2: 3/3 = 100% for all three
    expect(projectRows(list, false).map((r) => [r.code, r.driving_to_catch, r.baseline_critical_pct, r.critical_now_pct, r.low_float_pct])).toEqual([
      ['P1', 8, 37.5, 75, 87.5],
      ['P2', 3, 100, 100, 100],
      ['P3', 0, null, null, null],
    ]);
  });

  it('keeps only projects whose path moved when asked', () => {
    expect(projectRows(list, true).map((r) => r.code)).toEqual(['P1']);
  });

  it('right-aligns number columns and escapes text', () => {
    const html = table([{ name: 'A & B', n: 1 }]);
    expect(html).toContain('<th class="num">n</th>');
    expect(html).toContain('<td class="name">A &amp; B</td>');
    expect(table([], { empty: 'Nothing <here>' })).toBe('<p class="hint">Nothing &lt;here&gt;</p>');
  });
});
