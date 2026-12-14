/**
 * Prepares what electron-builder packs, in apps/desktop/stage/:
 *   app/      the app itself: main.mjs (the main process, bundled) and a minimal package.json
 *   keelson/  the CLI that agents start (cli.mjs, bundled) and the review board page it serves
 * The dashboard (apps/web/dist) and the icon are copied as resources by electron-builder.yml.
 * Run after `npm run build` at the repo root.
 */
import { copyFile, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { rolldown } from 'rolldown';

const here = (p) => fileURLToPath(new URL(p, import.meta.url));
const STAGE = here('../stage/');

async function bundle(input, file, external = []) {
  const build = await rolldown({ input, platform: 'node', external, logLevel: 'warn' });
  await build.write({ file, format: 'esm', codeSplitting: false });
  await build.close();
}

const pkg = JSON.parse(await readFile(here('../package.json'), 'utf8'));
await rm(STAGE, { recursive: true, force: true });
await mkdir(here('../stage/app'), { recursive: true });
await mkdir(here('../stage/keelson/app'), { recursive: true });

await bundle(here('../dist/main.js'), here('../stage/app/main.mjs'), ['electron']);
// The preload only needs electron, so it is copied as is.
await copyFile(here('../dist/preload.cjs'), here('../stage/app/preload.cjs'));
await bundle(here('../../../packages/mcp/dist/cli.js'), here('../stage/keelson/cli.mjs'));
await copyFile(here('../../../packages/mcp/dist/app/index.html'), here('../stage/keelson/app/index.html'));

const appPkg = {
  name: 'keelson',
  productName: pkg.productName,
  version: pkg.version,
  description: pkg.description,
  author: pkg.author,
  homepage: pkg.homepage,
  license: pkg.license,
  // Linux matches the window to its .desktop entry (dock icon) by this name.
  desktopName: 'keelson.desktop',
  type: 'module',
  main: 'main.mjs',
};
await writeFile(here('../stage/app/package.json'), `${JSON.stringify(appPkg, null, 2)}\n`);
process.stdout.write(`Staged Keelson ${pkg.version} in ${STAGE}\n`);
