import initSqlJs, { type Database } from 'sql.js';
import wasmUrl from 'sql.js/dist/sql-wasm.wasm?url';
import { toCsv } from '../src/csv.js';
import { query, runUserQuery, type Row } from '../src/db.js';
import { KPIS } from '../src/kpi.js';
import { RULES, RULE_LABELS } from '../src/rulestudy.js';
import { isoDate } from '../src/calendar.js';
import { drawGantt, legend } from './gantt.js';
import { reportHtml } from './report.js';
import { resolveSelection } from './selection.js';

const SQL_FILES = import.meta.glob('../sql/*.sql', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;
const sqlText = (file: string) => SQL_FILES[`../sql/${file}`];

interface SitePeriod { no: number; name: string; statusDate: number; slipDays: number; changed: boolean }
interface SiteProject { code: string; name: string; activities: number; periods: SitePeriod[]; firstChange: number | null }
interface Counts { flagged: number; caught: number; truth: number; catchRate: number; falseAlarmRate: number }
interface ModeSummary { studied: number; activitiesStudied: number; periodsCompared: number; snapshotsScored: number; pathChangePeriods: number; pooled: Record<string, Counts>; bestOrTiedBestCatchRate: Record<string, number> }
interface Site { thresholdDays: number; retrieved: string; inventory: { files: number; read: number; activitiesRead: number }; agreement: { activities: number; durationMatches: number; logic: Record<string, number> }; levelled: ModeSummary; logic: ModeSummary; projects: SiteProject[] }

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const esc = (s: unknown) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

function table(rows: Row[], numeric = true): string {
  if (!rows.length) return '<p class="hint">No rows.</p>';
  const cols = Object.keys(rows[0]);
  const isNum = (c: string) => numeric && rows.every((r) => r[c] === null || typeof r[c] === 'number');
  return `<table><thead><tr>${cols.map((c) => `<th class="${isNum(c) ? 'num' : ''}">${esc(c)}</th>`).join('')}</tr></thead><tbody>${rows
    .map((r) => `<tr>${cols.map((c) => `<td class="${isNum(c) ? 'num' : c === 'name' ? 'name' : ''}">${esc(r[c])}</td>`).join('')}</tr>`)
    .join('')}</tbody></table>`;
}

const pct = (x: number) => `${(100 * x).toFixed(1)}%`;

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
  const [SQL, dbBytes, site] = await Promise.all([
    initSqlJs({ locateFile: () => wasmUrl }),
    load('./data/slip.sqlite').then((r) => r.arrayBuffer()),
    load('./data/site.json').then((r) => r.json() as Promise<Site>),
  ]);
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

  const exports: { slip: Row[]; why: Row[] } = { slip: [], why: [] };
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

    openSql(active.file, active.title);
    const url = new URL(location.href);
    url.searchParams.set('project', p.code);
    url.searchParams.set('period', String(period.no));
    history.replaceState(null, '', url);
  }

  function setProject(code: string, periodNo?: number) {
    projSel.value = code;
    const p = current().p;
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
  $('print').onclick = () => window.print();
  const stem = () => `${current().p.code}_period${current().period.no}`;
  $('slip-csv').onclick = () => download(`${stem()}_slippage.csv`, exports.slip);
  $('why-csv').onclick = () => download(`${stem()}_driving_path.csv`, exports.why);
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

  // study summary
  const L = site.levelled;
  const G = site.logic;
  const studyRows = RULES.map((r) => {
    const a = L.pooled[r];
    const b = G.pooled[r];
    return `<tr><td>${RULE_LABELS[r]}${r === 'lowFloat' ? ` (${site.thresholdDays} working days)` : ''}</td><td class="num">${a.caught} / ${a.truth} (${pct(a.catchRate)})</td><td class="num">${a.flagged - a.caught} / ${a.flagged} (${pct(a.falseAlarmRate)})</td><td class="num">${pct(b.catchRate)}</td><td class="num">${pct(b.falseAlarmRate)}</td></tr>`;
  }).join('');
  $('study').innerHTML = `<p class="hint">At every status date, each rule gives a watch list of unfinished activities. It is scored against the as-built driving path traced from the actual dates once the project was finished. Pooled over ${L.snapshotsScored} status snapshots of ${L.studied} real projects (${L.activitiesStudied} activities). The critical path changed from one status date to the next in ${L.pathChangePeriods} of ${L.periodsCompared} cases.</p>
  <table><thead><tr><th>Watch list</th><th class="num">Driving activities caught (levelled baseline)</th><th class="num">Not driving, on the list</th><th class="num">Caught (logic-only CPM)</th><th class="num">Not driving (logic-only)</th></tr></thead><tbody>${studyRows}</tbody></table>
  <p class="hint">Computed by <code>npm run study</code> on DSLIB release data retrieved ${site.retrieved}; ${site.inventory.read} of ${site.inventory.files} workbooks readable. "Levelled" keeps unstarted work no earlier than its stored baseline start; "logic-only" uses classic CPM early dates.</p>`;

  const sel = resolveSelection(site.projects, new URLSearchParams(location.search));
  showNotice(sel.notice);
  setProject(sel.code, sel.periodNo);
}

main().catch((e) => {
  showNotice(`The page could not load its data (${(e as Error).message}). Run "npm run dev" or "npm run build" first: they write web/public/data/.`);
});
