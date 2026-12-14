import { AGENTS, type ServerSpec, type ServersConfig } from './servers';

/** One server found in an imported file, ready to add, with its secrets moved out. */
export interface ImportedServer {
  name: string;
  spec: ServerSpec;
  /** Placeholder name → value, for secrets.env. */
  secrets: Record<string, string>;
}

export interface ImportResult {
  servers: ImportedServer[];
  /** Entries that could not be read, with the reason. */
  skipped: string[];
}

const SECRET_NAME = /key|token|secret|passw|pwd|auth|credential/i;
const URL_CREDENTIALS = /\b[a-z][a-z0-9+.-]*:\/\/[^/\s:@]+:[^/\s@]+@/i;
const TOKEN_PREFIX = /^(sk-|ghp_|gho_|ghs_|github_pat_|xox[abpr]-|glpat-|AKIA|NRAK-|lin_api_|ntn_|secret_)/;
const HAS_PLACEHOLDER = /\$\{[A-Za-z_][A-Za-z0-9_]*\}/;
const AUTH_SCHEME = /^(Bearer|Basic|Token)\s+(\S.*)$/i;

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const strings = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);
const stringMap = (v: unknown) =>
  Object.fromEntries(Object.entries(isRecord(v) ? v : {}).filter((e): e is [string, string] => typeof e[1] === 'string'));

/** A value to move into secrets.env: secret-looking, or under a secret-sounding name, and not already a placeholder. */
const isSecret = (name: string, value: string) => !HAS_PLACEHOLDER.test(value) && (SECRET_NAME.test(name) || looksSecret(value));

function looksSecret(value: string): boolean {
  if (HAS_PLACEHOLDER.test(value)) return false;
  if (URL_CREDENTIALS.test(value) || TOKEN_PREFIX.test(value)) return true;
  return value.length >= 24 && !/[\s/\\.]/.test(value) && /[A-Za-z]/.test(value) && /\d/.test(value);
}

/** Server names are lowercase letters, digits and dashes, up to 32 characters. */
export function serverName(raw: string): string {
  const name = raw
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 32);
  return /^[a-z]/.test(name) ? name : `mcp-${name}`.slice(0, 32).replace(/-+$/, '');
}

const envName = (...parts: string[]) =>
  parts
    .join('_')
    .toUpperCase()
    .replace(/[^A-Z0-9_]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .replace(/^(\d)/, '_$1');

/**
 * Reads `.mcp.json` (Claude Code, Cursor, Claude Desktop), VS Code's `mcp.json`
 * or a Keelson `servers.json`. Secret-looking values become `${NAME}`
 * placeholders; `taken` lists secret names already in secrets.env, which are
 * not reused so another server's value is never overwritten.
 */
export function parseImport(text: string, taken: string[] = []): ImportResult {
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    throw new Error('This is not valid JSON.');
  }
  const map = isRecord(json) ? (json.mcpServers ?? json.servers ?? json['mcp.servers']) : undefined;
  if (!isRecord(map)) throw new Error('No servers found. Expected an "mcpServers" or "servers" object.');

  const used = new Set(taken);
  const result: ImportResult = { servers: [], skipped: [] };
  const names = new Set<string>();

  for (const [rawName, entry] of Object.entries(map)) {
    if (!isRecord(entry)) {
      result.skipped.push(`${rawName}: not a server entry`);
      continue;
    }
    let name = serverName(rawName);
    for (let i = 2; names.has(name); i++) name = `${serverName(rawName).slice(0, 29)}-${i}`;
    names.add(name);

    const secrets: Record<string, string> = {};
    const keep = (preferred: string, value: string) => {
      let key = envName(preferred);
      if (used.has(key)) key = envName(name, preferred);
      for (let i = 2; used.has(key); i++) key = envName(name, preferred, String(i));
      used.add(key);
      secrets[key] = value;
      return `\${${key}}`;
    };
    const common = { enabled: entry.disabled !== true, agents: AGENTS.map((a) => a.id) };

    const url = typeof entry.url === 'string' ? entry.url : typeof entry.serverUrl === 'string' ? entry.serverUrl : undefined;
    if (entry.transport === 'http' || url) {
      if (!url || !/^https?:\/\//.test(url)) {
        result.skipped.push(`${rawName}: the URL must start with https:// or http://`);
        continue;
      }
      const headers: Record<string, string> = {};
      for (const [k, v] of Object.entries(stringMap(entry.headers))) {
        const scheme = AUTH_SCHEME.exec(v);
        if (scheme && !HAS_PLACEHOLDER.test(v)) headers[k] = `${scheme[1]} ${keep(`${name}_${k}`, scheme[2] as string)}`;
        else headers[k] = isSecret(k, v) ? keep(`${name}_${k}`, v) : v;
      }
      result.servers.push({
        name,
        spec: { transport: 'http', url: looksSecret(url) ? keep(`${name}_url`, url) : url, headers, ...common },
        secrets,
      });
      continue;
    }

    if (typeof entry.command !== 'string' || !entry.command) {
      result.skipped.push(`${rawName}: no command or URL`);
      continue;
    }
    const env: Record<string, string> = {};
    for (const [k, v] of Object.entries(stringMap(entry.env))) env[k] = isSecret(k, v) ? keep(k, v) : v;
    const args = strings(entry.args).map((a, i) =>
      looksSecret(a) ? keep(`${name}_${URL_CREDENTIALS.test(a) ? 'url' : `arg${i + 1}`}`, a) : a,
    );
    result.servers.push({ name, spec: { transport: 'stdio', command: entry.command, args, env, ...common }, secrets });
  }
  return result;
}

/** The list as a standard `.mcp.json`. Placeholders stay as `${NAME}`; secret values are never included. */
export function toMcpJson(config: ServersConfig): string {
  const mcpServers = Object.fromEntries(
    Object.entries(config.servers).map(([name, s]) => [
      name,
      s.transport === 'stdio'
        ? { command: s.command, ...(s.args.length > 0 && { args: s.args }), ...(Object.keys(s.env).length > 0 && { env: s.env }) }
        : { type: 'http', url: s.url, ...(Object.keys(s.headers).length > 0 && { headers: s.headers }) },
    ]),
  );
  return `${JSON.stringify({ mcpServers }, null, 2)}\n`;
}
