// Builds the data the static page loads: a SQLite file with the extract
// projects replayed (levelled mode), a JSON summary of the full study, and the
// extract projects themselves for the what-if panel, which replays in the page.
//   npm run build:data
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { insertProject } from '../src/db.js';
import type { ExtractFile } from '../src/extract.js';
import { analyze } from '../src/pipeline.js';
import { openDatabase } from '../src/sqlfiles.js';

const OUT = 'web/public/data';
const extract = JSON.parse(readFileSync('data/extract/projects.json', 'utf8')) as ExtractFile;
const study = JSON.parse(readFileSync('data/derived/study.json', 'utf8'));

const db = await openDatabase();
const projects = [];
for (const p of extract.projects) {
  const o = analyze(p, 'levelled', study.thresholdDays);
  if (!o.ok) throw new Error(`${p.code}: ${o.reason}`);
  const a = o.analysis;
  insertProject(db, a.model, a.states, a.reports);
  projects.push({
    code: p.code,
    name: p.name,
    activities: p.activities.length,
    periods: a.reports.map((r) => ({ no: r.index, name: r.name, statusDate: r.statusDate, slipDays: r.slipDays, changed: r.criticalChanged })),
    firstChange: a.reports.find((r, i) => i > 0 && r.criticalChanged && r.entered.some((id) => !a.model.baselineCritical.has(id)))?.index ?? null,
  });
}
mkdirSync(OUT, { recursive: true });
writeFileSync(`${OUT}/slip.sqlite`, db.export());
writeFileSync(`${OUT}/projects.json`, JSON.stringify(extract.projects));

const pick = (m: typeof study.levelled, withProjects: boolean) => ({
  studied: m.studied,
  activitiesStudied: m.activitiesStudied,
  periodsCompared: m.periodsCompared,
  snapshotsScored: m.snapshotsScored,
  pathChangePeriods: m.pathChangePeriods,
  pooled: m.pooled,
  pooledMedianCatchRate: m.pooledMedianCatchRate,
  bestOrTiedBestCatchRate: m.bestOrTiedBestCatchRate,
  recalculatedVsBaseline: m.recalculatedVsBaseline,
  lowFloatThresholdSensitivity: m.lowFloatThresholdSensitivity,
  finalSlipDays: m.finalSlipDays,
  byPathMovement: m.byPathMovement,
  asBuiltGapSensitivity: m.asBuiltGapSensitivity,
  earlyWarning: m.earlyWarning,
  slipWarning: m.slipWarning,
  durationForecast: m.durationForecast,
  bySector: m.bySector,
  byNetworkShape: m.byNetworkShape,
  constructionByShape: m.constructionByShape,
  byLogicCheck: m.byLogicCheck,
  perProject: withProjects ? m.perProject.map(({ slipByPeriod, asBuiltLength, ...p }: Record<string, unknown>) => p) : undefined,
});
writeFileSync(
  `${OUT}/site.json`,
  JSON.stringify({
    source: extract.source,
    retrieved: extract.retrieved,
    thresholdDays: study.thresholdDays,
    inventory: { files: study.inventory.files, read: study.inventory.read, activitiesRead: study.inventory.activitiesRead },
    agreement: study.agreement,
    levelled: pick(study.levelled, true),
    logic: pick(study.logic, false),
    projects,
  }),
);
console.log(`wrote ${OUT}/slip.sqlite, site.json and projects.json for ${projects.length} projects`);
