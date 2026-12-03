// Reads the DSLIB analysis sheet (DSLIB_Analysis_Sheet.xlsx, sheet "DSLIB"),
// which describes every project in the library: its sector and network
// topology indicators. Three columns are used here:
// - Sector, e.g. "Construction (commercial building)";
// - SP, the serial/parallel indicator of the network (Vanhoucke et al.): 1 for
//   a single chain of activities, near 0 when almost everything runs in
//   parallel;
// - # activities, to explain a difference between that SP and the one
//   computed from the workbook (src/topology.ts).
import * as XLSX from 'xlsx';

export interface ProjectFacts {
  sector: string;
  /** Serial/parallel indicator, 0..1; null when the sheet gives none. */
  sp: number | null;
  /** Activity count the authors give; null when the sheet gives none. */
  activities: number | null;
}

export function readAnalysisSheet(data: Uint8Array): Map<string, ProjectFacts> {
  const wb = XLSX.read(data);
  const ws = wb.Sheets['DSLIB'];
  if (!ws) throw new Error('analysis sheet has no "DSLIB" sheet');
  const rows = XLSX.utils.sheet_to_json<unknown[]>(ws, { header: 1, raw: true, defval: null });
  const h = rows.findIndex((r) => r[0] === 'Code');
  const col = (name: string) => {
    const i = h < 0 ? -1 : rows[h].indexOf(name);
    if (i < 0) throw new Error(`analysis sheet has no "${name}" column`);
    return i;
  };
  const [sector, sp, count] = [col('Sector'), col('SP'), col('# activities')];
  const out = new Map<string, ProjectFacts>();
  for (const r of rows.slice(h + 1)) {
    if (typeof r[0] !== 'string' || !/^C\d{4}-\d{2}$/.test(r[0])) continue;
    const v = r[sp];
    const n = r[count];
    out.set(r[0], {
      sector: String(r[sector] ?? '').trim(),
      sp: typeof v === 'number' && v >= 0 && v <= 1 ? v : null,
      activities: typeof n === 'number' && Number.isInteger(n) && n > 0 ? n : null,
    });
  }
  return out;
}

/** The sheet gives SP to two decimals, mostly cut off rather than rounded (0.429 is shown as 0.42). */
export const SHEET_SP_TOLERANCE = 0.01;

/**
 * Why the SP computed from a workbook differs from the sheet's, or null when
 * they agree to the sheet's two decimals.
 */
export function spDifference(computed: number, activities: number, links: number, facts: ProjectFacts | undefined): string | null {
  if (!facts || facts.sp === null) return 'the sheet gives no SP';
  if (Math.abs(computed - facts.sp) < SHEET_SP_TOLERANCE) return null;
  if (links === 0) return 'the workbook has no links';
  if (facts.activities !== null && facts.activities !== activities) return `activity count differs: sheet ${facts.activities}, workbook ${activities}`;
  return 'same activities, different longest chain';
}
