// Finds a local Chrome or Chromium for the headless-browser test and the screenshot.
import { existsSync } from 'node:fs';

const CANDIDATES = [
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome',
  '/usr/bin/google-chrome-stable',
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
];

export function chromePath(): string {
  const found = [process.env.CHROME_PATH, ...CANDIDATES].find((p) => p && existsSync(p));
  if (!found) throw new Error(`No Chrome found; set CHROME_PATH (looked in ${CANDIDATES.join(', ')})`);
  return found;
}
