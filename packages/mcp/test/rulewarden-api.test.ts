import { execFile } from 'node:child_process';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { afterEach, describe, expect, it } from 'vitest';
import { openProject } from '../src/project.js';
import { type UiServer, startUiServer } from '../src/ui-server.js';
import { tempDir } from './helpers.js';

const exec = promisify(execFile);
let ui: UiServer | null = null;
afterEach(async () => {
  await ui?.close();
  ui = null;
});

// biome-ignore lint/suspicious/noExplicitAny: loose JSON bodies keep the assertions readable
type Body = Record<string, any>;

/** A workspace folder holding two git repos and a plain folder, served by keelson ui. */
async function setup({ projectDir = true } = {}) {
  const workspace = await tempDir();
  for (const repo of ['api', 'web']) {
    await mkdir(join(workspace, repo));
    await exec('git', ['init', '-q'], { cwd: join(workspace, repo) });
  }
  await mkdir(join(workspace, 'notes'));
  await mkdir(join(workspace, '.hidden'));
  await exec('git', ['init', '-q'], { cwd: join(workspace, '.hidden') });
  const webDir = await tempDir();
  await writeFile(join(webDir, 'index.html'), '<!doctype html><html><head></head><body></body></html>');
  const project = openProject(workspace);
  ui = await startUiServer({ adapter: project.adapter, webDir, port: 0, token: 't', ...(projectDir ? { projectDir: workspace } : {}) });
  const base = new URL(ui.url).origin;
  const json = async (path: string, body?: unknown) => {
    const res = await fetch(`${base}${path}`, {
      method: body === undefined ? 'GET' : 'POST',
      headers: { 'x-keelson-token': 't', 'content-type': 'application/json' },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    return { status: res.status, body: (await res.json()) as Body };
  };
  return { workspace, json };
}

describe('Rulewarden API on keelson ui', () => {
  it('lists the git repos in the project folder, not plain or hidden folders', async () => {
    const { json } = await setup();
    expect((await json('/api/rulewarden/repos')).body.repos).toEqual([
      { path: 'api', name: 'api', hasConfig: false },
      { path: 'web', name: 'web', hasConfig: false },
    ]);
  });

  it('sets up a repo with the built-in rules, once', async () => {
    const { json, workspace } = await setup();
    expect((await json('/api/rulewarden/rules?repo=api')).body).toMatchObject({ exists: false, rules: [], hookInstalled: false });
    const set = await json('/api/rulewarden/init', { repo: 'api' });
    expect(set.status).toBe(200);
    expect(set.body.rules.map((r: Body) => [r.id, r.builtin, r.enabled])).toContainEqual(['no-secrets', true, true]);
    const file = await readFile(join(workspace, 'api', 'rulewarden.yaml'), 'utf8');
    await json('/api/rulewarden/init', { repo: 'api' });
    expect(await readFile(join(workspace, 'api', 'rulewarden.yaml'), 'utf8')).toBe(file);
    expect((await json('/api/rulewarden/repos')).body.repos[0]).toEqual({ path: 'api', name: 'api', hasConfig: true });
  });

  it('switches a built-in rule off, adds, edits and removes an own rule, keeping comments', async () => {
    const { json, workspace } = await setup();
    let state = (await json('/api/rulewarden/init', { repo: 'web' })).body;
    const change = async (c: Body) => {
      const res = await json('/api/rulewarden/change', { repo: 'web', version: state.version, change: c });
      if (res.status === 200) state = res.body;
      return res;
    };
    await change({ kind: 'toggle', id: 'no-debugger', enabled: false });
    expect(state.rules.find((r: Body) => r.id === 'no-debugger').enabled).toBe(false);
    await change({ kind: 'add', rule: { id: 'no-axios', type: 'import', forbid: ['axios'], message: 'Use fetch.' } });
    await change({ kind: 'update', id: 'no-axios', rule: { id: 'no-axios', type: 'import', forbid: ['axios', 'got'] } });
    expect(state.rules.at(-1)).toMatchObject({ id: 'no-axios', builtin: false, rule: { forbid: ['axios', 'got'] } });
    await change({ kind: 'toggle', id: 'no-axios', enabled: false });
    expect(state.rules.at(-1).enabled).toBe(false);
    expect(await readFile(join(workspace, 'web', 'rulewarden.yaml'), 'utf8')).toContain('# Built-in rules you switched off');
    await change({ kind: 'remove', id: 'no-axios' });
    expect(state.rules.some((r: Body) => r.id === 'no-axios')).toBe(false);
  });

  it('explains bad changes and refuses a stale version', async () => {
    const { json } = await setup();
    const { version } = (await json('/api/rulewarden/init', { repo: 'api' })).body;
    const bad = await json('/api/rulewarden/change', { repo: 'api', version, change: { kind: 'remove', id: 'no-secrets' } });
    expect(bad).toEqual({
      status: 400,
      body: { code: 'VALIDATION', message: 'no-secrets is a built-in rule; it can only be switched on or off' },
    });
    await json('/api/rulewarden/change', { repo: 'api', version, change: { kind: 'toggle', id: 'protect-ci', enabled: false } });
    const stale = await json('/api/rulewarden/change', {
      repo: 'api',
      version,
      change: { kind: 'toggle', id: 'no-debugger', enabled: false },
    });
    expect(stale.status).toBe(409);
    expect((await json('/api/rulewarden/change', { repo: 'api', version, change: { kind: 'wipe' } })).status).toBe(400);
  });

  it('only touches repos it found, and needs set-up before changes', async () => {
    const { json } = await setup();
    for (const repo of ['../x', 'notes', '.hidden', '/etc']) {
      expect((await json(`/api/rulewarden/rules?repo=${encodeURIComponent(repo)}`)).status).toBe(400);
      expect((await json('/api/rulewarden/init', { repo })).status).toBe(400);
    }
    const res = await json('/api/rulewarden/change', { repo: 'api', version: 'none', change: { kind: 'toggle', id: 'x', enabled: true } });
    expect(res.body.message).toBe('Set up Rulewarden in this repo first');
  });

  it('shows why a hand-edited file cannot be read, and sees an installed hook', async () => {
    const { json, workspace } = await setup();
    await writeFile(join(workspace, 'api', 'rulewarden.yaml'), 'version: 2\n');
    await mkdir(join(workspace, 'api', '.git', 'hooks'), { recursive: true });
    await writeFile(join(workspace, 'api', '.git', 'hooks', 'pre-commit'), '#!/bin/sh\n# rulewarden pre-commit hook\n');
    expect((await json('/api/rulewarden/rules?repo=api')).body).toMatchObject({
      exists: true,
      error: expect.stringContaining('rulewarden.yaml: version'),
      hookInstalled: true,
    });
  });

  it('is absent when the dashboard has no project folder', async () => {
    const { json } = await setup({ projectDir: false });
    expect((await json('/api/rulewarden/repos')).status).toBe(404);
  });
});

describe('olderThan', () => {
  it('compares major, minor and patch numerically', async () => {
    const { olderThan } = await import('../src/rulewarden/installed.js');
    expect(olderThan('0.1.0', '0.2.0')).toBe(true);
    expect(olderThan('0.1.10', '0.2.0')).toBe(true);
    expect(olderThan('0.2.0', '0.2.0')).toBe(false);
    expect(olderThan('0.10.0', '0.2.0')).toBe(false);
    expect(olderThan('1.0.0-beta.1', '0.2.0')).toBe(false);
  });
});
