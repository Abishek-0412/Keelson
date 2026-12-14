import { createHash } from 'node:crypto';
import { chmod, mkdir, open, readFile, rename, stat } from 'node:fs/promises';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { KeelsonError, scanText } from '@keelson/core';
import { z } from 'zod';

/**
 * One list of MCP servers for every agent on this machine
 * (`~/.keelson/servers.json`). Secrets never live in it: values use
 * `${NAME}` placeholders, filled in by `keelson-mcp run` from the
 * environment or `~/.keelson/secrets.env` when an agent starts a server.
 */

export const AGENT_IDS = ['claude', 'codex', 'cursor'] as const;
export type AgentId = (typeof AGENT_IDS)[number];

export const MAX_SERVERS = 50;
const MAX_FILE = 256 * 1024;

const PLACEHOLDER = /\$\{([A-Za-z_][A-Za-z0-9_]*)\}/g;
const HAS_PLACEHOLDER = /\$\{[A-Za-z_][A-Za-z0-9_]*\}/;
const SECRET_NAME = /key|token|secret|passw|pwd|auth|credential/i;
const URL_CREDENTIALS = /\b[a-z][a-z0-9+.-]*:\/\/[^/\s:@]+:[^/\s@]+@/i;

/** Control characters (except tab and newline) and lone surrogates would not survive JSON and TOML untouched. */
const badChar = (ch: string) => {
  const c = ch.codePointAt(0) as number;
  return c < 9 || (c > 10 && c < 32) || c === 127 || (c >= 0xd800 && c <= 0xdfff);
};

const text = (max: number) =>
  z
    .string()
    .max(max)
    .refine((s) => ![...s].some(badChar), 'contains control characters');

/** Lowercase letters, digits and dashes: a valid key in JSON configs, a bare TOML key, and a tool-name prefix. */
export const ServerName = z.string().regex(/^[a-z][a-z0-9-]{0,31}$/, 'use lowercase letters, digits and dashes (max 32)');

const common = {
  description: text(200).optional(),
  enabled: z.boolean().default(true),
  agents: z
    .array(z.enum(AGENT_IDS))
    .max(AGENT_IDS.length)
    .default([...AGENT_IDS]),
};

const StdioServer = z.strictObject({
  transport: z.literal('stdio'),
  command: text(500).min(1),
  args: z.array(text(2000)).max(50).default([]),
  env: z.record(z.string().regex(/^[A-Za-z_][A-Za-z0-9_]*$/), text(2000)).default({}),
  ...common,
});

const HttpServer = z.strictObject({
  transport: z.literal('http'),
  url: text(2000).refine((u) => /^https?:\/\//.test(u), 'must start with https:// or http://'),
  headers: z.record(z.string().regex(/^[A-Za-z0-9-]{1,64}$/), text(4000)).default({}),
  ...common,
});

export const ServerSpec = z.discriminatedUnion('transport', [StdioServer, HttpServer]);
export type ServerSpec = z.infer<typeof ServerSpec>;

export const ServersConfig = z.strictObject({
  version: z.literal(1),
  servers: z.record(ServerName, ServerSpec).refine((s) => Object.keys(s).length <= MAX_SERVERS, `at most ${MAX_SERVERS} servers`),
});
export type ServersConfig = z.infer<typeof ServersConfig>;

/** A file changed between reading it and writing it; reload and try again. */
export class ConflictError extends Error {}

export const emptyConfig = (): ServersConfig => ({ version: 1, servers: {} });

/** Every `${NAME}` a server needs, in order of first use. */
export function placeholders(spec: ServerSpec): string[] {
  const values =
    spec.transport === 'stdio' ? [spec.command, ...spec.args, ...Object.values(spec.env)] : [spec.url, ...Object.values(spec.headers)];
  return [...new Set(values.flatMap((v) => [...v.matchAll(PLACEHOLDER)].map((m) => m[1] as string)))];
}

/**
 * Agents reach a server through `keelson-mcp run` when it needs values
 * filled in at start-up; a plain URL (no headers, no placeholders) is written
 * as-is so the agent can run its own sign-in (OAuth).
 */
export const needsLauncher = (spec: ServerSpec) =>
  spec.transport === 'stdio' || Object.keys(spec.headers).length > 0 || placeholders(spec).length > 0;

/** Refuses literal secrets so the file stays safe to read, back up or share. */
function checkSecrets(name: string, spec: ServerSpec): void {
  const fields: Array<[string, string, boolean]> =
    spec.transport === 'stdio'
      ? [
          ['command', spec.command, false],
          ...spec.args.map((a, i): [string, string, boolean] => [`args[${i}]`, a, false]),
          ...Object.entries(spec.env).map(([k, v]): [string, string, boolean] => [`env ${k}`, v, SECRET_NAME.test(k)]),
        ]
      : [
          ['url', spec.url, false],
          ...Object.entries(spec.headers).map(([k, v]): [string, string, boolean] => [`header ${k}`, v, SECRET_NAME.test(k)]),
        ];
  for (const [field, value, sensitive] of fields) {
    const literal = value.replace(PLACEHOLDER, '');
    const scan = scanText(literal);
    const leaks = scan.blocked.length > 0 || scan.warned.length > 0 || URL_CREDENTIALS.test(literal);
    if (leaks || (sensitive && !HAS_PLACEHOLDER.test(value))) {
      throw new KeelsonError(
        'SECRET_BLOCKED',
        `${name}: ${field} looks like a secret. Write a placeholder such as \${MY_KEY} and put the value in secrets.env.`,
      );
    }
  }
}

export function parseConfig(raw: unknown): ServersConfig {
  const parsed = ServersConfig.safeParse(raw);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    throw new KeelsonError('VALIDATION', `servers.json: ${issue?.path.join('.') || 'file'}: ${issue?.message ?? 'invalid'}`);
  }
  for (const [name, spec] of Object.entries(parsed.data.servers)) checkSecrets(name, spec);
  return parsed.data;
}

