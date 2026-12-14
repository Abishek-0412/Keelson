import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { request } from 'node:http';
import { join } from 'node:path';
import type { ProjectData } from '@keelson/core';
import type { StorageAdapter } from '@keelson/core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { openProject } from '../src/project.js';
import { type UiServer, startUiServer, versionOf } from '../src/ui-server.js';
import { FAKE, tempDir } from './helpers.js';

const THEME_SCRIPT = "document.documentElement.dataset.x='1'";
const INDEX = `<!doctype html><html><head><title>T</title><script>${THEME_SCRIPT}</script></head><body><div id="root"></div></body></html>`;

let ui: UiServer | null = null;
afterEach(async () => {
  await ui?.close();
  ui = null;
});

async function setup(opts: { desktop?: boolean } = {}) {
  const projectDir = await tempDir();
  const webDir = await tempDir();
  await writeFile(join(webDir, 'index.html'), INDEX);
  await mkdir(join(webDir, 'assets'));
  await writeFile(join(webDir, 'assets', 'app.js'), 'console.log(1)');
  const project = openProject(projectDir);
  await project.memory.remember('human', { title: 'Seed', body: 'b' });
  ui = await startUiServer({ adapter: project.adapter, webDir, port: 0, token: 'test-token', ...opts });
  const base = new URL(ui.url).origin;
  const api = (path: string, init: RequestInit = {}) =>
    fetch(`${base}${path}`, {
      ...init,
      headers: { 'x-keelson-token': 'test-token', 'content-type': 'application/json', ...init.headers },
    });
  return { project, base, api, projectDir };
}

/** fetch() cannot override Host, so use node:http for the rebinding check. */
function rawGet(base: string, path: string, host: string): Promise<number> {
  const { port } = new URL(base);
  return new Promise((resolve, reject) => {
    request({ host: '127.0.0.1', port, path, headers: { host } }, (res) => {
      res.resume();
      resolve(res.statusCode ?? 0);
    })
      .on('error', reject)
      .end();
  });
}

describe('keelson ui: page', () => {
  it('serves the dashboard for client routes with the token and a hash-pinned CSP', async () => {
    const { base } = await setup();
    const res = await fetch(`${base}/p/x/d/dec_1`);
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain('<meta name="keelson-local" content="test-token">');
    expect(html).not.toContain('keelson-shell');
    const csp = res.headers.get('content-security-policy') ?? '';
    const hash = createHash('sha256').update(THEME_SCRIPT).digest('base64');
    expect(csp).toContain(`script-src 'self' 'sha256-${hash}'`);
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).not.toContain("'unsafe-eval'");
    expect(res.headers.get('x-content-type-options')).toBe('nosniff');
  });

  it('tells the page when it runs in the desktop app', async () => {
    const { base } = await setup({ desktop: true });
    expect(await (await fetch(`${base}/app/board`)).text()).toContain('<meta name="keelson-shell" content="desktop">');
  });

  it('serves assets with their type and never serves files outside the web folder', async () => {
    const { base } = await setup();
    const js = await fetch(`${base}/assets/app.js`);
    expect(js.headers.get('content-type')).toMatch(/^text\/javascript/);
    for (const path of ['/../../package.json', '/%2e%2e/%2e%2e/package.json', '/assets/..%2f..%2fpackage.json']) {
      const r = await rawGet(base, path, new URL(base).host);
      expect(r).toBe(200); // falls back to the page, not the file
    }
    const r = await fetch(`${base}/%2e%2e%2f%2e%2e%2fpackage.json`);
    expect(await r.text()).toContain('<div id="root">');
  });

  it('refuses requests whose Host is not the loopback address (DNS rebinding)', async () => {
    const { base } = await setup();
    expect(await rawGet(base, '/app/board', 'evil.example:80')).toBe(403);
    expect(await rawGet(base, '/api/project', 'evil.example')).toBe(403);
  });

  it('binds to 127.0.0.1 only', async () => {
    await setup();
    expect(new URL((ui as UiServer).url).hostname).toBe('127.0.0.1');
  });
});

