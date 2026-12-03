// Rows to CSV (RFC 4180): comma-separated, CRLF line ends, fields with a comma,
// quote or line break wrapped in double quotes, inner quotes doubled.
import type { Row } from './db.js';

function field(v: unknown): string {
  const s = v === null || v === undefined ? '' : String(v);
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function toCsv(rows: Row[]): string {
  if (!rows.length) return '';
  const cols = Object.keys(rows[0]);
  return [cols, ...rows.map((r) => cols.map((c) => r[c]))].map((line) => line.map(field).join(',')).join('\r\n') + '\r\n';
}
