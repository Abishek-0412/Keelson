import { chmod, mkdir, readFile, stat, writeFile } from 'node:fs/promises';
import { createServer as createHttpServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { join } from 'node:path';
import { PassThrough } from 'node:stream';
import { describe, expect, it } from 'vitest';
import { AGENTS } from '../src/servers/agents.js';
import {
  ConflictError,
  PRESETS,
  type ServerSpec,
  type ServersConfig,
  type ServersHome,
  configFile,
  loadConfig,
  loadSecrets,
  needsLauncher,
  parseConfig,
  placeholders,
  resolve,
  saveConfig,
  secretsFile,
} from '../src/servers/config.js';
import { resolveServer, runBridge, runStdio } from '../src/servers/run.js';
import { type SyncContext, applySync, pendingChanges, planSync } from '../src/servers/sync.js';
import { startSiteServer } from '../src/site-server.js';
import { seedData, tempDir } from './helpers.js';

const LAUNCHER = { command: '/usr/bin/node', args: ['/opt/keelson/cli.js'] };
const ALL = ['claude', 'codex', 'cursor'] as const;

const stdio = (over: Partial<Extract<ServerSpec, { transport: 'stdio' }>> = {}): ServerSpec => ({
  transport: 'stdio',
  command: 'npx',
  args: ['-y', 'some-server', '${DB_URL}'],
  env: {},
  enabled: true,
  agents: [...ALL],
  ...over,
});

const http = (url: string, headers: Record<string, string> = {}): ServerSpec => ({
  transport: 'http',
  url,
  headers,
  enabled: true,
  agents: [...ALL],
});

async function makeHome(): Promise<{ home: ServersHome; ctx: SyncContext; user: string }> {
  const user = await tempDir();
  const home = { dir: join(user, '.keelson'), userHome: user };
  return { home, user, ctx: { home, launcher: LAUNCHER, env: {} } };
}

async function writeConfig(home: ServersHome, servers: ServersConfig['servers']): Promise<string> {
  const { version } = await loadConfig(home);
  return saveConfig(home, { version: 1, servers }, version);
}

/** Claude Code and Codex installed (with existing user content); Cursor not installed. */
async function installAgents(user: string) {
  const claudeFile = join(user, '.claude.json');
  await writeFile(
    claudeFile,
    JSON.stringify({ numStartups: 7, projects: { '/x': { allowedTools: [] } }, mcpServers: { mine: { command: 'my-tool' } } }, null, 2),
  );
  await mkdir(join(user, '.codex'));
  const codexFile = join(user, '.codex', 'config.toml');
  await writeFile(codexFile, 'model = "o4"\n# my comment\n\n[mcp_servers.mine]\ncommand = "my-tool"\n');
  return { claudeFile, codexFile };
}

describe('servers.json', () => {
  it('accepts every preset and lists their placeholders', () => {
    const servers = Object.fromEntries(Object.entries(PRESETS).map(([k, p]) => [k, p.spec]));
    expect(() => parseConfig({ version: 1, servers })).not.toThrow();
    expect(placeholders(PRESETS.postgres?.spec as ServerSpec)).toEqual(['POSTGRES_URL']);
    expect(placeholders(PRESETS.cloudwatch?.spec as ServerSpec)).toEqual(['AWS_PROFILE', 'AWS_REGION']);
  });

  it.each([
    ['a literal API key header', http('https://x.test/mcp', { 'Api-Key': 'abc123' })],
    ['a literal bearer token', http('https://x.test/mcp', { Authorization: 'Bearer abc123' })],
    ['a literal secret env var', stdio({ env: { GITHUB_TOKEN: 'plain' } })],
    ['an AWS key in args', stdio({ args: ['AKIAABCDEFGHIJKLMNOP'] })],
    ['a password inside a connection string', stdio({ args: ['postgres://app:hunter2@db:5432/app'] })],
    ['credentials in a URL', http('https://user:pw@x.test/mcp')],
  ])('refuses %s and never echoes it', (_, spec) => {
    let message = '';
    try {
      parseConfig({ version: 1, servers: { s: spec } });
    } catch (e) {
      message = (e as Error).message;
      expect((e as { code?: string }).code).toBe('SECRET_BLOCKED');
    }
    expect(message).toMatch(/looks like a secret/);
    expect(message).not.toMatch(/abc123|hunter2|AKIA|plain|pw@/);
  });

  it('allows placeholders for secrets and plain values for non-secrets', () => {
    expect(() =>
      parseConfig({
        version: 1,
        servers: {
          a: http('https://x.test/mcp', { Authorization: 'Bearer ${TOKEN}' }),
          b: stdio({ env: { AWS_REGION: 'us-east-1', API_KEY: '${API_KEY}' }, args: ['postgres://${DB_USER}:${DB_PASS}@db/app'] }),
        },
      }),
    ).not.toThrow();
  });

  it.each([
    ['a bad name', { 'Bad Name': stdio() }],
    ['an unknown field', { s: { ...stdio(), extra: 1 } }],
    ['a control character', { s: stdio({ args: ['a\u0007b'] }) }],
    ['a non-http URL', { s: http('file:///etc/passwd') }],
    ['an unknown agent', { s: { ...stdio(), agents: ['vim'] } }],
  ])('rejects %s', (_, servers) => {
    expect(() => parseConfig({ version: 1, servers })).toThrow(expect.objectContaining({ code: 'VALIDATION' }));
  });

  it('saves privately and refuses a stale version', async () => {
    const { home } = await makeHome();
    const v1 = await writeConfig(home, { db: stdio() });
    expect((await stat(configFile(home))).mode & 0o777).toBe(0o600);
    expect((await stat(home.dir)).mode & 0o777).toBe(0o700);
    await expect(saveConfig(home, { version: 1, servers: {} }, 'stale')).rejects.toBeInstanceOf(ConflictError);
    expect((await loadConfig(home)).version).toBe(v1);
  });

  it('decides which servers go through the launcher', () => {
    expect(needsLauncher(stdio())).toBe(true);
    expect(needsLauncher(http('https://mcp.linear.app/mcp'))).toBe(false);
    expect(needsLauncher(http('https://x.test/mcp', { 'Api-Key': '${K}' }))).toBe(true);
    expect(needsLauncher(http('https://${HOST}/mcp'))).toBe(true);
  });
});

describe('secrets.env', () => {
  it('reads names and values, skipping comments, and the environment wins', async () => {
    const { home } = await makeHome();
    await mkdir(home.dir, { recursive: true });
    await writeFile(secretsFile(home), '# note\nexport A=1\nB="two words"\nC=\'3\'\n\nnot a line\n', { mode: 0o600 });
    const secrets = await loadSecrets(home);
    expect([...secrets]).toEqual([
      ['A', '1'],
      ['B', 'two words'],
      ['C', '3'],
    ]);
    const missing = new Set<string>();
    expect(resolve('${A}-${B}-${Z}', { A: 'env' }, secrets, missing)).toBe('env-two words-');
    expect([...missing]).toEqual(['Z']);
  });

  it.skipIf(process.platform === 'win32')('refuses a file other users can read', async () => {
    const { home } = await makeHome();
    await mkdir(home.dir, { recursive: true });
    await writeFile(secretsFile(home), 'A=1\n');
    await chmod(secretsFile(home), 0o644);
    await expect(loadSecrets(home)).rejects.toThrow(/chmod 600/);
  });
});

describe('sync plan and apply', () => {
  it('plans per agent: adds ours, flags a name the user already uses, skips agents that are not installed', async () => {
    const { home, ctx, user } = await makeHome();
    await installAgents(user);
    await writeConfig(home, { db: stdio(), mine: stdio(), linear: http('https://mcp.linear.app/mcp') });
    const plan = await planSync(ctx);
    const [claude, codex, cursor] = plan.agents;
    expect(cursor?.status).toBe('not-installed');
    for (const a of [claude, codex]) {
      expect(a?.status).toBe('ready');
      expect(a?.changes.map((c) => [c.name, c.action])).toEqual([
        ['db', 'add'],
        ['linear', 'add'],
        ['mine', 'conflict'],
      ]);
      expect(pendingChanges(a as NonNullable<typeof a>)).toBe(2);
    }
    // Plans never write.
    expect(await readFile(join(user, '.claude.json'), 'utf8')).not.toContain('"db"');
  });

  it('writes entries that start the launcher, keeps everything else, and keeps a backup', async () => {
    const { home, ctx, user } = await makeHome();
    const { claudeFile, codexFile } = await installAgents(user);
    const before = await readFile(claudeFile, 'utf8');
    await writeConfig(home, { db: stdio(), linear: http('https://mcp.linear.app/mcp') });
    const plan = await planSync(ctx);
    const versions = Object.fromEntries(plan.agents.filter((a) => a.status === 'ready').map((a) => [a.id, a.version]));
    const results = await applySync(ctx, { configVersion: plan.configVersion, versions });
    expect(results.map((r) => [r.id, r.written])).toEqual([
      ['claude', 2],
      ['codex', 2],
    ]);

    const claude = JSON.parse(await readFile(claudeFile, 'utf8'));
    expect(claude.numStartups).toBe(7);
    expect(claude.projects).toEqual({ '/x': { allowedTools: [] } });
    expect(claude.mcpServers.mine).toEqual({ command: 'my-tool' });
    expect(claude.mcpServers.db).toEqual({
      type: 'stdio',
      command: '/usr/bin/node',
      args: ['/opt/keelson/cli.js', 'run', 'db'],
      env: {},
    });
    expect(claude.mcpServers.linear).toEqual({ type: 'http', url: 'https://mcp.linear.app/mcp' });
    expect(await readFile(`${claudeFile}.keelson.bak`, 'utf8')).toBe(before);
    expect((await stat(`${claudeFile}.keelson.bak`)).mode & 0o777).toBe(0o600);

    const toml = await readFile(codexFile, 'utf8');
    expect(toml.startsWith('model = "o4"\n# my comment\n\n[mcp_servers.mine]\ncommand = "my-tool"\n')).toBe(true);
    expect(toml).toContain('[mcp_servers.db]\ncommand = "/usr/bin/node"\nargs = ["/opt/keelson/cli.js", "run", "db"]');
    expect(toml).toContain('[mcp_servers.linear]\nurl = "https://mcp.linear.app/mcp"');
    expect(toml.trimEnd().endsWith('# <<< keelson sync <<<')).toBe(true);
    expect(toml).not.toContain('${DB_URL}');

    // A second sync has nothing to do and writes nothing.
    const again = await planSync(ctx);
    expect(again.agents.filter((a) => a.status === 'ready').map(pendingChanges)).toEqual([0, 0]);
  });

  it('removes only its own entries when a server is deleted, turned off or moved off an agent', async () => {
    const { home, ctx, user } = await makeHome();
    const { claudeFile, codexFile } = await installAgents(user);
    const sync = async () => {
      const plan = await planSync(ctx);
      const versions = Object.fromEntries(plan.agents.filter((a) => a.status === 'ready').map((a) => [a.id, a.version]));
      await applySync(ctx, { configVersion: plan.configVersion, versions });
      return plan;
    };
    await writeConfig(home, { db: stdio(), logs: stdio(), notes: stdio() });
    await sync();
    await writeConfig(home, { logs: { ...stdio(), enabled: false }, notes: { ...stdio(), agents: ['claude'] } });
    const plan = await sync();
    expect(plan.agents[1]?.changes.map((c) => [c.name, c.action])).toEqual([
      ['db', 'remove'],
      ['logs', 'remove'],
      ['notes', 'remove'],
    ]);
    const claude = JSON.parse(await readFile(claudeFile, 'utf8'));
    expect(Object.keys(claude.mcpServers).sort()).toEqual(['mine', 'notes']);
    const toml = await readFile(codexFile, 'utf8');
    expect(toml).not.toContain('keelson sync');
    expect(toml).toContain('[mcp_servers.mine]');
  });

  it('refuses to write when an agent file or servers.json changed after the preview', async () => {
    const { home, ctx, user } = await makeHome();
    const { claudeFile } = await installAgents(user);
    await writeConfig(home, { db: stdio() });
    const plan = await planSync(ctx);
    const claudeVersion = plan.agents[0]?.version as string;
    await writeFile(claudeFile, JSON.stringify({ edited: true }));
    await expect(applySync(ctx, { configVersion: plan.configVersion, versions: { claude: claudeVersion } })).rejects.toBeInstanceOf(
      ConflictError,
    );
    expect(JSON.parse(await readFile(claudeFile, 'utf8'))).toEqual({ edited: true });
    await expect(applySync(ctx, { configVersion: 'stale', versions: {} })).rejects.toBeInstanceOf(ConflictError);
  });

  it('never touches a config it cannot parse', async () => {
    const { home, ctx, user } = await makeHome();
    await writeFile(join(user, '.claude.json'), '{ broken');
    await writeConfig(home, { db: stdio() });
    const plan = await planSync(ctx);
    expect(plan.agents[0]).toMatchObject({ status: 'unreadable', message: expect.stringMatching(/not valid JSON/) });
    await expect(
      applySync(ctx, { configVersion: plan.configVersion, versions: { claude: plan.agents[0]?.version as string } }),
    ).rejects.toThrow(/not valid JSON/);
    expect(await readFile(join(user, '.claude.json'), 'utf8')).toBe('{ broken');
  });

  it('creates Cursor and Codex files when only their folders exist, and honours CODEX_HOME', async () => {
    const { home, user } = await makeHome();
    const codexHome = join(user, 'elsewhere');
    await mkdir(codexHome);
    await mkdir(join(user, '.cursor'));
    const ctx: SyncContext = { home, launcher: LAUNCHER, env: { CODEX_HOME: codexHome } };
    await writeConfig(home, { db: stdio() });
    const plan = await planSync(ctx);
    expect(plan.agents.map((a) => a.status)).toEqual(['not-installed', 'ready', 'ready']);
    await applySync(ctx, {
      configVersion: plan.configVersion,
      versions: { codex: plan.agents[1]?.version as string, cursor: plan.agents[2]?.version as string },
    });
    expect(JSON.parse(await readFile(join(user, '.cursor', 'mcp.json'), 'utf8')).mcpServers.db.args).toEqual([
      '/opt/keelson/cli.js',
      'run',
      'db',
    ]);
    expect((await stat(join(user, '.cursor', 'mcp.json'))).mode & 0o777).toBe(0o600);
    expect(await readFile(join(codexHome, 'config.toml'), 'utf8')).toMatch(/^# >>> keelson sync/);
  });

  it('passes the launcher environment to every agent (the desktop app runs its own binary as Node)', async () => {
    const { home, user } = await makeHome();
    await installAgents(user);
    await mkdir(join(user, '.cursor'));
    const launcher = { command: '/opt/Keelson/keelson', args: ['/opt/cli.js'], env: { ELECTRON_RUN_AS_NODE: '1' } };
    const ctx: SyncContext = { home, launcher, env: {} };
    await writeConfig(home, { db: stdio() });
    const plan = await planSync(ctx);
    await applySync(ctx, { configVersion: plan.configVersion, versions: Object.fromEntries(plan.agents.map((a) => [a.id, a.version])) });
    expect(JSON.parse(await readFile(join(user, '.claude.json'), 'utf8')).mcpServers.db.env).toEqual({ ELECTRON_RUN_AS_NODE: '1' });
    expect(JSON.parse(await readFile(join(user, '.cursor', 'mcp.json'), 'utf8')).mcpServers.db.env).toEqual({ ELECTRON_RUN_AS_NODE: '1' });
    expect(await readFile(join(user, '.codex', 'config.toml'), 'utf8')).toContain('env = { "ELECTRON_RUN_AS_NODE" = "1" }');
    expect((await planSync(ctx)).agents.every((a) => pendingChanges(a) === 0)).toBe(true);
  });

  it('moves the Codex block back to the end if the user added settings after it', () => {
    const codex = AGENTS.find((a) => a.id === 'codex');
    const desired = new Map([['db', { kind: 'http' as const, url: 'https://x.test' }]]);
    const first = codex?.write('a = 1\n', desired, new Set()) as string;
    const edited = `${first}b = 2\n`;
    const second = codex?.write(edited, desired, new Set()) as string;
    expect(second.indexOf('b = 2')).toBeLessThan(second.indexOf('[mcp_servers.db]'));
    expect(second.match(/keelson sync \(managed/g)).toHaveLength(1);
    expect(codex?.entries(second).get('db')).toBe('url = "https://x.test"');
  });
});

describe('keelson-mcp run', () => {
  it('fills placeholders from secrets.env and names what is missing without showing values', async () => {
    const { home } = await makeHome();
    await writeConfig(home, { db: stdio({ env: { API_KEY: '${API_KEY}' } }), off: { ...stdio(), enabled: false } });
    await writeFile(secretsFile(home), 'DB_URL=postgres://u:secretpw@h/db\n', { mode: 0o600 });
    await expect(resolveServer(home, 'db', {})).rejects.toThrow(/needs API_KEY\. Add it to .*secrets\.env/);
    const r = await resolveServer(home, 'db', { API_KEY: 'k' });
    expect(r.args).toEqual(['-y', 'some-server', 'postgres://u:secretpw@h/db']);
    expect(r.env).toEqual({ API_KEY: 'k' });
    await expect(resolveServer(home, 'nope', {})).rejects.toThrow(/No server named/);
    await expect(resolveServer(home, 'off', {})).rejects.toThrow(/turned off/);
  });

  it('runs a local server with the resolved environment and passes on its exit code', async () => {
    const check = "process.exit(process.env.TL_TEST === 'v' ? 3 : 1)";
    const code = await runStdio({ spec: stdio(), command: process.execPath, args: ['-e', check], env: { TL_TEST: 'v' } }, {});
    expect(code).toBe(3);
    await expect(runStdio({ spec: stdio(), command: '/no/such/binary', args: [] }, {})).rejects.toThrow(/Could not start/);
  });

  /** Sends JSON-RPC lines to the bridge and collects what it writes back. */
  function bridgeIo() {
    const stdin = new PassThrough();
    const stdout = new PassThrough();
    const lines: Array<Record<string, unknown>> = [];
    let buffer = '';
    stdout.on('data', (chunk: Buffer) => {
      buffer += chunk.toString();
      for (let i = buffer.indexOf('\n'); i >= 0; i = buffer.indexOf('\n')) {
        lines.push(JSON.parse(buffer.slice(0, i)));
        buffer = buffer.slice(i + 1);
      }
    });
    const send = (m: object) => stdin.write(`${JSON.stringify(m)}\n`);
    const reply = async (id: number) => {
      for (let i = 0; i < 200; i++) {
        const hit = lines.find((l) => l.id === id);
        if (hit) return hit;
        await new Promise((r) => setTimeout(r, 10));
      }
      throw new Error(`no reply to ${id}`);
    };
    return { stdin, stdout, send, reply };
  }

  const INIT = {
    jsonrpc: '2.0',
    id: 1,
    method: 'initialize',
    params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 't', version: '0' } },
  };

  it('bridges an agent on stdio to a remote MCP server over HTTP', async () => {
    const webDir = await tempDir();
    await writeFile(join(webDir, 'index.html'), '<!doctype html><html><head></head><body></body></html>');
    const site = await startSiteServer({ webDir, seed: seedData(), port: 0 });
    try {
      const io = bridgeIo();
      const done = runBridge({ spec: http(`${site.url}mcp`), url: `${site.url}mcp`, headers: {} }, io);
      io.send(INIT);
      expect(((await io.reply(1)).result as { serverInfo: { name: string } }).serverInfo.name).toBe('keelson');
      io.send({ jsonrpc: '2.0', method: 'notifications/initialized' });
      io.send({ jsonrpc: '2.0', id: 2, method: 'tools/list' });
      const tools = ((await io.reply(2)).result as { tools: Array<{ name: string }> }).tools.map((t) => t.name);
      expect(tools).toContain('recall');
      io.stdin.end();
      await done;
    } finally {
      await site.close();
    }
  });

  it('adds the resolved headers to remote requests and reports remote failures to the agent', async () => {
    const seen: Array<string | undefined> = [];
    const remote = createHttpServer((req, res) => {
      seen.push(req.headers['api-key'] as string | undefined);
      res.writeHead(500).end('down');
    });
    await new Promise<void>((r) => remote.listen(0, '127.0.0.1', r));
    const url = `http://127.0.0.1:${(remote.address() as AddressInfo).port}/mcp`;
    try {
      const io = bridgeIo();
      const done = runBridge({ spec: http(url), url, headers: { 'Api-Key': 'resolved-value' } }, io);
      io.send(INIT);
      const reply = await io.reply(1);
      expect(reply.error).toMatchObject({ code: -32000, message: expect.stringMatching(/Remote server error/) });
      expect(seen[0]).toBe('resolved-value');
      io.stdin.end();
      await done;
    } finally {
      remote.close();
    }
  });
});
