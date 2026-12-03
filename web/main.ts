import initSqlJs, { type Database } from 'sql.js';
import wasmUrl from 'sql.js/dist/sql-wasm.wasm?url';
import { toCsv } from '../src/csv.js';
import { query, runUserQuery, type Row } from '../src/db.js';
import { KPIS } from '../src/kpi.js';
import { checkAgreement } from '../src/agreement.js';
import { isoDate } from '../src/calendar.js';
import { buildModel, type ProjectModel } from '../src/replay.js';
import type { Project } from '../src/types.js';
import { parseEdits, whatIf } from '../src/whatif.js';
import { drawGantt, legend } from './gantt.js';
import { esc, table } from './html.js';
import { reportHtml } from './report.js';
import { resolveSelection } from './selection.js';
import { mismatchRows, planCheckHtml } from './plancheck.js';
import { changedInputs, comparisonRows, drivingRows, inputsHtml, resultHtml } from './whatif.js';
import { projectRows, projectTableHtml, studyHtml, type StudySite } from './study.js';

const SQL_FILES = import.meta.glob('../sql/*.sql', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;
const sqlText = (file: string) => SQL_FILES[`../sql/${file}`];

interface SitePeriod { no: number; name: string; statusDate: number; slipDays: number; changed: boolean }
interface SiteProject { code: string; name: string; activities: number; periods: SitePeriod[]; firstChange: number | null }
interface Site extends StudySite { projects: SiteProject[] }

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
function download(name: string, rows: Row[]): void {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([toCsv(rows)], { type: 'text/csv' }));
  a.download = name;
  a.click();
  URL.revokeObjectURL(a.href);
}

