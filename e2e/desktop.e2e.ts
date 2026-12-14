import { execFile } from 'node:child_process';
import { createRequire } from 'node:module';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { type ElectronApplication, _electron } from 'playwright-core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

/** Needs `npm run build`. Runs the real desktop app against a temp home, so no real agent config is touched. */
const APP = fileURLToPath(new URL('../apps/desktop/', import.meta.url));
// The electron package returns its binary's path, downloading it first if npm install did not.
const ELECTRON: string = createRequire(import.meta.url)('electron');
const CLI = fileURLToPath(new URL('../packages/mcp/dist/cli.js', import.meta.url));

describe('desktop app', () => {
  let home: string;
  let project: string;
  let app: ElectronApplication;

  beforeAll(async () => {
    home = await mkdtemp(join(tmpdir(), 'keelson-desktop-home-'));
    project = await mkdtemp(join(tmpdir(), 'keelson-desktop-project-'));
    const inherited = Object.entries(process.env).filter(
      (e): e is [string, string] => e[1] !== undefined && e[0] !== 'ELECTRON_RUN_AS_NODE',
    );
    const env = {
      ...Object.fromEntries(inherited),
      HOME: home,
      XDG_CONFIG_HOME: join(home, '.config'),
      KEELSON_HOME: join(home, '.keelson'),
    };
    app = await _electron.launch({ executablePath: ELECTRON, args: [APP, project], env });
  });
  afterAll(async () => {
    await app?.close();
    await rm(home, { recursive: true, force: true });
    await rm(project, { recursive: true, force: true });
  });

  it('opens the folder given on the command line and shows its board', async () => {
    const page = await app.firstWindow();
    await page.getByRole('button', { name: 'Remember' }).waitFor();
    expect(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.getTitle())).toMatch(
      /^keelson-desktop-project-.* · Keelson$/,
    );
    const memory = JSON.parse(await readFile(join(project, '.keelson', 'memory.json'), 'utf8'));
    expect(memory.schemaVersion).toBe(1);
    const nav = page.getByRole('navigation', { name: 'App' });
    expect(await nav.getByRole('link').allTextContents()).toEqual([
      'Timeline',
      'Board',
      'Architecture',
      'Search',
      'Connect',
      'MCP servers',
      'Skills',
      'Rulewarden',
      'Guide',
    ]);
    expect(await readFile(join(home, '.config', 'Keelson', 'recent-projects.json'), 'utf8')).toContain(project);
  });

  it('keeps anything but the dashboard out of the window', async () => {
    const page = await app.firstWindow();
    const before = page.url();
    // A file: URL is refused and, unlike https:, not handed to the browser, so the test opens nothing.
    await page.evaluate(() => {
      location.href = 'file:///etc/hostname';
    });
    await page.waitForTimeout(300);
    expect(page.url()).toBe(before);
  });

  it('can run the CLI with its own binary, which is what agents launch', async () => {
    const { stdout } = await promisify(execFile)(ELECTRON, [CLI, '--version'], { env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' } });
    expect(stdout.trim()).toBe('0.1.0');
  });
});
