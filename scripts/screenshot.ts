// Takes the README screenshot from the built page with a headless browser.
//   npm run build && npm run screenshot
// Writes docs/screenshot.png (the page), docs/network.png (the network view),
// docs/whatif.png (the what-if panel after one typed change), docs/forecast.png
// (the four finish forecasts) and
// docs/status-report.png (the print view).
// Needs a local Chrome or Chromium; set CHROME_PATH if it is not in the usual place.
import { chromium } from 'playwright-core';
import { preview } from 'vite';
import { chromePath } from './chrome.js';

const chrome = chromePath();
const project = process.argv[2] ?? 'C2013-03';
// the network view needs a project with logic: C2013-03 has 8 links for 55 activities
const networkAt = '?project=C2011-07&period=3';
const server = await preview({ preview: { port: 4173, strictPort: true } });
const browser = await chromium.launch({ executablePath: chrome });
try {
  const page = await browser.newPage({ viewport: { width: 1500, height: 1250 }, deviceScaleFactor: 1 });
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`http://localhost:4173/?project=${project}`);
  await page.waitForSelector('#gantt svg');
  await page.screenshot({ path: 'docs/screenshot.png', fullPage: false });
  console.log(`saved docs/screenshot.png (${project}, ${await page.locator('#period-label').innerText()})`);
  // what if the first activity on the driving path had nothing left to do?
  const first = await page.locator('#why-table tbody tr td:nth-child(2)').first().innerText();
  await page.locator(`input.remaining[data-id="${first}"]`).fill('0');
  await page.click('#whatif-run');
  await page.evaluate(() => {
    const box = document.getElementById('whatif-inputs')!;
    box.style.maxHeight = '150px';
    box.scrollTop = (box.querySelector('input.edited')!.closest('tr') as HTMLElement).offsetTop - 30;
  });
  await page.locator('section.whatif').screenshot({ path: 'docs/whatif.png' });
  console.log(`saved docs/whatif.png (${await page.locator('#whatif-msg').innerText()})`);
  await page.locator('section.forecast').screenshot({ path: 'docs/forecast.png' });
  console.log('saved docs/forecast.png');
  await page.setViewportSize({ width: 800, height: 760 });
  await page.emulateMedia({ media: 'print' });
  await page.locator('#report').screenshot({ path: 'docs/status-report.png' });
  console.log('saved docs/status-report.png (the print view)');
  await page.emulateMedia({ media: 'screen' });
  await page.setViewportSize({ width: 1500, height: 1250 });
  await page.goto(`http://localhost:4173/${networkAt}`);
  await page.waitForSelector('#network svg');
  await page.locator('section.network-wrap').screenshot({ path: 'docs/network.png' });
  console.log(`saved docs/network.png (${networkAt})`);
  if (errors.length) throw new Error(errors.join('\n'));
} finally {
  await browser.close();
  server.httpServer.close();
}
