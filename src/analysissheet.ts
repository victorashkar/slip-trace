// Reads the DSLIB analysis sheet (DSLIB_Analysis_Sheet.xlsx, sheet "DSLIB"),
// which describes every project in the library: its sector and network
// topology indicators. Only two columns are used here:
// - Sector, e.g. "Construction (commercial building)";
// - SP, the serial/parallel indicator of the network (Vanhoucke et al.): 1 for
//   a single chain of activities, near 0 when almost everything runs in
//   parallel.
import * as XLSX from 'xlsx';

export interface ProjectFacts {
  sector: string;
  /** Serial/parallel indicator, 0..1; null when the sheet gives none. */
  sp: number | null;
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
  const [sector, sp] = [col('Sector'), col('SP')];
  const out = new Map<string, ProjectFacts>();
  for (const r of rows.slice(h + 1)) {
    if (typeof r[0] !== 'string' || !/^C\d{4}-\d{2}$/.test(r[0])) continue;
    const v = r[sp];
    out.set(r[0], { sector: String(r[sector] ?? '').trim(), sp: typeof v === 'number' && v >= 0 && v <= 1 ? v : null });
  }
  return out;
}
