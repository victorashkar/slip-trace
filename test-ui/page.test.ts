// Drives the built page in headless Chrome and checks it against the same
// queries run in Node on a database built here from the committed extract.
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { chromium, type Browser, type Page } from 'playwright-core';
import { preview, type PreviewServer } from 'vite';
import type { Database } from 'sql.js';
import { insertProject, query } from '../src/db.js';
import type { ExtractFile } from '../src/extract.js';
import { KPIS } from '../src/kpi.js';
import { analyze } from '../src/pipeline.js';
import { openDatabase, readSql } from '../src/sqlfiles.js';
import { chromePath } from '../scripts/chrome.js';
import { checkAgreement } from '../src/agreement.js';
import { buildModel, replay } from '../src/replay.js';
import { baselineChecks, statusChecks } from '../src/schedulequality.js';
import { serialOfIsoDate, whatIf } from '../src/whatif.js';
import { forecastPanel } from '../web/forecast.js';

const PORT = 4179;
let server: PreviewServer;
let browser: Browser;
let page: Page;
let node: Database;
const errors: string[] = [];
const extract = JSON.parse(readFileSync('data/extract/projects.json', 'utf8')) as ExtractFile;

beforeAll(async () => {
  node = await openDatabase();
  const threshold = JSON.parse(readFileSync('data/derived/study.json', 'utf8')).thresholdDays;
  for (const p of extract.projects) {
    const o = analyze(p, 'levelled', threshold);
    if (!o.ok) throw new Error(o.reason);
    insertProject(node, o.analysis.model, o.analysis.states, o.analysis.reports);
  }
  server = await preview({ preview: { port: PORT, strictPort: true } });
  browser = await chromium.launch({ executablePath: chromePath() });
  page = await browser.newPage({ viewport: { width: 1400, height: 1000 }, acceptDownloads: true });
  page.on('pageerror', (e) => errors.push(e.message));
});

afterAll(async () => {
  await browser?.close();
  server?.httpServer.close();
});

const open = async (q: string) => {
  await page.goto(`http://localhost:${PORT}/${q}`);
  await page.waitForSelector('#gantt svg');
};

