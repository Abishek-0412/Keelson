// Captures the screenshots for each page's guide (apps/web/public/help/*.webp).
// Runs the real dashboard, as the desktop app does, over a scratch workspace, then
// outlines what each step asks you to click. Run after `npm run build`:
//   node scripts/help-shots.mjs
import { execFile } from 'node:child_process';
import { chmod, copyFile, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { homedir, hostname, tmpdir, userInfo } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { chromium } from 'playwright-core';
import { openProject } from '../packages/mcp/dist/project.js';
import { startUiServer } from '../packages/mcp/dist/ui-server.js';

const exec = promisify(execFile);
const ROOT = new URL('..', import.meta.url).pathname;
const OUT = join(ROOT, 'apps/web/public/help');
const VIEW = { width: 1180, height: 760 };

/** A workspace with the demo decisions and two git repos; a home with one MCP server and a skills folder. */
async function scratch() {
  const base = await mkdtemp(join(tmpdir(), 'keelson-shots-'));
  const ws = join(base, 'harbor-api');
  const empty = join(base, 'notes');
  const home = { dir: join(base, 'home', '.keelson'), userHome: join(base, 'home') };
  await mkdir(join(ws, '.keelson'), { recursive: true, mode: 0o700 });
  await copyFile(join(ROOT, 'fixtures/harbor-api.json'), join(ws, '.keelson/memory.json'));
  await chmod(join(ws, '.keelson/memory.json'), 0o600);
  for (const repo of ['api', 'web']) {
    await mkdir(join(ws, repo));
    await exec('git', ['init', '-q'], { cwd: join(ws, repo) });
  }
  await mkdir(empty);
  const skills = join(base, 'team-skills');
  for (const [name, text] of [
    ['commit', 'Write commit messages in the team style.'],
    ['review', 'Review a pull request against the checklist.'],
  ]) {
    await mkdir(join(skills, name), { recursive: true });
    await writeFile(join(skills, name, 'SKILL.md'), `---\nname: ${name}\ndescription: ${text}\n---\n\n${text}\n`);
  }
  await mkdir(home.dir, { recursive: true });
  await writeFile(
    join(home.dir, 'servers.json'),
    JSON.stringify({
      version: 1,
      servers: {
        postgres: {
          transport: 'stdio',
          command: 'npx',
          args: ['-y', '@modelcontextprotocol/server-postgres', `\${POSTGRES_URL}`],
          agents: ['claude', 'codex', 'cursor'],
        },
      },
    }),
  );
  await writeFile(join(home.dir, 'skills.json'), JSON.stringify({ version: 1, sources: [skills], agents: ['claude', 'codex', 'cursor'] }));
  return { base, ws, empty, home };
}

const serve = (dir, home) =>
  startUiServer({
    adapter: openProject(dir).adapter,
    webDir: join(ROOT, 'apps/web/dist'),
    port: 0,
    desktop: true,
    projectDir: dir,
    servers: {
      home, // What the desktop app installed from the .deb gives agents (apps/desktop/src/main.ts).
      launcher: { command: '/opt/Keelson/keelson', args: ['/opt/Keelson/resources/keelson/cli.mjs'], env: { ELECTRON_RUN_AS_NODE: '1' } },
      env: {},
    },
  });

/** Outlines each element `pick` returns; scrolls only when the first is off screen. Toasts are hidden. */
async function outline(page, pick) {
  await page.evaluate(`(() => {
    const els = (${pick})().filter(Boolean);
    if (!els.length) throw new Error('nothing to outline');
    for (const t of document.querySelectorAll('[role="status"]')) t.style.visibility = 'hidden';
    const first = els[0].getBoundingClientRect();
    if (first.top < 60 || first.bottom > innerHeight - 10) els[0].scrollIntoView({ block: 'center' });
    for (const el of els) {
      const r = el.getBoundingClientRect();
      const box = document.createElement('div');
      const pad = 5;
      Object.assign(box.style, {
        position: 'fixed', zIndex: 9999, pointerEvents: 'none', borderRadius: '10px',
        top: r.top - pad + 'px', left: r.left - pad + 'px', width: r.width + 2 * pad + 'px', height: r.height + 2 * pad + 'px',
        border: '3px solid #f5a524', boxShadow: '0 0 0 5px rgb(245 165 36 / 0.28)',
      });
      document.body.append(box);
    }
  })()`);
}

/** Shows the scratch folder as an everyday project path, in text and in form fields. */
async function showAs(page, from, to) {
  await page.evaluate(
    ([from, to]) => {
      const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      for (let n = walk.nextNode(); n; n = walk.nextNode()) n.nodeValue = n.nodeValue.replaceAll(from, to);
      for (const e of document.querySelectorAll('input, textarea')) e.value = e.value.replaceAll(from, to);
    },
    [from, to],
  );
}

/** Re-encodes a PNG screenshot as WebP with the browser's own encoder, so no image tool is needed. */
async function toWebp(page, png) {
  const data = await page.evaluate(async (b64) => {
    const img = new Image();
    img.src = `data:image/png;base64,${b64}`;
    await img.decode();
    const canvas = Object.assign(document.createElement('canvas'), { width: img.width, height: img.height });
    canvas.getContext('2d').drawImage(img, 0, 0);
    return canvas.toDataURL('image/webp', 0.8).split(',')[1];
  }, png.toString('base64'));
  return Buffer.from(data, 'base64');
}

const byText = (sel, text) =>
  `document.querySelectorAll('${sel}').values().find((e) => e.textContent.trim().startsWith(${JSON.stringify(text)}))`;

/** Each shot: the page, anything to do first, and what to outline. */
const SHOTS = [
  ['board-1', '/app/board', null, `() => [document.getElementById('col-proposed')?.parentElement]`],
  [
    'board-2',
    '/app/board',
    null,
    `() => [document.querySelector('[aria-label^="Accept "]'), document.querySelector('[aria-label^="Reject "]')]`,
  ],
  ['board-3', '/app/board', null, `() => [${byText('main button', 'Remember')}]`],
  ['timeline-1', '/app/timeline', null, `() => [...document.querySelectorAll('ol[aria-label="Events"] > li')].slice(0, 3)`],
  ['timeline-2', '/app/timeline', null, `() => [...document.querySelectorAll('main select')].map((e) => e.closest('label') ?? e)`],
  ['architecture-1', '/app/architecture', null, `() => [${byText('main button', 'New note')}]`],
  ['architecture-2', '/app/architecture', null, `() => [document.querySelector('h2[id^="sec-"]')?.parentElement]`],
  ['search-1', '/app/search', null, `() => [document.querySelector('main input[type="search"], main input')]`],
  [
    'search-2',
    '/app/search',
    null,
    `() => [document.querySelector('main button[aria-pressed]')?.parentElement, document.querySelector('main input[type="checkbox"]')?.closest('div, fieldset')]`,
  ],
  ['connect-1', '/app/connect', null, `() => [document.querySelector('main fieldset')]`],
  ['connect-2', '/app/connect', null, `() => [document.querySelector('main pre')?.parentElement, ${byText('main button', 'Copy')}]`],
  ['servers-1', '/app/servers', null, `() => [${byText('main button', 'Add server')}, ${byText('main button', 'Import')}]`],
  ['servers-2', '/app/servers', null, `() => [${byText('main li, main article, main tr', 'postgres')}]`],
  ['servers-3', '/app/servers', null, `() => [${byText('main button', 'Review')}]`],
  ['skills-1', '/app/skills', null, `() => [document.querySelector('main input[placeholder]')?.closest('form')]`],
  ['skills-2', '/app/skills', null, `() => [${byText('main li, main tr', 'commit')}, ${byText('main li, main tr', 'review')}]`],
  ['skills-3', '/app/skills', null, `() => [${byText('main button', 'Review')}]`],
  ['rulewarden-1', '/app/rulewarden', 'empty', `() => [${byText('main button', 'Open a project folder')}]`],
  ['rulewarden-2', '/app/rulewarden', null, `() => [document.querySelector('main select')?.closest('div')]`],
  ['rulewarden-3', '/app/rulewarden', null, `() => [${byText('main button', 'Set up Rulewarden')}]`],
  [
    'rulewarden-4',
    '/app/rulewarden',
    'setup',
    `() => [${byText('main button', 'Add a rule')}, [...document.querySelectorAll('[role="switch"]')].at(-1)?.closest('li')]`,
  ],
  ['rulewarden-5', '/app/rulewarden', null, `() => [${byText('main h3, main h2, main p', 'Git hook')}?.parentElement]`],
  ['rulewarden-6', '/app/rulewarden', null, `() => [${byText('main button', 'Add to my agents')}]`],
];

const { base, ws, empty, home } = await scratch();
/** Text that must never appear in a shot: who and where you are, the server token, anything shaped like a secret. */
const PRIVATE = [homedir(), userInfo().username, hostname()];
const SECRET =
  /\b(sk-[A-Za-z0-9_-]{16,}|gh[pousr]_[A-Za-z0-9]{20,}|npm_[A-Za-z0-9]{20,}|AKIA[0-9A-Z]{16}|xox[abp]-[A-Za-z0-9-]{10,}|eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,})|-----BEGIN [A-Z ]*PRIVATE KEY|[\w.+-]+@[\w-]+\.[\w.]+/;
