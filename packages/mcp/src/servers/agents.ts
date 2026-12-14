import { stat } from 'node:fs/promises';
import { join } from 'node:path';
import { KeelsonError } from '@keelson/core';
import type { AgentId, ServersHome } from './config.js';

/** What sync writes for one server in an agent's config. */
export type Entry = { kind: 'stdio'; command: string; args: string[]; env?: Record<string, string> } | { kind: 'http'; url: string };

/**
 * One agent's MCP config file. `entries` lists every server already in the
 * file (ours and the user's) as comparable text; `write` returns the new
 * file with `desired` in place and `drop` removed, leaving the rest alone.
 */
export interface AgentDef {
  id: AgentId;
  label: string;
  file(h: ServersHome, env: NodeJS.ProcessEnv): string;
  installed(h: ServersHome, env: NodeJS.ProcessEnv): Promise<boolean>;
  entries(text: string | null): Map<string, string>;
  render(entry: Entry): string;
  write(text: string | null, desired: Map<string, Entry>, drop: Set<string>): string;
}

const exists = (p: string) =>
  stat(p).then(
    () => true,
    () => false,
  );

type Json = Record<string, unknown>;

/** Claude Code (~/.claude.json) and Cursor (~/.cursor/mcp.json) keep servers under `mcpServers`. */
function jsonAgent(
  id: AgentId,
  label: string,
  file: (h: ServersHome) => string,
  installed: (h: ServersHome) => Promise<boolean>,
  shape: (e: Entry) => Json,
): AgentDef {
  const parse = (text: string | null): Json => {
    if (text === null || text.trim() === '') return {};
    let doc: unknown;
    try {
      doc = JSON.parse(text);
    } catch {
      throw new KeelsonError('VALIDATION', `${label} config is not valid JSON; fix it before syncing`);
    }
    if (typeof doc !== 'object' || doc === null || Array.isArray(doc))
      throw new KeelsonError('VALIDATION', `${label} config is not a JSON object`);
    const servers = (doc as Json).mcpServers;
    if (servers !== undefined && (typeof servers !== 'object' || servers === null || Array.isArray(servers))) {
      throw new KeelsonError('VALIDATION', `${label} config has an mcpServers value that is not an object`);
    }
    return doc as Json;
  };
  const render = (e: Entry) => JSON.stringify(shape(e), null, 2);
  return {
    id,
    label,
    file,
    installed,
    render,
    entries: (text) => {
      const servers = (parse(text).mcpServers ?? {}) as Json;
      return new Map(Object.entries(servers).map(([k, v]) => [k, JSON.stringify(v, null, 2)]));
    },
    write: (text, desired, drop) => {
      const doc = parse(text);
      const servers = { ...((doc.mcpServers ?? {}) as Json) };
      for (const name of drop) delete servers[name];
      for (const [name, e] of desired) servers[name] = shape(e);
      doc.mcpServers = servers;
      return `${JSON.stringify(doc, null, 2)}\n`;
    },
  };
}

const claude = jsonAgent(
  'claude',
  'Claude Code',
  (h) => join(h.userHome, '.claude.json'),
  (h) => exists(join(h.userHome, '.claude.json')),
  (e) => (e.kind === 'stdio' ? { type: 'stdio', command: e.command, args: e.args, env: { ...e.env } } : { type: 'http', url: e.url }),
);

const cursor = jsonAgent(
  'cursor',
  'Cursor',
  (h) => join(h.userHome, '.cursor', 'mcp.json'),
  (h) => exists(join(h.userHome, '.cursor')),
  (e) => (e.kind === 'stdio' ? { command: e.command, args: e.args, ...(e.env && { env: e.env }) } : { url: e.url }),
);

/*
 * Codex (~/.codex/config.toml). Rather than rewrite the user's TOML (and
 * lose comments), sync owns one marked block at the end of the file. JSON
 * string escapes are valid TOML basic-string escapes.
 */
const BEGIN = '# >>> keelson sync (managed; edit ~/.keelson/servers.json instead) >>>';
const END = '# <<< keelson sync <<<';
const TABLE = /^\s*\[\s*mcp_servers\s*\.\s*(?:"([^"]+)"|'([^']+)'|([A-Za-z0-9_-]+))\s*\]\s*(?:#.*)?$/;

const q = (s: string) => JSON.stringify(s);

function splitBlock(text: string): { outside: string; block: string } {
  const start = text.indexOf(BEGIN);
  if (start < 0) return { outside: text, block: '' };
  const endAt = text.indexOf(END, start);
  const stop = endAt < 0 ? text.length : endAt + END.length;
  return { outside: text.slice(0, start) + text.slice(stop), block: text.slice(start + BEGIN.length, endAt < 0 ? text.length : endAt) };
}

/** `[mcp_servers.<name>]` tables (not sub-tables like `.env`) with their bodies, trimmed. */
function tomlTables(text: string): Map<string, string> {
  const out = new Map<string, string>();
  let name: string | null = null;
  let body: string[] = [];
  const flush = () => {
    if (name !== null) out.set(name, body.join('\n').trim());
  };
  for (const line of text.split(/\r?\n/)) {
    if (/^\s*\[/.test(line)) {
      flush();
      const m = TABLE.exec(line);
      name = m ? ((m[1] ?? m[2] ?? m[3]) as string) : null;
      body = [];
    } else if (name !== null) body.push(line);
  }
  flush();
  return out;
}

const tomlEnv = (env: Record<string, string> | undefined) =>
  env && Object.keys(env).length
    ? `\nenv = { ${Object.entries(env)
        .map(([k, v]) => `${q(k)} = ${q(v)}`)
        .join(', ')} }`
    : '';

const codexRender = (e: Entry) =>
  e.kind === 'stdio' ? `command = ${q(e.command)}\nargs = [${e.args.map(q).join(', ')}]${tomlEnv(e.env)}` : `url = ${q(e.url)}`;

const codex: AgentDef = {
  id: 'codex',
  label: 'Codex',
  file: (h, env) => join(env.CODEX_HOME || join(h.userHome, '.codex'), 'config.toml'),
  installed: (h, env) => exists(env.CODEX_HOME || join(h.userHome, '.codex')),
  render: codexRender,
  entries: (text) => {
    const { outside, block } = splitBlock(text ?? '');
    return new Map([...tomlTables(outside), ...tomlTables(block)]);
  },
  write: (text, desired) => {
    // The block is rebuilt from `desired`, so dropped servers simply disappear.
    const outside = splitBlock(text ?? '').outside.replace(/\s+$/, '');
    if (desired.size === 0) return outside ? `${outside}\n` : '';
    const tables = [...desired].map(([name, e]) => `[mcp_servers.${name}]\n${codexRender(e)}`).join('\n\n');
    return `${outside ? `${outside}\n\n` : ''}${BEGIN}\n# Keep this block at the end of the file.\n${tables}\n${END}\n`;
  },
};

export const AGENTS: readonly AgentDef[] = [claude, codex, cursor];