describe('the built page in a browser', () => {
  it('shows the same KPI tiles as the Node queries, for every project at its first, middle and last period', async () => {
    for (const p of extract.projects) {
      const nos = p.periods.map((x) => x.index);
      for (const period of [...new Set([nos[0], nos[Math.floor(nos.length / 2)], nos[nos.length - 1]])]) {
        await open(`?project=${p.code}&period=${period}`);
        const shown = await page.locator('.tile .v').allInnerTexts();
        expect(shown, `${p.code} period ${period}`).toEqual(KPIS.map((k) => k.tile(query(node, readSql(k.file), { code: p.code, period }))));
      }
    }
  });

  it('runs each KPI in the SQL panel with the same row count as Node', async () => {
    await open('?project=C2013-03&period=7');
    for (const k of KPIS) {
      await page.click(`.tile[data-file="${k.file}"]`);
      const n = query(node, readSql(k.file), { code: 'C2013-03', period: 7 }).length;
      await expect.poll(() => page.locator('#sql-msg').innerText()).toMatch(new RegExp(`^${n} rows,`));
    }
  });

  it('explains the finish at the path change on C2013-03: activity 753, held by the status date', async () => {
    await open('?project=C2013-03&period=7');
    const expected = query(node, readSql('driving_path.sql'), { code: 'C2013-03', period: 7 });
    expect(expected[0].id).toBe('753');
    const cells = await page.locator('#why-table tbody tr').first().locator('td').allInnerTexts();
    expect(cells[1]).toBe('753');
    expect(cells[cells.length - 1]).toBe(expected[0].reason);
  });

  it('draws the same driving path in the network view, with 753 marked as new to the path', async () => {
    await open('?project=C2013-03&period=7');
    const expected = query(node, readSql('driving_path.sql'), { code: 'C2013-03', period: 7 }).map((r) => String(r.id));
    const drawn = await page.locator('#network .node.path').evaluateAll((gs) => gs.map((g) => g.getAttribute('data-id')));
    expect(drawn).toEqual(expected.slice(0, 15));
    expect(await page.locator('#network .node.new[data-id="753"]').count()).toBe(1);
    expect(await page.locator('#network .link.driving').count()).toBe(drawn.length - 1);
  });

  it('shows the schedule quality checks with the counts computed in Node, and C2013-03 failing logic', async () => {
    await open('?project=C2013-03&period=7');
    const p = extract.projects.find((x) => x.code === 'C2013-03')!;
    const m = buildModel(p, 'levelled');
    const checks = [...baselineChecks(m), ...statusChecks(m, replay(m, p.periods.find((t) => t.index === 7)!))];
    const rows = await page.locator('#quality tbody tr').evaluateAll((trs) => trs.map((tr) => [...tr.querySelectorAll('td')].map((td) => td.textContent)));
    expect(rows.map((r) => [r[0], Number(r[2]), Number(r[3])])).toEqual(checks.map((c) => [c.name, c.count, c.of]));
    expect(rows[0][6]).toBe('FAIL');
  });

  it('exports the slippage table as CSV with the same rows as the query', async () => {
    await open('?project=C2013-03&period=7');
    const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#slip-csv')]);
    expect(dl.suggestedFilename()).toBe('C2013-03_period7_slippage.csv');
    const text = readFileSync(await dl.path(), 'utf8');
    const lines = text.trimEnd().split('\r\n');
    const rows = query(node, readSql('slippage_table.sql'), { code: 'C2013-03', period: 7 });
    expect(lines[0]).toBe(Object.keys(rows[0]).join(','));
    expect(lines.length - 1).toBe(rows.length);
  });

  it('says what is wrong with a bad project or period in the URL and still shows a project', async () => {
    await open('?project=NOPE&period=99');
    const notice = await page.locator('#notice').innerText();
    expect(notice).toContain('There is no project "NOPE"');
    expect(notice).toContain('"99" is not one of them');
    expect(await page.locator('#project').inputValue()).toBe(extract.projects[0].code);
  });

  it('answers empty or broken SQL with a message, and a DELETE does not change the page', async () => {
    await open('?project=C2013-03&period=7');
    const before = await page.locator('.tile .v').allInnerTexts();
    const run = async (sql: string) => {
      await page.fill('#sql', sql);
      await page.click('#run');
      return page.locator('#sql-msg').innerText();
    };
    expect(await run('  ')).toMatch(/^Write a query first/);
    expect(await run('SELECT * FROM nosuch')).toBe('SQLite: no such table: nosuch');
    expect(await run('DELETE FROM activity_period')).toMatch(/^0 rows/);
    // move away and back (slider position 6 is period 7) so the tiles are queried again
    await page.locator('#period').fill('5');
    await page.locator('#period').fill('6');
    expect(await page.locator('#period-label').innerText()).toMatch(/^7 of /);
    expect(await page.locator('.tile .v').allInnerTexts()).toEqual(before);
  });

  it('prints a one-page status report instead of the dashboard', async () => {
    await open('?project=C2013-03&period=7');
    await page.emulateMedia({ media: 'print' });
    try {
      expect(await page.locator('main').isVisible()).toBe(false);
      expect(await page.locator('#report h1').innerText()).toMatch(/^Status report: C2013-03/);
      expect(await page.locator('#report .headline').innerText()).toMatch(/^Forecast finish \d{4}-\d{2}-\d{2}, 15 working days later than the baseline finish/);
      const pdf = await page.pdf({ format: 'A4' });
      expect(pdf.toString('latin1').match(/\/Type\s*\/Page[^s]/g)?.length).toBe(1);
    } finally {
      await page.emulateMedia({ media: 'screen' });
    }
  });

  it('lists the studied projects and filters to those where the path moved', async () => {
    await open('');
    const study = JSON.parse(readFileSync('data/derived/study.json', 'utf8')).levelled;
    expect(await page.locator('#study-projects tbody tr').count()).toBe(study.studied);
    await page.check('#only-moved');
    expect(await page.locator('#study-projects tbody tr').count()).toBe(study.byPathMovement.moved.projects);
    const shape = page.locator('#study table').filter({ hasText: 'Network shape' }).filter({ hasNotText: 'construction only' }).locator('tbody tr td:first-child');
    expect(await shape.allInnerTexts()).toEqual(study.byNetworkShape.map((g: { group: string }) => g.group));
  });

  it('recalculates a typed remaining duration in both modes with the same numbers as Node', async () => {
    await open('?project=C2013-03&period=7');
    const box = page.locator('input.remaining[data-id="753"]');
    expect(await box.inputValue()).toBe('253');
    await box.fill('0');
    await page.click('#whatif-run');
    const cells = async (n: number) => page.locator('#whatif-result table').first().locator('tbody tr').nth(n).locator('td').allInnerTexts();
    const p = extract.projects.find((x) => x.code === 'C2013-03')!;
    const t = p.periods.find((x) => x.index === 7)!;
    for (const [n, mode] of [[0, 'levelled'], [1, 'logic']] as const) {
      const m = buildModel(p, mode);
      const w = whatIf(m, t, { remainingH: new Map([['753', 0]]), startNotBefore: new Map() });
      const row = await cells(n);
      expect(row.slice(3), mode).toEqual([String(w.changeDays), String(w.slipAfterDays), w.entered.join(', ') || '-', w.left.join(', ') || '-']);
    }
    // removing all 253 days of 753 gains only 3 days: 754 takes over the path
    expect((await cells(0)).slice(3)).toEqual(['-3', '12', '754', '753']);
    const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#whatif-csv')]);
    expect(dl.suggestedFilename()).toBe('C2013-03_period7_whatif.csv');
    expect(readFileSync(await dl.path(), 'utf8').trimEnd().split('\r\n')).toHaveLength(3);
  });

  it('moves the finish by the delay when the driving activity cannot start before a later date', async () => {
    await open('?project=C2013-03&period=7');
    // status date Thu 30 Nov 2006; 753 would start Fri 1 Dec. Not before Mon 11 Dec is 6 working days later
    await page.locator('input.start-date[data-id="753"]').fill('2006-12-11');
    await page.click('#whatif-run');
    expect(await page.locator('#whatif-msg').innerText()).toBe('Recalculated with 753 not before 2006-12-11.');
    const p = extract.projects.find((x) => x.code === 'C2013-03')!;
    const m = buildModel(p, 'levelled');
    const w = whatIf(m, p.periods.find((x) => x.index === 7)!, { remainingH: new Map(), startNotBefore: new Map([['753', serialOfIsoDate('2006-12-11')!]]) });
    const row = await page.locator('#whatif-result table').first().locator('tbody tr').first().locator('td').allInnerTexts();
    expect(row[3]).toBe(String(w.changeDays));
    expect(row[3]).toBe('6');
    expect(await page.locator('#whatif-result table').nth(1).locator('tbody tr').first().locator('td').last().innerText()).toBe('Cannot start before 2006-12-11, the date entered in the what-if.');
  });

  it('names the activity when a typed remaining duration is empty or not a number, and says when nothing changed', async () => {
    await open('?project=C2013-03&period=7');
    await page.click('#whatif-run');
    expect(await page.locator('#whatif-msg').innerText()).toMatch(/^Nothing to recalculate/);
    await page.locator('input.remaining[data-id="753"]').fill('');
    await page.locator('input.remaining[data-id="754"]').fill('-2');
    await page.click('#whatif-run');
    const msg = await page.locator('#whatif-msg').innerText();
    expect(msg).toContain('Remaining duration of activity 753 is empty');
    expect(msg).toContain('Remaining duration of activity 754 is "-2"');
    await page.locator('input.remaining[data-id="753"]').fill('253');
    await page.locator('input.remaining[data-id="754"]').fill('250');
    await page.locator('input.start-date[data-id="753"]').fill('2006-11-30');
    await page.click('#whatif-run');
    expect(await page.locator('#whatif-msg').innerText()).toBe(
      'Start date of activity 753 is 2006-11-30, on or before the status date 2006-11-30: work not started can already start no earlier than the status date.',
    );
    expect(await page.locator('#whatif-result').innerHTML()).toBe('');
  });

  it('lists every stored start that differs from the logic for the selected project, with CSV', async () => {
    await open('?project=C2019-04&period=1');
    const p = extract.projects.find((x) => x.code === 'C2019-04')!;
    const a = checkAgreement(buildModel(p, 'levelled'));
    expect(a.logic['earlier than logic (link not respected)']).toBe(12);
    expect(await page.locator('#plan-check tbody tr').count()).toBe(a.mismatches.length);
    expect(await page.locator('#plan-check p').first().innerText()).toContain('12 start earlier than a link allows');
    const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#plan-check-csv')]);
    expect(dl.suggestedFilename()).toBe('C2019-04_plan_check.csv');
    expect(readFileSync(await dl.path(), 'utf8').trimEnd().split('\r\n')).toHaveLength(a.mismatches.length + 1);
  });

  it('shows the early-warning table with the counts from the study', async () => {
    await open('');
    const w = JSON.parse(readFileSync('data/derived/study.json', 'utf8')).levelled.earlyWarning;
    const rows = page.locator('#study table').filter({ hasText: 'Moves named one date ahead' }).locator('tbody tr');
    expect(await rows.count()).toBe(w.signals.length);
    const s = w.signals.find((x: { signal: string; k: number }) => x.signal === 'eroding' && x.k === 5);
    const cells = await rows.nth(w.signals.indexOf(s)).locator('td').allInnerTexts();
    expect(cells[3]).toBe(`${s.named} / ${s.moves} (${(100 * s.namedRate).toFixed(1)}%)`);
  });

  it('shows the median project beside the pooled catch rates, and the logic-check split', async () => {
    await open('?project=C2013-03&period=7');
    const study = JSON.parse(readFileSync('data/derived/study.json', 'utf8')).levelled;
    const first = await page.locator('#study table').first().locator('tbody tr').first().locator('td').allInnerTexts();
    expect(first[2]).toBe(`${(100 * study.pooledMedianCatchRate.baselineCritical).toFixed(1)}%`);
    expect(await page.locator('#study').innerText()).toContain('logic check passed');
  });

  it('compares the recalculated path with the baseline list project by project', async () => {
    await open('');
    const v = JSON.parse(readFileSync('data/derived/study.json', 'utf8')).levelled.recalculatedVsBaseline;
    const rows = page.locator('#study table').filter({ hasText: 'Largest extra catches' }).locator('tbody tr');
    expect(await rows.count()).toBe(1 + v.byLength.length);
    const all = await rows.first().locator('td').allInnerTexts();
    expect(all.slice(1, 5)).toEqual([v.all.projects, v.all.better, v.all.same, v.all.worse].map(String));
    expect(all[7]).toContain(`${v.all.largest[0].code} +${v.all.largest[0].extraCaught}`);
  });

  it('scores BEI, CPLI and slip growth as warnings of further slip', async () => {
    await open('');
    const w = JSON.parse(readFileSync('data/derived/study.json', 'utf8')).levelled.slipWarning;
    const rows = page.locator('#study table').filter({ hasText: 'Further slips warned of' }).locator('tbody tr');
    expect(await rows.count()).toBe(w.signals.length);
    const bei = await rows.first().locator('td').allInnerTexts();
    expect(bei[0]).toBe('BEI below 0.95');
    expect(bei[3]).toBe(`${w.signals[0].hits} / ${w.signals[0].grew} (${(100 * w.signals[0].recall).toFixed(1)}%)`);
  });

  it('shows the four finish forecasts as computed in Node, and exports them', async () => {
    await open('?project=C2019-04&period=10');
    const m = buildModel(extract.projects.find((p) => p.code === 'C2019-04')!, 'levelled');
    const periods = m.project.periods;
    const want = forecastPanel(m, replay(m, periods.find((t) => t.index === 10)!), replay(m, periods[periods.length - 1])).rows;
    const cells = await page.locator('#forecast tbody tr').evaluateAll((trs) => trs.map((tr) => [...tr.querySelectorAll('td')].slice(0, 3).map((td) => td.textContent)));
    expect(cells).toEqual(want.map((r) => [r.method, r.finish, String(r.duration_days ?? '')]));
    const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#forecast-csv')]);
    expect(dl.suggestedFilename()).toBe('C2019-04_period10_forecast.csv');
    expect(readFileSync(await dl.path(), 'utf8').trimEnd().split('\r\n')).toHaveLength(want.length + 1);
  });

  it('raised no script errors', () => {
    expect(errors).toEqual([]);
  });
});