function assertPublic(name, text, token) {
  const hit = [...PRIVATE, token].find((p) => p && text.includes(p)) ?? text.match(SECRET)?.[0];
  if (hit) throw new Error(`${name}: the page shows private text (${hit.slice(0, 4)}…); not saving it`);
}

const main = await serve(ws, home);
const bare = await serve(empty, home);
const browser = await chromium.launch({ channel: 'chrome' });
try {
  const ctx = await browser.newContext({ viewport: VIEW, deviceScaleFactor: 1.5, colorScheme: 'dark', reducedMotion: 'reduce' });
  // The desktop app's preload, so the page shows what the app shows; and every page's steps closed, so shots show the page itself.
  await ctx.addInitScript(() => {
    window.keelsonDesktop = {
      getUpdate: async () => ({ status: 'idle' }),
      installUpdate: async () => {},
      onUpdate: () => () => {},
      openProject: async () => {},
    };
    const titles = ['Board', 'Timeline', 'Architecture', 'Search', 'Connect', 'MCP servers', 'Skills', 'Rulewarden', 'Settings'];
    localStorage.setItem('keelson:steps-closed', JSON.stringify(titles));
  });
  await mkdir(OUT, { recursive: true });
  const only = process.env.ONLY?.split(',');
  for (const [name, path, mode, pick] of SHOTS.filter(([n]) => !only || only.some((o) => n.startsWith(o)))) {
    const page = await ctx.newPage();
    const origin = new URL((mode === 'empty' ? bare : main).url);
    await page.goto(new URL(path, origin).href.replace(/\?.*$/, '') + origin.search + origin.hash);
    await page.waitForLoadState('networkidle');
    await page.waitForTimeout(600);
    if (mode === 'setup') {
      const setup = page.getByRole('button', { name: 'Set up Rulewarden' });
      if (await setup.count()) await setup.click();
      await page.getByRole('switch').first().waitFor();
    }
    await showAs(page, base, '/home/you/projects');
    assertPublic(
      name,
      await page.evaluate(() =>
        [document.body.textContent, ...[...document.querySelectorAll('input, textarea')].map((e) => e.value)].join('\n'),
      ),
      (mode === 'empty' ? bare : main).token,
    );
    try {
      await outline(page, pick);
    } catch (e) {
      await page.screenshot({ path: join(base, `${name}-debug.png`) });
      throw new Error(`${name}: ${e.message}\n${(await page.locator('main').textContent()).slice(0, 800)}`);
    }
    await page.waitForTimeout(150);
    await writeFile(join(OUT, `${name}.webp`), await toWebp(page, await page.screenshot()));
    await page.close();
    console.log(`shot ${name}`);
  }
} finally {
  await browser.close();
  await main.close();
  await bare.close();
  await rm(base, { recursive: true, force: true });
}