async function load(url: string): Promise<Response> {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${url}: HTTP ${r.status}`);
  return r;
}

function showNotice(text?: string): void {
  const n = $('notice');
  n.hidden = !text;
  n.textContent = text ?? '';
}

async function main() {
  const [SQL, dbBytes, site, sources] = await Promise.all([
    initSqlJs({ locateFile: () => wasmUrl }),
    load('./data/slip.sqlite').then((r) => r.arrayBuffer()),
    load('./data/site.json').then((r) => r.json() as Promise<Site>),
    load('./data/projects.json').then((r) => r.json() as Promise<Project[]>),
  ]);
  const models = new Map<string, { levelled: ProjectModel; logic: ProjectModel }>();
  const modelsOf = (code: string) => {
    if (!models.has(code)) {
      const project = sources.find((x) => x.code === code)!;
      models.set(code, { levelled: buildModel(project, 'levelled'), logic: buildModel(project, 'logic') });
    }
    return models.get(code)!;
  };
  const db: Database = new SQL.Database(new Uint8Array(dbBytes));

  const projSel = $<HTMLSelectElement>('project');
  const slider = $<HTMLInputElement>('period');
  projSel.innerHTML = site.projects.map((p) => `<option value="${p.code}">${esc(p.code)} ${esc(p.name)} (${p.activities} activities)</option>`).join('');
  legend($('legend'));

  let active = { file: KPIS[0].file, title: KPIS[0].title };
  const current = () => {
    const p = site.projects.find((x) => x.code === projSel.value)!;
    return { p, period: p.periods[Number(slider.value)] };
  };

  function openSql(file: string, title: string) {
    active = { file, title };
    $('sql-title').textContent = `${title}  (sql/${file})`;
    $<HTMLTextAreaElement>('sql').value = sqlText(file);
    runSql();
    document.querySelectorAll('.tile').forEach((t) => t.classList.toggle('active', (t as HTMLElement).dataset.file === file));
  }

  let sqlRows: Row[] = [];
  function runSql() {
    const { p, period } = current();
    const msg = $('sql-msg');
    const t0 = performance.now();
    const res = runUserQuery(db, $<HTMLTextAreaElement>('sql').value, { code: p.code, period: period.no });
    msg.classList.toggle('error', !res.ok);
    sqlRows = res.ok ? res.rows : [];
    if (res.ok) msg.textContent = `${res.rows.length} rows, ${(performance.now() - t0).toFixed(1)} ms, :code = '${p.code}', :period = ${period.no}`;
    else msg.textContent = res.message;
    $('sql-result').innerHTML = res.ok ? table(res.rows) : '';
  }

  const exports: { slip: Row[]; why: Row[]; whatIf: Row[]; whatIfWhy: Row[]; planCheck: Row[] } = { slip: [], why: [], whatIf: [], whatIfWhy: [], planCheck: [] };
  const trackingPeriod = (m: ProjectModel, no: number) => m.project.periods.find((t) => t.index === no)!;

  function whatIfMessage(text: string, error = false) {
    const msg = $('whatif-msg');
    msg.textContent = text;
    msg.classList.toggle('error', error);
  }

  function resetWhatIf() {
    const { p, period } = current();
    const m = modelsOf(p.code).levelled;
    $('whatif-inputs').innerHTML = inputsHtml(m, trackingPeriod(m, period.no));
    $('whatif-result').innerHTML = '';
    exports.whatIf = [];
    exports.whatIfWhy = [];
    whatIfMessage('The boxes show the remaining durations reported in the file at this status date.');
  }

  function runWhatIf() {
    const { p, period } = current();
    const { levelled, logic } = modelsOf(p.code);
    const edits = changedInputs($('whatif-inputs'));
    $('whatif-result').innerHTML = '';
    exports.whatIf = [];
    exports.whatIfWhy = [];
    if (!edits.length) return whatIfMessage('Nothing to recalculate: change at least one remaining duration first.', true);
    const parsed = parseEdits(levelled, trackingPeriod(levelled, period.no), edits);
    if (!parsed.ok) return whatIfMessage(parsed.messages.join(' '), true);
    const byMode: [string, ReturnType<typeof whatIf>][] = [
      ['levelled (plan dates kept)', whatIf(levelled, trackingPeriod(levelled, period.no), parsed.remainingH)],
      ['logic only', whatIf(logic, trackingPeriod(logic, period.no), parsed.remainingH)],
    ];
    exports.whatIf = comparisonRows(byMode);
    exports.whatIfWhy = drivingRows(levelled, byMode[0][1]);
    $('whatif-result').innerHTML = resultHtml(exports.whatIf, exports.whatIfWhy);
    whatIfMessage(`Recalculated with ${edits.map((e) => `${e.id} = ${e.text.trim()} days`).join(', ')}.`);
  }
  function render() {
    const { p, period } = current();
    const args = { code: p.code, period: period.no };
    const late = period.slipDays > 0;
    $('period-label').innerHTML = `${period.no} of ${p.periods.length}: status ${isoDate(period.statusDate)}, forecast slip <b class="${late ? 'late' : ''}">${period.slipDays} working days</b>${period.changed ? ', critical path changed' : ''}`;

    const tiles = KPIS.map((k) => ({ title: k.title, value: k.tile(query(db, sqlText(k.file), args)) }));
    $('kpis').innerHTML = KPIS.map(
      (k, i) => `<button class="tile" data-file="${k.file}"><div class="t">${esc(k.title)}</div><div class="v">${esc(tiles[i].value)}</div><div class="h">${esc(k.help)}</div></button>`,
    ).join('');
    document.querySelectorAll<HTMLElement>('.tile').forEach((t) => (t.onclick = () => openSql(t.dataset.file!, t.querySelector('.t')!.textContent!)));

    drawGantt($('gantt'), query(db, sqlText('gantt.sql'), args), period.statusDate);

    const slip = query(db, sqlText('slippage_table.sql'), args);
    exports.slip = slip;
    $('slip-table').innerHTML = slip.length
      ? `<table><thead><tr><th>ID</th><th>Activity</th><th>Status</th><th class="num">Start var.</th><th class="num">Finish var.</th><th class="num">Moved since last</th><th class="num">Float now</th><th class="num">Float used</th><th>Path</th></tr></thead><tbody>${slip
          .map((r) => {
            const flags = [
              r.critical ? '<span class="flag crit">critical</span>' : '',
              r.critical && !r.bl_critical ? '<span class="flag new">new critical</span>' : '',
              ...String(r.path_change ?? '').split(' ').filter(Boolean).map((c) => `<span class="flag">${c === 'driver' ? 'moved the finish' : c === 'entered' ? 'joined path' : 'left path'}</span>`),
            ].join('');
            return `<tr><td>${esc(r.id)}</td><td class="name">${esc(r.name)}</td><td>${esc(r.status)}</td><td class="num">${r.start_var}</td><td class="num">${r.finish_var}</td><td class="num">${r.moved}</td><td class="num">${r.float_now}</td><td class="num">${r.float_used}</td><td>${flags}</td></tr>`;
          })
          .join('')}</tbody></table>`
      : '<p class="hint">Nothing moved and nothing critical is left.</p>';

    const fin = query(
      db,
      'SELECT forecast_finish_date AS forecast, baseline_finish_date AS baseline FROM period JOIN project USING (code) WHERE code = :code AND period_no = :period',
      args,
    )[0];
    $('why-title').textContent = `Why the forecast finish is ${isoDate(fin.forecast as number)}`;
    exports.why = query(db, sqlText('driving_path.sql'), args);
    $('why-table').innerHTML = table(exports.why);

    const idx = p.periods.indexOf(period);
    $('report').innerHTML = reportHtml({
      code: p.code,
      name: p.name,
      periodNo: period.no,
      periodCount: p.periods.length,
      statusDate: isoDate(period.statusDate),
      baselineFinish: isoDate(fin.baseline as number),
      forecastFinish: isoDate(fin.forecast as number),
      slipDays: period.slipDays,
      previousSlipDays: idx > 0 ? p.periods[idx - 1].slipDays : 0,
      tiles,
      driving: exports.why,
      slip,
    });

    resetWhatIf();
    openSql(active.file, active.title);
    const url = new URL(location.href);
    url.searchParams.set('project', p.code);
    url.searchParams.set('period', String(period.no));
    history.replaceState(null, '', url);
  }

  function drawPlanCheck(code: string) {
    const m = modelsOf(code).levelled;
    const a = checkAgreement(m);
    exports.planCheck = mismatchRows(m, a);
    $('plan-check-title').textContent = `Plan check for ${code}: stored baseline against the network logic`;
    $('plan-check').innerHTML = planCheckHtml(a, exports.planCheck);
  }

  function setProject(code: string, periodNo?: number) {
    projSel.value = code;
    const p = current().p;
    drawPlanCheck(code);
    slider.max = String(p.periods.length - 1);
    const want = periodNo ?? p.firstChange ?? p.periods[0].no;
    slider.value = String(Math.max(0, p.periods.findIndex((x) => x.no === want)));
    render();
  }

  projSel.onchange = () => {
    showNotice();
    setProject(projSel.value);
  };
  slider.oninput = () => {
    showNotice();
    render();
  };
  $('run').onclick = runSql;
  $('whatif-run').onclick = runWhatIf;
  $('whatif-reset').onclick = resetWhatIf;
  $('whatif-inputs').oninput = (e) => {
    const i = e.target as HTMLInputElement;
    i.classList.toggle('edited', i.value.trim() !== i.dataset.reported);
  };
  $('print').onclick = () => window.print();
  const stem = () => `${current().p.code}_period${current().period.no}`;
  $('slip-csv').onclick = () => download(`${stem()}_slippage.csv`, exports.slip);
  $('why-csv').onclick = () => download(`${stem()}_driving_path.csv`, exports.why);
  $('whatif-csv').onclick = () => download(`${stem()}_whatif.csv`, exports.whatIf);
  $('whatif-why-csv').onclick = () => download(`${stem()}_whatif_driving_path.csv`, exports.whatIfWhy);
  $('plan-check-csv').onclick = () => download(`${current().p.code}_plan_check.csv`, exports.planCheck);
  $('sql-csv').onclick = () => download(`${stem()}_${active.file.replace('.sql', '')}.csv`, sqlRows);
  for (const [link, file, title] of [
    ['slip-sql', 'slippage_table.sql', 'Slippage table'],
    ['why-sql', 'driving_path.sql', 'Driving path'],
  ]) {
    $(link).onclick = (e) => {
      e.preventDefault();
      openSql(file, title);
    };
  }

  $('study').innerHTML = studyHtml(site);
  const perProject = site.levelled.perProject ?? [];
  const onlyMoved = $<HTMLInputElement>('only-moved');
  const studyRows = () => projectRows(perProject, onlyMoved.checked);
  const drawProjects = () => ($('study-projects').innerHTML = projectTableHtml(studyRows()));
  onlyMoved.onchange = drawProjects;
  drawProjects();
  $('study-csv').onclick = () => download(`watch_list_study_by_project${onlyMoved.checked ? '_path_moved' : ''}.csv`, studyRows());

  const sel = resolveSelection(site.projects, new URLSearchParams(location.search));
  showNotice(sel.notice);
  setProject(sel.code, sel.periodNo);
}

main().catch((e) => {
  showNotice(`The page could not load its data (${(e as Error).message}). Run "npm run dev" or "npm run build" first: they write web/public/data/.`);
});
