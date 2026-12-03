// Reads the project and status period asked for in the page URL
// (?project=C2013-03&period=7) and says plainly when they cannot be used.
export interface PickProject {
  code: string;
  periods: { no: number }[];
  /** Period to open by default: the first one where the path moved to new work. */
  firstChange: number | null;
}

export interface Selection {
  code: string;
  periodNo: number;
  /** Set when the URL asked for something that is not there. */
  notice?: string;
}

export function resolveSelection(projects: PickProject[], params: URLSearchParams): Selection {
  const notices: string[] = [];
  const askedCode = params.get('project')?.trim();
  let p = projects.find((x) => x.code === askedCode);
  if (!p) {
    p = projects[0];
    if (askedCode) notices.push(`There is no project "${askedCode}" on this page (choose one of ${projects.map((x) => x.code).join(', ')}); showing ${p.code}.`);
  }
  const fallback = p.firstChange ?? p.periods[0].no;
  const askedPeriod = params.get('period')?.trim();
  if (!askedPeriod) return { code: p.code, periodNo: fallback, notice: notices[0] };
  const n = Number(askedPeriod);
  if (Number.isInteger(n) && p.periods.some((x) => x.no === n)) return { code: p.code, periodNo: n, notice: notices[0] };
  const nos = p.periods.map((x) => x.no);
  notices.push(`Project ${p.code} has status periods ${Math.min(...nos)} to ${Math.max(...nos)}; "${askedPeriod}" is not one of them, so period ${fallback} is shown.`);
  return { code: p.code, periodNo: fallback, notice: notices.join(' ') };
}
