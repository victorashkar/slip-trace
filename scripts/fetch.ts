// Downloads the DSLIB release from the OR&S group's GitHub repository, records
// its checksum and the retrieval date, and unpacks the per-project Excel files
// and the library's analysis sheet (sector, network topology) into data/raw/
// (which is git-ignored: the raw files are not redistributed).
//
//   npm run fetch               # pinned release DSLIB_v3.4
//   npm run fetch -- --tag X    # another release tag
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const REPO = 'MarioVanhoucke/DSLIB-Dynamic-Scheduling-Empirical-Project-Library';
const DEFAULT_TAG = 'DSLIB_v3.4';
const RAW = 'data/raw';

function arg(name: string, dflt: string): string {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 && process.argv[i + 1] ? process.argv[i + 1] : dflt;
}

async function main(): Promise<void> {
  const tag = arg('tag', DEFAULT_TAG);
  const api = `https://api.github.com/repos/${REPO}/releases/tags/${tag}`;
  const rel = (await (await fetch(api, { headers: { accept: 'application/vnd.github+json' } })).json()) as {
    assets?: { name: string; browser_download_url: string }[];
  };
  const asset = rel.assets?.find((a) => a.name.endsWith('.zip'));
  if (!asset) throw new Error(`no zip asset on release ${tag}`);

  mkdirSync(RAW, { recursive: true });
  const zipPath = join(RAW, asset.name);
  console.log(`downloading ${asset.browser_download_url}`);
  const res = await fetch(asset.browser_download_url);
  if (!res.ok) throw new Error(`download failed: HTTP ${res.status}`);
  const buf = Buffer.from(await res.arrayBuffer());
  writeFileSync(zipPath, buf);
  const sha256 = createHash('sha256').update(buf).digest('hex');

  const out = join(RAW, 'unpacked');
  if (existsSync(out)) rmSync(out, { recursive: true });
  execFileSync('unzip', ['-q', '-o', zipPath, '*/Excel/*.xlsx', '*/DSLIB_Analysis_Sheet.xlsx', '-x', '__MACOSX/*', '-d', out]);
  const excelDir = readdirSync(out, { recursive: true, withFileTypes: true })
    .filter((d) => d.isDirectory() && d.name === 'Excel')
    .map((d) => join(d.parentPath, d.name))[0];
  if (!excelDir) throw new Error('no Excel folder in the release zip');
  const files = readdirSync(excelDir).filter((f) => f.endsWith('.xlsx'));
  const analysisSheet = join(excelDir, '..', 'DSLIB_Analysis_Sheet.xlsx');
  if (!existsSync(analysisSheet)) throw new Error('no DSLIB_Analysis_Sheet.xlsx next to the Excel folder');

  const manifest = {
    source: `https://github.com/${REPO}/releases/tag/${tag}`,
    asset: asset.browser_download_url,
    sha256,
    bytes: buf.length,
    retrieved: new Date().toISOString().slice(0, 10),
    excelDir,
    analysisSheet,
    files: files.length,
  };
  writeFileSync(join(RAW, 'MANIFEST.json'), JSON.stringify(manifest, null, 2) + '\n');
  console.log(manifest);
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
