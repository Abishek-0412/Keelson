import { describe, expect, it } from 'vitest';
import { parseImport, serverName, toMcpJson } from '../src/lib/mcpjson';

const CLAUDE = JSON.stringify({
  mcpServers: {
    Postgres_DB: { command: 'npx', args: ['-y', '@modelcontextprotocol/server-postgres', 'postgresql://app:s3cret@db.local/app'] },
    linear: { type: 'http', url: 'https://mcp.linear.app/mcp', headers: { Authorization: 'Bearer lin_api_abc123def456ghi789' } },
    github: {
      command: 'docker',
      args: ['run', '-i', 'ghcr.io/github/github-mcp-server'],
      env: { GITHUB_PERSONAL_ACCESS_TOKEN: 'ghp_x', LOG_LEVEL: 'info' },
    },
    notion: { url: 'https://mcp.notion.com/mcp' },
    broken: 'nope',
    nothing: {},
  },
});

describe('import .mcp.json', () => {
  const { servers, skipped } = parseImport(CLAUDE);
  const byName = Object.fromEntries(servers.map((s) => [s.name, s]));

  it('reads command and URL servers, names them safely, and says what it skipped', () => {
    expect(Object.keys(byName)).toEqual(['postgres-db', 'linear', 'github', 'notion']);
    expect(skipped).toEqual(['broken: not a server entry', 'nothing: no command or URL']);
    expect(byName.notion?.spec).toEqual({
      transport: 'http',
      url: 'https://mcp.notion.com/mcp',
      headers: {},
      enabled: true,
      agents: ['claude', 'codex', 'cursor'],
    });
  });

  it('moves secrets out: a database URL with a password, a bearer token, a token env value', () => {
    expect(byName['postgres-db']?.spec).toMatchObject({ args: ['-y', '@modelcontextprotocol/server-postgres', '${POSTGRES_DB_URL}'] });
    expect(byName['postgres-db']?.secrets).toEqual({ POSTGRES_DB_URL: 'postgresql://app:s3cret@db.local/app' });
    expect(byName.linear?.spec).toMatchObject({ headers: { Authorization: 'Bearer ${LINEAR_AUTHORIZATION}' } });
    expect(byName.linear?.secrets).toEqual({ LINEAR_AUTHORIZATION: 'lin_api_abc123def456ghi789' });
    expect(byName.github?.spec).toMatchObject({
      env: { GITHUB_PERSONAL_ACCESS_TOKEN: '${GITHUB_PERSONAL_ACCESS_TOKEN}', LOG_LEVEL: 'info' },
    });
  });

  it('never reuses a secret name that secrets.env already has', () => {
    const again = parseImport(CLAUDE, ['GITHUB_PERSONAL_ACCESS_TOKEN']);
    const github = again.servers.find((s) => s.name === 'github');
    expect(Object.keys(github?.secrets ?? {})).toEqual(['GITHUB_GITHUB_PERSONAL_ACCESS_TOKEN']);
  });

  it('keeps existing ${NAME} placeholders and reads VS Code and disabled entries', () => {
    const vscode = parseImport(
      JSON.stringify({ servers: { db: { type: 'stdio', command: 'x', env: { API_KEY: '${API_KEY}' }, disabled: true } } }),
    ).servers[0];
    expect(vscode?.spec).toMatchObject({ env: { API_KEY: '${API_KEY}' }, enabled: false });
    expect(vscode?.secrets).toEqual({});
  });

  it('explains bad input', () => {
    expect(() => parseImport('{')).toThrow('not valid JSON');
    expect(() => parseImport('{"other":1}')).toThrow('No servers found');
  });

  it('cleans names into lowercase, dashes, a leading letter and 32 characters', () => {
    expect(serverName('My Server (prod)')).toBe('my-server-prod');
    expect(serverName('123')).toBe('mcp-123');
    expect(serverName('x'.repeat(40))).toHaveLength(32);
  });
});

describe('export', () => {
  it('writes a standard .mcp.json with placeholders, which imports back the same', () => {
    const { servers } = parseImport(CLAUDE);
    const config = { version: 1 as const, servers: Object.fromEntries(servers.map((s) => [s.name, s.spec])) };
    const out = toMcpJson(config);
    expect(out).not.toMatch(/s3cret|lin_api_|ghp_x/);
    expect(JSON.parse(out).mcpServers.linear).toEqual({
      type: 'http',
      url: 'https://mcp.linear.app/mcp',
      headers: { Authorization: 'Bearer ${LINEAR_AUTHORIZATION}' },
    });
    expect(parseImport(out).servers.map((s) => s.spec)).toEqual(servers.map((s) => s.spec));
  });
});