/** Where the servers list, secrets and sync state live. */
export interface ServersHome {
  dir: string;
  /** The user's home folder, where agent configs live. */
  userHome: string;
}

export function defaultHome(env: NodeJS.ProcessEnv = process.env): ServersHome {
  const userHome = homedir();
  return { dir: env.KEELSON_HOME || join(userHome, '.keelson'), userHome };
}

export const configFile = (h: ServersHome) => join(h.dir, 'servers.json');
export const secretsFile = (h: ServersHome) => join(h.dir, 'secrets.env');
export const stateFile = (h: ServersHome) => join(h.dir, 'sync-state.json');

export const versionOfText = (t: string | null) => (t === null ? 'none' : createHash('sha256').update(t).digest('base64url'));

export async function readText(file: string, max = MAX_FILE): Promise<string | null> {
  try {
    const info = await stat(file);
    if (info.size > max) throw new KeelsonError('LIMIT', `${file} is larger than ${Math.round(max / 1024)} KB`);
    return await readFile(file, 'utf8');
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw e;
  }
}

/** Temp file + fsync + rename, so a crash never leaves half a file. Keeps the old file's mode. */
export async function writeAtomic(file: string, content: string, fallbackMode = 0o600): Promise<void> {
  await mkdir(dirname(file), { recursive: true, mode: 0o700 });
  const mode = await stat(file).then(
    (s) => s.mode & 0o777,
    () => fallbackMode,
  );
  const tmp = `${file}.${process.pid}.${Date.now()}.tmp`;
  const handle = await open(tmp, 'wx', mode);
  try {
    await handle.writeFile(content, 'utf8');
    await handle.sync();
  } finally {
    await handle.close();
  }
  await chmod(tmp, mode);
  await rename(tmp, file);
}

export interface LoadedConfig {
  config: ServersConfig;
  version: string;
}

export async function loadConfig(h: ServersHome): Promise<LoadedConfig> {
  const raw = await readText(configFile(h));
  if (raw === null) return { config: emptyConfig(), version: versionOfText(null) };
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    throw new KeelsonError('VALIDATION', 'servers.json is not valid JSON');
  }
  return { config: parseConfig(json), version: versionOfText(raw) };
}

/** Saves the list if nobody changed it since `version` was read; returns the new version. */
export async function saveConfig(h: ServersHome, config: unknown, version: string): Promise<string> {
  const checked = parseConfig(config);
  const current = await readText(configFile(h));
  if (versionOfText(current) !== version) throw new ConflictError('servers.json changed since it was read');
  const out = `${JSON.stringify(checked, null, 2)}\n`;
  await writeAtomic(configFile(h), out);
  return versionOfText(out);
}

/**
 * Reads `NAME=value` lines from secrets.env. The file must be private to
 * this user (no group or other permissions), like an SSH key.
 */
