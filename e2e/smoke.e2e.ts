import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { type Browser, type Page, chromium } from 'playwright-core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { openProject } from '../packages/mcp/dist/project.js';
import { type SiteServer, startSiteServer } from '../packages/mcp/dist/site-server.js';
import { type UiServer, startUiServer } from '../packages/mcp/dist/ui-server.js';

const WEB_DIST = fileURLToPath(new URL('../apps/web/dist/', import.meta.url));
let browser: Browser;

beforeAll(async () => {
  browser = await chromium.launch({ executablePath: process.env.CHROME_PATH ?? '/usr/bin/google-chrome' });
});
afterAll(async () => browser?.close());

/** A fresh page that fails the test on any console error or uncaught exception (CSP violations included). */
async function newPage(viewport = { width: 1280, height: 900 }) {
  const context = await browser.newContext({ viewport, acceptDownloads: true });
  const page = await context.newPage();
  const errors: string[] = [];
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  page.on('pageerror', (e) => errors.push(e.message));
  return { page, errors, close: () => context.close() };
}

const column = (page: Page, name: RegExp) => page.getByRole('region', { name });

describe('hosted demo (browser storage, served like static hosting)', () => {
  let site: SiteServer;
  let origin: string;
  beforeAll(async () => {
    const seed = JSON.parse(await readFile(fileURLToPath(new URL('../fixtures/harbor-api.json', import.meta.url)), 'utf8'));
    site = await startSiteServer({ webDir: WEB_DIST, seed, port: 0 });
    origin = site.url.replace(/\/$/, '');
  });
  afterAll(async () => site?.close());

  it('serves the same CSP that the built _headers file declares', async () => {
    const served = (await fetch(`${origin}/`)).headers.get('content-security-policy');
    const declared = /Content-Security-Policy: (.*)/.exec(await readFile(join(WEB_DIST, '_headers'), 'utf8'))?.[1];
    expect(served).toBe(declared);
  });

  it('landing → demo → accept Redis → search "auth" → export, with no console errors', async () => {
    const { page, errors, close } = await newPage();
    await page.goto(`${origin}/`);
    await page.getByRole('link', { name: 'Try the demo' }).click();
    await column(page, /Proposed/)
      .getByText('Use Redis for rate-limit counters')
      .waitFor();
    await page.getByRole('button', { name: 'Accept Use Redis for rate-limit counters' }).click();
    await column(page, /Accepted/)
      .getByText('Use Redis for rate-limit counters')
      .waitFor();

    await page.getByRole('link', { name: 'Search' }).first().click();
    await page.getByRole('searchbox').fill('auth');
    const first = page.getByRole('list', { name: 'Results' }).getByRole('listitem').first();
    await expect.poll(() => first.textContent()).toContain('Use JWT access tokens');

    await page.getByRole('button', { name: 'Export' }).click();
    const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Download JSON' }).click()]);
    const exported = JSON.parse(await readFile((await download.path()) as string, 'utf8'));
    expect(exported.decisions.find((d: { id: string }) => d.id === 'dec_redis_rl').status).toBe('accepted');

    expect(errors).toEqual([]);
    await close();
  });

  it('on a phone, the menu opens the navigation as a popover', async () => {
    const { page, errors, close } = await newPage({ width: 375, height: 740 });
    await page.goto(`${origin}/app/board`);
    const nav = page.getByRole('link', { name: 'Timeline' });
    await expect.poll(() => nav.isVisible()).toBe(false);
    await page.getByRole('button', { name: 'Menu' }).click();
    await expect.poll(() => nav.isVisible()).toBe(true);
    await nav.click();
    await page.getByRole('heading', { name: 'Timeline' }).waitFor();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    expect(errors).toEqual([]);
    await close();
  });
});

describe('throughline ui (local memory file)', () => {
  let ui: UiServer;
  let repo: string;
  beforeAll(async () => {
    repo = await mkdtemp(join(tmpdir(), 'throughline-e2e-'));
    const project = openProject(repo);
    await project.memory.remember('agent', { title: 'Use Fastify for HTTP', body: 'Lower overhead.' });
    ui = await startUiServer({ adapter: project.adapter, webDir: WEB_DIST, port: 0 });
  });
  afterAll(async () => {
    await ui?.close();
    await rm(repo, { recursive: true, force: true });
  });

  it('runs under the strict CSP and writes an approval to the memory file', async () => {
    const { page, errors, close } = await newPage();
    const response = await page.goto(ui.url);
    expect(response?.headers()['content-security-policy']).toContain("script-src 'self' 'sha256-");
    await page.getByText('Local file').waitFor();
    await page.getByRole('button', { name: 'Accept Use Fastify for HTTP' }).click();
    await expect.poll(async () => JSON.parse(await readFile(openProject(repo).file, 'utf8')).decisions[0].status).toBe('accepted');
    expect(errors).toEqual([]);
    await close();
  });
});
