import { mkdir, readFile, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { openProject } from '../src/project.js';
import { loadSecrets, secretsFile } from '../src/servers/config.js';
import { type UiServer, startUiServer } from '../src/ui-server.js';
import { tempDir } from './helpers.js';

let ui: UiServer | null = null;
afterEach(async () => {
  await ui?.close();
  ui = null;
});

// biome-ignore lint/suspicious/noExplicitAny: loose JSON bodies keep the assertions readable
type Body = Record<string, any>;

const DB = { transport: 'stdio', command: 'npx', args: ['-y', 'pg', '${DB_URL}'] };

async function setup({ servers = true } = {}) {
  const user = await tempDir();
  const webDir = await tempDir();
  await writeFile(join(webDir, 'index.html'), '<!doctype html><html><head></head><body></body></html>');
  const home = { dir: join(user, '.keelson'), userHome: user };
  await writeFile(join(user, '.claude.json'), '{"mcpServers":{}}');
  const project = openProject(await tempDir());
  ui = await startUiServer({
    adapter: project.adapter,
    webDir,
    port: 0,
    token: 't',
    ...(servers ? { servers: { home, launcher: { command: 'node', args: ['cli.js'] }, env: {} }, projectDir: project.dir } : {}),
  });
  const base = new URL(ui.url).origin;
  const api = (path: string, init: RequestInit = {}) =>
    fetch(`${base}${path}`, { ...init, headers: { 'x-keelson-token': 't', 'content-type': 'application/json', ...init.headers } });
  const json = async (path: string, init: RequestInit = {}) => {
    const res = await api(path, init);
    // Response shapes are checked by the assertions themselves.
    return { status: res.status, body: (await res.json()) as Body };
  };
  return { api, json, home, user, base, project };
}

describe('Servers API on keelson ui', () => {
  it('needs the page token', async () => {
    const { base } = await setup();
    expect((await fetch(`${base}/api/servers`)).status).toBe(403);
    expect((await fetch(`${base}/api/sync`, { method: 'POST' })).status).toBe(403);
  });

  it('is absent unless enabled', async () => {
    const { api } = await setup({ servers: false });
    expect((await api('/api/servers')).status).toBe(404);
    expect((await api('/api/connect')).status).toBe(404);
  });

  it('tells the Connect page how an agent starts this project’s memory', async () => {
    const { json, project } = await setup();
    const { status, body } = await json('/api/connect');
    expect(status).toBe(200);
    expect(body).toEqual({ command: 'node', args: ['cli.js', '--project-dir', project.dir], env: {}, projectDir: project.dir });
  });

  it('loads, saves with a version, and refuses stale or secret-bearing writes', async () => {
    const { json, home } = await setup();
    const first = await json('/api/servers');
    expect(first.status).toBe(200);
    expect(first.body.config).toEqual({ version: 1, servers: {} });
    expect(first.body.file).toBe('~/.keelson/servers.json');
    expect(Object.keys(first.body.presets)).toEqual(['postgres', 'cloudwatch', 'newrelic', 'linear', 'rulewarden', 'notion']);

    const put = (version: string, servers: object) =>
      json('/api/servers', { method: 'PUT', body: JSON.stringify({ version, config: { version: 1, servers } }) });
    const saved = await put(first.body.version, { db: DB });
    expect(saved.status).toBe(200);
    expect(JSON.parse(await readFile(join(home.dir, 'servers.json'), 'utf8')).servers.db.command).toBe('npx');

    expect((await put(first.body.version, {})).status).toBe(409);
    const leak = await put(saved.body.version, { db: { ...DB, env: { API_KEY: 'literal-value' } } });
    expect(leak).toMatchObject({ status: 400, body: { code: 'SECRET_BLOCKED' } });
    expect(JSON.stringify(leak.body)).not.toContain('literal-value');
    expect((await json('/api/servers', { method: 'PUT', body: '[]' })).status).toBe(400);
    expect((await json('/api/servers', { method: 'PUT', body: '{}', headers: { 'content-type': 'text/plain' } })).status).toBe(400);
  });

  it('reports secret names but never their values', async () => {
    const { json, home } = await setup();
    await mkdir(home.dir, { recursive: true });
    await writeFile(secretsFile(home), 'DB_URL=postgres://u:topsecret@h/db\n', { mode: 0o600 });
    const res = await json('/api/servers');
    expect(res.body.secrets).toEqual(['DB_URL']);
    expect(JSON.stringify(res.body)).not.toContain('topsecret');
  });

  it('stores secrets write-only: keeps other lines, replaces same names, file stays private', async () => {
    const { json, home } = await setup();
    await mkdir(home.dir, { recursive: true });
    await writeFile(secretsFile(home), '# mine\nDB_URL=old\nOTHER=keep\n', { mode: 0o600 });
    const res = await json('/api/secrets', {
      method: 'PUT',
      body: JSON.stringify({ values: { DB_URL: 'postgres://u:p@h/db', API_KEY: 'a "quoted" key' } }),
    });
    expect(res).toEqual({ status: 200, body: { names: ['DB_URL', 'API_KEY'] } });
    expect(await readFile(secretsFile(home), 'utf8')).toBe('# mine\nDB_URL="postgres://u:p@h/db"\nOTHER=keep\nAPI_KEY="a "quoted" key"\n');
    expect((await loadSecrets(home)).get('API_KEY')).toBe('a "quoted" key');
    if (process.platform !== 'win32') expect((await stat(secretsFile(home))).mode & 0o777).toBe(0o600);
    expect(JSON.stringify((await json('/api/servers')).body)).not.toContain('postgres://u:p');
  });

  it('refuses bad secret names and multi-line values', async () => {
    const { json } = await setup();
    const put = (values: unknown) => json('/api/secrets', { method: 'PUT', body: JSON.stringify({ values }) });
    expect((await put({ 'BAD NAME': 'x' })).status).toBe(400);
    expect((await put({ OK: 'two\nlines' })).status).toBe(400);
    expect((await put({})).status).toBe(400);
    expect((await put(['x'])).status).toBe(400);
  });

  it('previews and then applies a sync, refusing a stale preview', async () => {
    const { json, user } = await setup();
    const loaded = await json('/api/servers');
    await json('/api/servers', {
      method: 'PUT',
      body: JSON.stringify({ version: loaded.body.version, config: { version: 1, servers: { db: DB } } }),
    });

    const plan = await json('/api/sync');
    const claude = plan.body.agents.find((a: { id: string }) => a.id === 'claude');
    expect(claude.changes).toEqual([expect.objectContaining({ name: 'db', action: 'add' })]);
    expect(claude.file).toBe('~/.claude.json');

    const apply = (versions: object, configVersion = plan.body.configVersion) =>
      json('/api/sync', { method: 'POST', body: JSON.stringify({ configVersion, versions }) });
    expect((await apply({ claude: 'stale' })).status).toBe(409);
    expect((await apply({ vim: claude.version })).status).toBe(400);
    const done = await apply({ claude: claude.version });
    expect(done.body.results).toEqual([expect.objectContaining({ id: 'claude', written: 1 })]);
    expect(JSON.parse(await readFile(join(user, '.claude.json'), 'utf8')).mcpServers.db.args).toEqual(['cli.js', 'run', 'db']);
  });

  it('saves skill folders, previews and links skills', async () => {
    const { json, user } = await setup();
    await mkdir(join(user, '.claude'));
    const source = join(user, 'skills');
    await mkdir(join(source, 'commit'), { recursive: true });
    await writeFile(join(source, 'commit', 'SKILL.md'), '---\nname: commit\ndescription: Commit well\n---\n');

    const first = await json('/api/skills');
    expect(first.body.config.sources).toEqual([]);
    expect(first.body.file).toBe('~/.keelson/skills.json');
    const put = (version: string, sources: string[]) =>
      json('/api/skills', { method: 'PUT', body: JSON.stringify({ version, config: { version: 1, sources } }) });
    expect((await put(first.body.version, ['relative'])).status).toBe(400);
    expect((await put(first.body.version, [source])).status).toBe(200);
    expect((await put(first.body.version, [])).status).toBe(409);
    expect((await json('/api/skills')).body.skills).toEqual([expect.objectContaining({ name: 'commit', description: 'Commit well' })]);

    const plan = await json('/api/skills/sync');
    const claude = plan.body.agents.find((a: { id: string }) => a.id === 'claude');
    expect(claude.file).toBe('~/.claude/skills');
    const apply = (versions: object) =>
      json('/api/skills/sync', { method: 'POST', body: JSON.stringify({ configVersion: plan.body.configVersion, versions }) });
    expect((await apply({ claude: 'stale' })).status).toBe(409);
    expect((await apply({ claude: claude.version })).body.results).toEqual([expect.objectContaining({ id: 'claude', written: 1 })]);
  });
});
