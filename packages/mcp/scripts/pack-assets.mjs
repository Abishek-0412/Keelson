// prepack: copy the built dashboard and the demo data into the package; postpack: remove them again,
// so a stale copy never shadows apps/web/dist while working in the repo.
import { cpSync, existsSync, readdirSync, rmSync, rmdirSync } from 'node:fs';

const here = (p) => new URL(p, import.meta.url);
// npm does not pack a symlinked workspace, so the bundled core is a real copy in this package's node_modules.
const core = here('../node_modules/@throughline/core');
const targets = [here('../web'), here('../demo'), core];

if (process.argv[2] === 'clean') {
  for (const t of targets) rmSync(t, { recursive: true, force: true });
  // Drop the folders the copy created, but only if nothing else lives in them.
  for (const dir of [here('../node_modules/@throughline'), here('../node_modules')]) {
    if (existsSync(dir) && readdirSync(dir).length === 0) rmdirSync(dir);
  }
} else {
  if (!existsSync(here('../../../apps/web/dist/index.html'))) throw new Error('Build the dashboard first: npm run build');
  cpSync(here('../../../apps/web/dist'), here('../web'), { recursive: true });
  cpSync(here('../../../fixtures/harbor-api.json'), here('../demo/harbor-api.json'));
  cpSync(here('../../core/package.json'), new URL('package.json', `${core}/`));
  cpSync(here('../../core/dist'), new URL('dist', `${core}/`), { recursive: true, filter: (f) => !f.endsWith('.map') });
}
