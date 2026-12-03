import type { LinkType } from './types.js';

/** Units in a ProTrack duration or lag, converted to working hours. */
export interface Units {
  hoursPerDay: number;
  hoursPerWeek: number;
}

const PART = /(-?\d+(?:[.,]\d+)?)\s*(weeks?|days?|hours?|w|d|h)?/gi;

/**
 * Parse ProTrack text such as "22d 4h", "1w 2d", "0", "1,5 days" into working
 * hours. Returns null when the text is not a duration.
 */
export function parseDuration(text: unknown, u: Units): number | null {
  if (text === null || text === undefined) return null;
  if (typeof text === 'number') return text === 0 ? 0 : null;
  const s = String(text).trim();
  if (s === '') return null;
  if (!/^[\d\s.,wdhayourseks-]+$/i.test(s)) return null;
  let total = 0;
  let matched = '';
  for (const m of s.matchAll(PART)) {
    const n = Number(m[1].replace(',', '.'));
    const unit = (m[2] ?? '').toLowerCase();
    if (unit === '' && n !== 0) return null; // a bare non-zero number has no unit
    const f = unit.startsWith('w') ? u.hoursPerWeek : unit.startsWith('d') ? u.hoursPerDay : 1;
    total += n * f;
    matched += m[0];
  }
  if (matched.replace(/\s/g, '') !== s.replace(/\s/g, '')) return null;
  return total;
}

export interface ParsedLink {
  pred: string;
  type: LinkType;
  lagH: number;
}

const LINK = /^\s*(\d+)\s*(FS|SS|FF|SF)?\s*(?:([+-])\s*(.+?))?\s*$/i;

/**
 * Parse one predecessor token from the "Predecessors" column, e.g. "12FS",
 * "7SS+2d", "3FS-1w 2d". A bare id ("12") is read as finish-to-start, which is
 * the convention of the tools that wrote these files. Throws with a reason on
 * anything else.
 */
export function parseLinkToken(token: string, u: Units): ParsedLink {
  const m = LINK.exec(token);
  if (!m) throw new Error(`cannot read predecessor "${token}"`);
  const type = (m[2] ?? 'FS').toUpperCase() as LinkType;
  let lagH = 0;
  if (m[3]) {
    const v = parseDuration(m[4], u);
    if (v === null) throw new Error(`cannot read lag "${m[3]}${m[4]}" in "${token}"`);
    lagH = m[3] === '-' ? -v : v;
  }
  return { pred: m[1], type, lagH };
}
