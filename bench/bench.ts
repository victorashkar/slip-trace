// Timing benchmark. Runs offline on the committed extract (real projects), plus
// SYNTHETIC large random networks to show how CPM scales.
//   npm run bench
import { readFileSync } from 'node:fs';
import { insertProject, query } from '../src/db.js';
import { schedule, type CpmActivity } from '../src/cpm.js';
import type { ExtractFile } from '../src/extract.js';
import { KPIS } from '../src/kpi.js';
import { analyze } from '../src/pipeline.js';
import { buildModel, replayAll } from '../src/replay.js';
import { openDatabase, readSql } from '../src/sqlfiles.js';
import type { Link, LinkType } from '../src/types.js';

const extract = JSON.parse(readFileSync('data/extract/projects.json', 'utf8')) as ExtractFile;
const median = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)];
function time(fn: () => void, reps: number): number[] {
  fn(); // warm-up
  const out: number[] = [];
  for (let i = 0; i < reps; i++) {
    const t = performance.now();
    fn();
    out.push(performance.now() - t);
  }
  return out;
}

const acts = extract.projects.reduce((n, p) => n + p.activities.length, 0);
const periods = extract.projects.reduce((n, p) => n + p.periods.length, 0);
console.log(`node ${process.version}, ${extract.projects.length} real projects, ${acts} activities, ${periods} status periods\n`);

const base = time(() => extract.projects.forEach((p) => buildModel(p)), 50);
console.log(`baseline CPM (all ${extract.projects.length} projects): median ${median(base).toFixed(2)} ms`);

const models = extract.projects.map((p) => buildModel(p));
const rep = time(() => models.forEach((m) => replayAll(m)), 20);
console.log(`replay of all ${periods} status periods: median ${median(rep).toFixed(2)} ms (${((median(rep) / periods) * 1000).toFixed(0)} us per period)`);

const full = time(() => extract.projects.forEach((p) => analyze(p, 'levelled', 5)), 10);
console.log(`full pipeline (model, agreement, replay, slippage, rule study): median ${median(full).toFixed(2)} ms`);

const db = await openDatabase();
const t0 = performance.now();
for (const p of extract.projects) {
  const o = analyze(p, 'levelled', 5);
  if (!o.ok) throw new Error(o.reason);
  insertProject(db, o.analysis.model, o.analysis.states, o.analysis.reports);
}
console.log(`SQLite load (sql.js): ${(performance.now() - t0).toFixed(1)} ms, ${db.export().length} bytes`);

console.log('\nKPI query latency, median over every project and status period:');
for (const file of [...KPIS.map((k) => k.file), 'gantt.sql', 'slippage_table.sql']) {
  const sql = readSql(file);
  const ts: number[] = [];
  for (const p of extract.projects)
    for (const t of p.periods) {
      const s = performance.now();
      query(db, sql, { code: p.code, period: t.index });
      ts.push(performance.now() - s);
    }
  console.log(`  ${file.padEnd(24)} ${median(ts).toFixed(3)} ms (${ts.length} runs)`);
}

// SYNTHETIC scaling check: random acyclic network, each activity linked to 1-3 recent ones
function rng(seed: number) {
  return () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
}
console.log('\nCPM on SYNTHETIC random networks (not project data):');
for (const n of [1000, 10000, 100000]) {
  const r = rng(n);
  const a: CpmActivity[] = Array.from({ length: n }, (_, i) => ({ id: String(i), duration: Math.floor(r() * 40) }));
  const l: Link[] = [];
  const types: LinkType[] = ['FS', 'FS', 'FS', 'SS', 'FF', 'SF'];
  for (let j = 1; j < n; j++)
    for (let k = 0; k < 1 + Math.floor(r() * 3); k++)
      l.push({ pred: String(Math.max(0, j - 1 - Math.floor(r() * 50))), succ: String(j), type: types[Math.floor(r() * types.length)], lagH: Math.floor(r() * 9) - 2 });
  const ts = time(() => schedule(a, l), n >= 100000 ? 3 : 10);
  console.log(`  ${String(n).padStart(6)} activities, ${l.length} links: median ${median(ts).toFixed(1)} ms (${Math.round(n / (median(ts) / 1000)).toLocaleString('en-US')} activities/s)`);
}
