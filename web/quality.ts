// The schedule quality table: DCMA-style checks of the baseline network and of
// progress at the selected status date (src/schedulequality.ts).
import type { Row } from '../src/db.js';
import type { QualityCheck } from '../src/schedulequality.js';
import { pct, table } from './html.js';

const INDEX = new Set(['BEI (baseline execution index)', 'CPLI (critical path length index)']);

export function qualityRows(checks: QualityCheck[]): Row[] {
  return checks.map((c) => ({
    check: c.name,
    counts: c.counts,
    count: c.count,
    of: c.of,
    value: c.value === null ? 'n/a' : INDEX.has(c.name) ? c.value.toFixed(2) : pct(c.value),
    threshold: c.threshold,
    result: c.pass === null ? 'nothing to check' : c.pass ? 'pass' : 'FAIL',
  }));
}

export function qualityHtml(rows: Row[]): string {
  return table(rows, {
    cols: [
      ['check', 'Check'],
      ['counts', 'What is counted'],
      ['count', 'Count'],
      ['of', 'Of'],
      ['value', 'Share or index'],
      ['threshold', 'Threshold'],
      ['result', 'Result'],
    ],
  });
}
