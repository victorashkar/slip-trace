// Builds a small SYNTHETIC workbook in the same sheet layout as the DSLIB Excel
// exports, so the reader can be tested without the real files. The numbers in it
// are made up for the tests; they are not project data.
import * as XLSX from 'xlsx';

export interface FakeActivity {
  id: number;
  name: string;
  wbs: string;
  preds?: string;
  start?: number | null;
  end?: number | null;
  dur?: string | null;
  cost?: number;
  fixedCost?: number;
}

export interface FakeStatus {
  id: number;
  tracking: string;
  actualStart?: number | null;
  actualDur?: string;
  remaining?: string;
  pct?: number;
  ev?: number;
  pv?: number;
  ac?: number;
}

export interface FakePeriod {
  index: number;
  statusDate: number;
  rows: FakeStatus[];
  sheetName?: string;
}

export function fakeWorkbook(opts: {
  project: { name: string; start: number | null; end: number | null };
  activities: FakeActivity[];
  periods?: FakePeriod[];
  holidays?: number[];
  agenda?: boolean;
}): Uint8Array {
  const wb = XLSX.utils.book_new();
  const bs: unknown[][] = [
    ['General', null, null, 'Relations', null, 'Baseline', null, null],
    ['ID', 'Name', 'WBS', 'Predecessors', 'Successors', 'Baseline Start', 'Baseline End', 'Duration', 'Resource Demand', 'Resource Cost', 'Fixed Cost', 'Cost/Hour', 'Variable Cost', 'Total Cost'],
    [0, opts.project.name, '1', null, null, opts.project.start, opts.project.end, '10d', null, null, null, null, null, 0],
    ...opts.activities.map((a) => [a.id, a.name, a.wbs, a.preds ?? null, null, a.start ?? null, a.end ?? null, a.dur ?? null, null, null, a.fixedCost ?? null, null, null, a.cost ?? 0]),
  ];
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(bs), 'Baseline Schedule');

  if (opts.agenda !== false) {
    const ag: unknown[][] = [['Working Hours', null, null, 'Working Days', null, null, 'Holidays (Optional)']];
    const days = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
    for (let h = 0; h < 24; h++) {
      const on = (h >= 8 && h < 12) || (h >= 13 && h < 17);
      ag.push([`${h}:00 - ${h + 1}:00`, on ? 'Yes' : 'No', null, days[h] ?? null, h < 7 ? (h < 5 ? 'Yes' : 'No') : null, null, opts.holidays?.[h] ?? null]);
    }
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(ag), 'Agenda');
  }

  for (const p of opts.periods ?? []) {
    const header = ['ID', 'Name', 'Baseline Start', 'Baseline End', 'Duration', 'Resource Demand', 'Resource Cost', 'Fixed Cost', 'Cost/Hour', 'Variable Cost', 'Total Cost', 'Actual Start', 'Actual Duration', 'PAC', 'PRC', 'Remaining Duration', 'PAC Dev', 'PRC Dev', 'Actual Cost', 'Remaining Cost', 'Percentage Completed', 'Tracking', 'Earned Value (EV)', 'Planned Value (PV)'];
    const sh: unknown[][] = [[null, 'TP Status Date', p.statusDate, null, 'TP Name', `period ${p.index}`], [], ['General'], header];
    sh.push([0, opts.project.name]);
    for (const s of p.rows) {
      const r: unknown[] = new Array(header.length).fill(null);
      r[0] = s.id;
      r[11] = s.actualStart ?? null;
      r[12] = s.actualDur ?? '0';
      r[15] = s.remaining ?? '0';
      r[18] = s.ac ?? 0;
      r[20] = s.pct ?? 0;
      r[21] = s.tracking;
      r[22] = s.ev ?? 0;
      r[23] = s.pv ?? 0;
      sh.push(r);
    }
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(sh), p.sheetName ?? `TP${p.index}`);
  }
  return XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as Uint8Array;
}