export async function loadSecrets(h: ServersHome): Promise<Map<string, string>> {
  const file = secretsFile(h);
  const raw = await readText(file, 64 * 1024);
  const out = new Map<string, string>();
  if (raw === null) return out;
  if (process.platform !== 'win32' && ((await stat(file)).mode & 0o077) !== 0) {
    throw new KeelsonError('STORAGE', `${file} can be read by other users. Run: chmod 600 "${file}"`);
  }
  for (const line of raw.split(/\r?\n/)) {
    const m = /^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/.exec(line);
    if (!m || line.trimStart().startsWith('#')) continue;
    let value = m[2] as string;
    if (/^(["']).*\1$/.test(value)) value = value.slice(1, -1);
    out.set(m[1] as string, value);
  }
  return out;
}

const SECRET_KEY = /^[A-Za-z_][A-Za-z0-9_]*$/;

/**
 * Adds or replaces `NAME=value` lines in secrets.env (mode 0600). Other lines
 * are kept. Values are written quoted so loadSecrets reads them back exactly.
 */
export async function saveSecrets(h: ServersHome, values: Record<string, string>): Promise<string[]> {
  const entries = Object.entries(values);
  if (entries.length === 0 || entries.length > MAX_SERVERS * 4) throw new KeelsonError('VALIDATION', 'Send 1 to 200 secrets');
  for (const [name, value] of entries) {
    if (!SECRET_KEY.test(name) || name.length > 64) throw new KeelsonError('VALIDATION', `${name}: use letters, digits and _`);
    if (typeof value !== 'string' || value.length > 4000 || /[\r\n]/.test(value) || [...value].some(badChar)) {
      throw new KeelsonError('VALIDATION', `${name}: the value must be one line of text`);
    }
  }
  const file = secretsFile(h);
  const raw = (await readText(file, 64 * 1024)) ?? '';
  const pending = new Map(entries);
  const lines = raw.split(/\r?\n/).map((line) => {
    const name = /^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=/.exec(line)?.[1];
    if (!name || !pending.has(name)) return line;
    const value = pending.get(name) as string;
    pending.delete(name);
    return `${name}="${value}"`;
  });
  while (lines.length > 0 && lines.at(-1) === '') lines.pop();
  for (const [name, value] of pending) lines.push(`${name}="${value}"`);
  await writeAtomic(file, `${lines.join('\n')}\n`, 0o600);
  if (process.platform !== 'win32') await chmod(file, 0o600);
  return entries.map(([name]) => name);
}

/** Fills `${NAME}` from the process environment first, then secrets.env. Lists anything missing. */
export function resolve(value: string, env: NodeJS.ProcessEnv, secrets: Map<string, string>, missing: Set<string>): string {
  return value.replace(PLACEHOLDER, (_, name: string) => {
    const v = env[name] ?? secrets.get(name);
    if (v === undefined) {
      missing.add(name);
      return '';
    }
    return v;
  });
}

/** Starting points for common servers. Check each server's own docs; packages and URLs change. */
/** `${NAME}` placeholder text. */
const ref = (name: string) => '$'.concat('{', name, '}');

export const PRESETS: Record<string, { label: string; spec: ServerSpec }> = {
  postgres: {
    label: 'PostgreSQL',
    spec: {
      transport: 'stdio',
      command: 'npx',
      args: ['-y', '@modelcontextprotocol/server-postgres', ref('POSTGRES_URL')],
      env: {},
      description: 'Read-only SQL on one database',
      enabled: true,
      agents: [...AGENT_IDS],
    },
  },
  cloudwatch: {
    label: 'AWS CloudWatch',
    spec: {
      transport: 'stdio',
      command: 'uvx',
      args: ['awslabs.cloudwatch-mcp-server@latest'],
      env: { AWS_PROFILE: ref('AWS_PROFILE'), AWS_REGION: ref('AWS_REGION') },
      description: 'Logs, metrics and alarms',
      enabled: true,
      agents: [...AGENT_IDS],
    },
  },
  newrelic: {
    label: 'New Relic',
    spec: {
      transport: 'http',
      url: 'https://mcp.newrelic.com/mcp/',
      headers: { 'Api-Key': ref('NEW_RELIC_API_KEY') },
      description: 'APM, logs and NRQL queries',
      enabled: true,
      agents: [...AGENT_IDS],
    },
  },
  linear: {
    label: 'Linear',
    spec: {
      transport: 'http',
      url: 'https://mcp.linear.app/mcp',
      headers: {},
      description: 'Issues and projects (each agent signs in once)',
      enabled: true,
      agents: [...AGENT_IDS],
    },
  },
  rulewarden: {
    label: 'Rulewarden',
    spec: {
      transport: 'stdio',
      command: 'npx',
      args: ['-y', '@abishek-0412/rulewarden-mcp'],
      env: {},
      description: "The repo's rulewarden.yaml rules: read them before editing, check changes before finishing",
      enabled: true,
      agents: [...AGENT_IDS],
    },
  },
  notion: {
    label: 'Notion',
    spec: {
      transport: 'http',
      url: 'https://mcp.notion.com/mcp',
      headers: {},
      description: 'Pages and databases (each agent signs in once)',
      enabled: true,
      agents: [...AGENT_IDS],
    },
  },
};
