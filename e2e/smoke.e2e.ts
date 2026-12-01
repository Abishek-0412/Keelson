import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { type Browser, type Page, chromium } from 'playwright-core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { openProject } from '../packages/mcp/dist/project.js';
import { type SiteServer, startSiteServer } from '../packages/mcp/dist/site-server.js';
import { type UiServer, startUiServer } from '../packages/mcp/dist/ui-server.js';

const WEB_DIST = fileURLToPath(new URL('../apps/web/dist/', import.meta.url));
/** Screenshots for a human look; written outside the repo. */
const SHOTS = (name: string) => join(process.env.SHOT_DIR ?? tmpdir(), name);
let browser: Browser;

beforeAll(async () => {
  browser = await chromium.launch({ executablePath: process.env.CHROME_PATH ?? '/usr/bin/google-chrome' });
});
afterAll(async () => browser?.close());

/** A fresh page that fails the test on any console error or uncaught exception (CSP violations included). */
async function newPage(viewport = { width: 1280, height: 900 }, colorScheme: 'light' | 'dark' = 'light') {
  const context = await browser.newContext({ viewport, acceptDownloads: true, colorScheme });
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

  it('guide page: renders under the CSP, tracks the section in view, and fits a phone', async () => {
    const { page, errors, close } = await newPage();
    await page.goto(`${origin}/guide`);
    await page.getByRole('heading', { level: 1, name: 'How to run Throughline' }).waitFor();
    const toc = page.getByRole('navigation', { name: 'On this page' });
    await toc.getByRole('link', { name: 'Troubleshooting' }).click();
    await expect.poll(() => toc.getByRole('link', { name: 'Troubleshooting' }).getAttribute('aria-current')).toBe('true');
    expect(await toc.locator('[aria-current="true"]').count()).toBe(1);
    expect(errors).toEqual([]);
    await page.screenshot({ path: SHOTS('guide-desktop.png') });

    await page.setViewportSize({ width: 375, height: 740 });
    await page.goto(`${origin}/guide#connect-your-agents`);
    await page.getByRole('heading', { level: 2, name: 'Connect your agents' }).waitFor();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await page.locator('summary', { hasText: 'On this page' }).click();
    await page.getByRole('navigation', { name: 'On this page (compact)' }).getByRole('link', { name: 'Install' }).waitFor();
    await page.screenshot({ path: SHOTS('guide-phone.png') });
    expect(errors).toEqual([]);
    await close();
  });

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

describe('review board MCP App (in a host iframe)', () => {
  it('renders proposals as text, and Accept records a human review in memory', async () => {
    const { Client } = await import('@modelcontextprotocol/sdk/client/index.js');
    const { InMemoryTransport } = await import('@modelcontextprotocol/sdk/inMemory.js');
    const { InMemoryAdapter, Memory } = await import('../packages/core/dist/index.js');
    const { createServer } = await import('../packages/mcp/dist/server.js');
    const seed = JSON.parse(await readFile(fileURLToPath(new URL('../fixtures/harbor-api.json', import.meta.url)), 'utf8'));
    const memory = new Memory(new InMemoryAdapter(seed));
    const hostile = await memory.remember('agent', {
      title: '<img src=x onerror="window.pwned=1">',
      body: '<script>window.pwned=2</script>',
    });

    // A host: an MCP client that advertises MCP Apps support, connected to the real server.
    const server = createServer(memory);
    const client = new Client(
      { name: 'e2e-host', version: '0' },
      { capabilities: { extensions: { 'io.modelcontextprotocol/ui': { mimeTypes: ['text/html;profile=mcp-app'] } } } as never },
    );
    const [a, b] = InMemoryTransport.createLinkedPair();
    await Promise.all([server.connect(a), client.connect(b)]);
    const tool = (await client.listTools()).tools.find((t) => t.name === 'open_board');
    const uri = (tool?._meta?.ui as { resourceUri?: string } | undefined)?.resourceUri ?? '';
    expect(uri).toBe('ui://throughline/board');
    const html = (await client.readResource({ uri })).contents[0] as { text: string };
    const opened = await client.callTool({ name: 'open_board', arguments: {} });

    const { page, errors, close } = await newPage();
    // Host side of the MCP Apps postMessage protocol, answered from Node.
    await page.exposeFunction('hostHandle', async (msg: { id?: number; method: string; params?: Record<string, unknown> }) => {
      if (msg.method === 'ui/initialize') {
        return {
          result: {
            protocolVersion: msg.params?.protocolVersion,
            hostInfo: { name: 'e2e', version: '0' },
            hostCapabilities: { serverTools: {} },
            hostContext: {},
          },
        };
      }
      if (msg.method === 'ui/notifications/initialized') return { notify: { method: 'ui/notifications/tool-result', params: opened } };
      if (msg.method === 'tools/call') return { result: await client.callTool(msg.params as never) };
      return msg.id === undefined ? {} : { error: { code: -32601, message: 'Not supported' } };
    });
    await page.setContent('<iframe id="app" title="Board" style="width:100%;height:800px;border:0"></iframe>');
    await page.evaluate((srcdoc) => {
      const frame = document.getElementById('app') as HTMLIFrameElement;
      window.addEventListener('message', async (e) => {
        if (e.source !== frame.contentWindow || e.data?.jsonrpc !== '2.0' || !e.data.method) return;
        const out = await (window as unknown as { hostHandle: (m: unknown) => Promise<Record<string, unknown>> }).hostHandle(e.data);
        const reply = (body: object) => frame.contentWindow?.postMessage({ jsonrpc: '2.0', ...body }, '*');
        if (out.result || out.error) reply({ id: e.data.id, ...(out.result ? { result: out.result } : { error: out.error }) });
        if (out.notify) reply(out.notify as object);
      });
      frame.srcdoc = srcdoc;
    }, html.text);

    const app = page.frameLocator('#app');
    await expect.poll(() => app.getByRole('listitem').count(), { timeout: 10_000 }).toBeGreaterThan(1);
    // Stored markup shows as text and never runs.
    await app.getByRole('heading', { name: hostile.title }).waitFor();
    expect(await app.locator('img').count()).toBe(0);
    expect(await page.frames()[1]?.evaluate(() => (window as unknown as { pwned?: number }).pwned)).toBeUndefined();

    const [target] = await memory.listDecisions({ status: 'proposed' });
    await app.getByRole('button', { name: `Accept: ${target?.title}` }).click();
    await app
      .getByRole('status')
      .filter({ hasText: `Accepted: ${target?.title}` })
      .waitFor();
    expect((await memory.get(target?.id as string)).status).toBe('accepted');
    expect((await memory.history(target?.id as string)).events.at(-1)).toMatchObject({ type: 'accepted', actor: 'human' });
    expect(errors).toEqual([]);
    await close();
    await client.close();
  });
});

describe('MCP servers page (one list synced to every agent)', () => {
  let ui: UiServer;
  let user: string;
  beforeAll(async () => {
    user = await mkdtemp(join(tmpdir(), 'throughline-e2e-home-'));
    const dir = join(user, '.throughline');
    await mkdir(dir);
    await mkdir(join(user, '.codex'));
    await writeFile(join(user, '.claude.json'), JSON.stringify({ mcpServers: { github: { command: 'gh-mcp' } } }));
    await writeFile(join(user, '.codex', 'config.toml'), 'model = "o4"\n');
    await writeFile(join(dir, 'secrets.env'), 'NEW_RELIC_API_KEY=nr-test\n', { mode: 0o600 });
    const all = ['claude', 'codex', 'cursor'];
    const servers = {
      postgres: {
        transport: 'stdio',
        command: 'npx',
        // biome-ignore lint/suspicious/noTemplateCurlyInString: servers.json placeholder
        args: ['-y', '@modelcontextprotocol/server-postgres', '${POSTGRES_URL}'],
        description: 'Read-only SQL on one database',
        agents: all,
      },
      newrelic: {
        transport: 'http',
        url: 'https://mcp.newrelic.com/mcp/',
        // biome-ignore lint/suspicious/noTemplateCurlyInString: servers.json placeholder
        headers: { 'Api-Key': '${NEW_RELIC_API_KEY}' },
        description: 'APM, logs and NRQL queries',
        agents: all,
      },
      linear: { transport: 'http', url: 'https://mcp.linear.app/mcp', description: 'Issues and projects', agents: ['claude', 'cursor'] },
    };
    await writeFile(join(dir, 'servers.json'), JSON.stringify({ version: 1, servers }), { mode: 0o600 });
    const project = openProject(await mkdtemp(join(tmpdir(), 'throughline-e2e-')));
    ui = await startUiServer({
      adapter: project.adapter,
      webDir: WEB_DIST,
      port: 0,
      servers: { home: { dir, userHome: user }, launcher: { command: '/usr/bin/node', args: ['/opt/throughline/cli.js'] }, env: {} },
    });
  });
  afterAll(async () => {
    await ui?.close();
    await rm(user, { recursive: true, force: true });
  });

  it('previews and writes the sync under the strict CSP', async () => {
    const { page, errors, close } = await newPage();
    await page.goto(ui.url.replace('/app/board', '/app/servers'));
    await page.getByRole('heading', { name: 'MCP servers' }).waitFor();
    await page.getByText('3 changes to write').waitFor();
    await page.screenshot({ path: SHOTS('servers-desktop.png'), fullPage: true });

    await page.getByRole('button', { name: /Review and sync/ }).click();
    const review = page.getByRole('dialog', { name: 'Review and sync' });
    await review.getByText('Entry to write').first().click();
    await page.screenshot({ path: SHOTS('servers-review.png') });
    await review.getByRole('button', { name: /Write \d+ changes/ }).click();
    await page.getByText(/Synced Claude Code, Codex/).waitFor();

    const claude = JSON.parse(await readFile(join(user, '.claude.json'), 'utf8'));
    expect(Object.keys(claude.mcpServers).sort()).toEqual(['github', 'linear', 'newrelic', 'postgres']);
    expect(await readFile(join(user, '.codex', 'config.toml'), 'utf8')).toContain('[mcp_servers.newrelic]');
    expect(JSON.stringify(claude)).not.toContain('nr-test');
    expect(errors).toEqual([]);
    await close();
  });

  it('fits a phone screen in dark mode', async () => {
    const { page, errors, close } = await newPage({ width: 390, height: 844 }, 'dark');
    await page.goto(ui.url.replace('/app/board', '/app/servers'));
    await page.getByRole('heading', { name: 'MCP servers' }).waitFor();
    await page.getByText('In sync').first().waitFor();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await page.screenshot({ path: SHOTS('servers-phone-dark.png'), fullPage: true });
    expect(errors).toEqual([]);
    await close();
  });
});
