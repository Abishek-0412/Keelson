import { describe, expect, it } from 'vitest';
import { setups } from '../src/screens/Connect';

const DESKTOP = {
  command: 'C:\\Users\\Ana\\AppData\\Local\\Programs\\Keelson\\Keelson.exe',
  args: ['C:\\Program Files\\Keelson\\resources\\keelson\\cli.mjs', '--project-dir', 'C:\\code\\my app'],
  env: { ELECTRON_RUN_AS_NODE: '1' },
  projectDir: 'C:\\code\\my app',
};

describe('Connect page settings', () => {
  const byId = Object.fromEntries(setups(DESKTOP).map((s) => [s.id, s.code]));

  it('covers the common agents and any other one', () => {
    expect(Object.keys(byId)).toEqual(['claude', 'codex', 'cursor', 'vscode', 'other']);
  });

  it('quotes paths with spaces in the Claude Code command and passes the environment', () => {
    expect(byId.claude).toBe(
      `claude mcp add keelson --env ELECTRON_RUN_AS_NODE=1 -- "${DESKTOP.command}" "${DESKTOP.args[0]}" "--project-dir" "C:\\code\\my app"`,
    );
  });

  it('writes valid JSON for Cursor and VS Code, with the same command, arguments and environment', () => {
    const cursor = JSON.parse(byId.cursor as string).mcpServers.keelson;
    const vscode = JSON.parse(byId.vscode as string).servers.keelson;
    expect(cursor).toEqual({ command: DESKTOP.command, args: DESKTOP.args, env: DESKTOP.env });
    expect(vscode).toEqual({ type: 'stdio', ...cursor });
  });

  it('escapes Windows paths in the Codex TOML', () => {
    expect(byId.codex).toContain('[mcp_servers.keelson]');
    expect(byId.codex).toContain(`command = ${JSON.stringify(DESKTOP.command)}`);
    expect(byId.codex).toContain('env = { "ELECTRON_RUN_AS_NODE" = "1" }');
  });

  it('leaves out the environment when there is none (keelson-mcp ui from a clone)', () => {
    const plain = setups({ command: 'node', args: ['/k/cli.js', '--project-dir', '/p'], env: {}, projectDir: '/p' });
    const claude = plain.find((s) => s.id === 'claude')?.code;
    expect(claude).toBe('claude mcp add keelson -- "node" "/k/cli.js" "--project-dir" "/p"');
    expect(plain.find((s) => s.id === 'codex')?.code).not.toContain('env');
    expect(JSON.parse(plain.find((s) => s.id === 'cursor')?.code as string).mcpServers.keelson.env).toBeUndefined();
  });
});