describe('keelson ui: API', () => {
  it('needs the token', async () => {
    const { base } = await setup();
    expect((await fetch(`${base}/api/project`)).status).toBe(403);
    expect((await fetch(`${base}/api/project`, { headers: { 'x-keelson-token': 'wrong-token' } })).status).toBe(403);
  });

  it('reads the project with a version and writes it back with optimistic locking', async () => {
    const { api, project } = await setup();
    const got = (await (await api('/api/project')).json()) as { version: string; data: ProjectData };
    expect(got.data.decisions[0]?.title).toBe('Seed');
    expect(got.version).toBe(versionOf(got.data));

    got.data.decisions[0]!.title = 'Renamed';
    const put = await api('/api/project', { method: 'PUT', body: JSON.stringify(got) });
    expect(put.status).toBe(200);
    expect((await project.memory.listDecisions())[0]?.title).toBe('Renamed');

    // The same old version again is stale now.
    const stale = await api('/api/project', { method: 'PUT', body: JSON.stringify(got) });
    expect(stale.status).toBe(409);
  });

  it('refuses invalid data, a different project id, non-JSON and oversized bodies', async () => {
    const { api } = await setup();
    const got = (await (await api('/api/project')).json()) as { version: string; data: ProjectData };

    const invalid = structuredClone(got);
    (invalid.data.decisions[0] as { status: string }).status = 'approved-by-agent';
    expect((await api('/api/project', { method: 'PUT', body: JSON.stringify(invalid) })).status).toBe(400);

    const foreign = structuredClone(got);
    foreign.data.project.id = 'prj_aaaaaaaaaaaa';
    for (const d of foreign.data.decisions) d.projectId = 'prj_aaaaaaaaaaaa';
    for (const e of foreign.data.events) e.projectId = 'prj_aaaaaaaaaaaa';
    const f = await api('/api/project', { method: 'PUT', body: JSON.stringify(foreign) });
    expect(f.status).toBe(400);
    expect(((await f.json()) as { message: string }).message).toMatch(/Project id does not match/);

    expect((await api('/api/project', { method: 'PUT', body: '{nope' })).status).toBe(400);
    expect((await api('/api/project', { method: 'PUT', body: '{}', headers: { 'content-type': 'text/plain' } })).status).toBe(415);
    const big = JSON.stringify({ version: 'x', data: 'y'.repeat(3 * 1024 * 1024) });
    expect((await api('/api/project', { method: 'PUT', body: big })).status).toBe(413);
  });

  it('makes a .bak copy on request (used before an import)', async () => {
    const { api, project } = await setup();
    expect((await api('/api/backup', { method: 'POST' })).status).toBe(204);
    expect(existsSync(`${project.file}.bak`)).toBe(true);
    expect(await readFile(`${project.file}.bak`, 'utf8')).toBe(await readFile(project.file, 'utf8'));
  });

  it('answers unknown endpoints with 404', async () => {
    const { api } = await setup();
    expect((await api('/api/nothing')).status).toBe(404);
  });
});

describe('keelson ui: failures', () => {
  it('answers 500 without details and logs only a redacted message', async () => {
    const webDir = await tempDir();
    await writeFile(join(webDir, 'index.html'), INDEX);
    const broken: StorageAdapter = {
      read: () => Promise.reject(new Error(`disk failed near ${FAKE.awsKey}`)),
      transact: () => Promise.reject(new Error('x')),
    };
    const log = vi.spyOn(process.stderr, 'write').mockImplementation(() => true);
    ui = await startUiServer({ adapter: broken, webDir, port: 0, token: 't' });
    const res = await fetch(`${new URL(ui.url).origin}/api/project`, { headers: { 'x-keelson-token': 't' } });
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ code: 'STORAGE', message: 'Unexpected error' });
    const logged = log.mock.calls.map((c) => String(c[0])).join('');
    log.mockRestore();
    expect(logged).toContain('[keelson] ui:');
    expect(logged).not.toContain(FAKE.awsKey);
  });
});
