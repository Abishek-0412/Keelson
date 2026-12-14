/**
 * Client for the Servers page API on `keelson ui` (see
 * packages/mcp/src/servers). Shapes mirror the server; it validates every
 * write, so the page only shapes input and shows its answers.
 */

export const AGENTS = [
  { id: 'claude', label: 'Claude Code' },
  { id: 'codex', label: 'Codex' },
  { id: 'cursor', label: 'Cursor' },
] as const;
export type AgentId = (typeof AGENTS)[number]['id'];

interface Common {
  description?: string;
  enabled: boolean;
  agents: AgentId[];
}
export type ServerSpec =
  | ({ transport: 'stdio'; command: string; args: string[]; env: Record<string, string> } & Common)
  | ({ transport: 'http'; url: string; headers: Record<string, string> } & Common);

export interface ServersConfig {
  version: 1;
  servers: Record<string, ServerSpec>;
}

export interface Loaded {
  version: string;
  config: ServersConfig;
  file: string;
  /** Names defined in secrets.env (never values). */
  secrets: string[];
  secretsError?: string;
  presets: Record<string, { label: string; spec: ServerSpec }>;
}

export type ChangeAction = 'add' | 'update' | 'remove' | 'keep' | 'conflict';
export interface Change {
  name: string;
  action: ChangeAction;
  before?: string;
  after?: string;
}
export interface AgentPlan {
  id: AgentId;
  label: string;
  file: string;
  status: 'ready' | 'not-installed' | 'unreadable';
  message?: string;
  version: string;
  changes: Change[];
}
export interface SyncPlan {
  configVersion: string;
  agents: AgentPlan[];
}
export interface SyncResult {
  id: AgentId;
  label: string;
  written: number;
  backup: string | null;
}

/** A refused write; `conflict` means a file changed since it was read. */
export class ServersApiError extends Error {
  constructor(
    message: string,
    readonly conflict: boolean,
  ) {
    super(message);
  }
}

/** A JSON caller for the local dashboard API, with the page token. Errors carry the server's message. */
export function localCaller(token: string, fetchImpl: typeof fetch = (...a) => fetch(...a)) {
  return async function call<T>(path: string, init: RequestInit = {}): Promise<T> {
    let res: Response;
    try {
      res = await fetchImpl(path, { ...init, headers: { 'x-keelson-token': token, 'content-type': 'application/json' } });
    } catch {
      throw new ServersApiError('Cannot reach keelson ui. Is it still running?', false);
    }
    const body = (await res.json().catch(() => ({}))) as { message?: string };
    if (!res.ok) throw new ServersApiError(body.message ?? `Request failed (${res.status})`, res.status === 409);
    return body as T;
  };
}

export function serversApi(token: string, fetchImpl: typeof fetch = (...a) => fetch(...a)) {
  const call = localCaller(token, fetchImpl);
  return {
    load: () => call<Loaded>('/api/servers'),
    save: async (version: string, config: ServersConfig) =>
      (await call<{ version: string }>('/api/servers', { method: 'PUT', body: JSON.stringify({ version, config }) })).version,
    plan: () => call<SyncPlan>('/api/sync'),
    connect: () => call<ConnectInfo>('/api/connect'),
    saveSecrets: async (values: Record<string, string>) =>
      (await call<{ names: string[] }>('/api/secrets', { method: 'PUT', body: JSON.stringify({ values }) })).names,
    apply: async (configVersion: string, versions: Partial<Record<AgentId, string>>) =>
      (await call<{ results: SyncResult[] }>('/api/sync', { method: 'POST', body: JSON.stringify({ configVersion, versions }) })).results,
  };
}
export type ServersClient = ReturnType<typeof serversApi>;

/** How an agent starts this project's memory server (GET /api/connect). */
export interface ConnectInfo {
  command: string;
  args: string[];
  env: Record<string, string>;
  projectDir: string;
}

const PLACEHOLDER = /\$\{([A-Za-z_][A-Za-z0-9_]*)\}/g;

/** Every `${NAME}` a server uses. */
export function placeholders(spec: ServerSpec): string[] {
  const values =
    spec.transport === 'stdio' ? [spec.command, ...spec.args, ...Object.values(spec.env)] : [spec.url, ...Object.values(spec.headers)];
  return [...new Set(values.flatMap((v) => [...v.matchAll(PLACEHOLDER)].map((m) => m[1] as string)))];
}

/** One line of the server's target, as a person would type it. */
export function summary(spec: ServerSpec): string {
  return spec.transport === 'stdio' ? [spec.command, ...spec.args].join(' ') : spec.url;
}

/** A remote URL with nothing to fill in is written as-is; the agent signs in itself. */
export const signsInItself = (spec: ServerSpec) =>
  spec.transport === 'http' && Object.keys(spec.headers).length === 0 && placeholders(spec).length === 0;

/** "KEY=value" (env) or "Name: value" (headers) lines ⇄ a record. Errors name the line. */
export function recordToLines(record: Record<string, string>, sep: '=' | ': '): string {
  return Object.entries(record)
    .map(([k, v]) => `${k}${sep}${v}`)
    .join('\n');
}

export function linesToRecord(text: string, sep: '=' | ':'): { record: Record<string, string>; error?: string } {
  const record: Record<string, string> = {};
  const lines = text.split('\n');
  for (const [i, raw] of lines.entries()) {
    const line = raw.trim();
    if (!line) continue;
    const at = line.indexOf(sep);
    if (at <= 0) return { record, error: `Line ${i + 1}: write ${sep === '=' ? 'NAME=value' : 'Header-Name: value'}` };
    record[line.slice(0, at).trim()] = line.slice(at + 1).trim();
  }
  return { record };
}

export const linesToList = (text: string) =>
  text
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);

export const pendingCount = (p: AgentPlan) => p.changes.filter((c) => c.action !== 'keep' && c.action !== 'conflict').length;
export const conflictCount = (p: AgentPlan) => p.changes.filter((c) => c.action === 'conflict').length;
