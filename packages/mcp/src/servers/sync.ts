import { KeelsonError } from '@keelson/core';
import { AGENTS, type AgentDef, type Entry } from './agents.js';
import {
  AGENT_IDS,
  type AgentId,
  ConflictError,
  type ServerSpec,
  type ServersConfig,
  type ServersHome,
  loadConfig,
  needsLauncher,
  readText,
  stateFile,
  versionOfText,
  writeAtomic,
} from './config.js';

/** How agents start `keelson-mcp run <name>`: e.g. node + the absolute path of cli.js. */
export interface Launcher {
  command: string;
  args: string[];
  /** Extra environment, e.g. ELECTRON_RUN_AS_NODE=1 when the desktop app's own binary runs the CLI. */
  env?: Record<string, string>;
}

export interface SyncContext {
  home: ServersHome;
  launcher: Launcher;
  env?: NodeJS.ProcessEnv;
}

export type ChangeAction = 'add' | 'update' | 'remove' | 'keep' | 'conflict';

export interface Change {
  name: string;
  action: ChangeAction;
  /** The entry as it is in the agent's file now (comparable text). */
  before?: string;
  /** The entry sync would write. */
  after?: string;
}

export interface AgentPlan {
  id: AgentId;
  label: string;
  file: string;
  status: 'ready' | 'not-installed' | 'unreadable';
  message?: string;
  /** Version of the agent's file this plan was made from; apply refuses if it changed. */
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

interface SyncState {
  managed: Partial<Record<AgentId, string[]>>;
}

async function loadState(ctx: SyncContext): Promise<SyncState> {
  try {
    const raw = JSON.parse((await readText(stateFile(ctx.home))) ?? '{}') as Partial<SyncState>;
    const managed: SyncState['managed'] = {};
    for (const id of AGENT_IDS) {
      const names = raw.managed?.[id];
      if (Array.isArray(names)) managed[id] = names.filter((n): n is string => typeof n === 'string');
    }
    return { managed };
  } catch {
    return { managed: {} };
  }
}

export function entryFor(name: string, spec: ServerSpec, launcher: Launcher): Entry {
  if (!needsLauncher(spec) && spec.transport === 'http') return { kind: 'http', url: spec.url };
  const entry: Entry = { kind: 'stdio', command: launcher.command, args: [...launcher.args, 'run', name] };
  return launcher.env && Object.keys(launcher.env).length ? { ...entry, env: launcher.env } : entry;
}

function desiredFor(agent: AgentDef, config: ServersConfig, launcher: Launcher): Map<string, Entry> {
  const out = new Map<string, Entry>();
  for (const [name, spec] of Object.entries(config.servers)) {
    if (spec.enabled && spec.agents.includes(agent.id)) out.set(name, entryFor(name, spec, launcher));
  }
  return out;
}

interface Planned {
  plan: AgentPlan;
  text: string | null;
  desired: Map<string, Entry>;
  drop: Set<string>;
}

async function planAgent(ctx: SyncContext, agent: AgentDef, config: ServersConfig, state: SyncState): Promise<Planned> {
  const env = ctx.env ?? process.env;
  const file = agent.file(ctx.home, env);
  const base = { id: agent.id, label: agent.label, file, changes: [] as Change[] };
  const none = { desired: new Map<string, Entry>(), drop: new Set<string>() };
  if (!(await agent.installed(ctx.home, env))) {
    return { plan: { ...base, status: 'not-installed', version: versionOfText(null) }, text: null, ...none };
  }

  let text: string | null;
  let existing: Map<string, string>;
  try {
    text = await readText(file, 32 * 1024 * 1024);
    existing = agent.entries(text);
  } catch (e) {
    const message = e instanceof KeelsonError ? e.message : `Cannot read ${file}`;
    return { plan: { ...base, status: 'unreadable', message, version: versionOfText(null) }, text: null, ...none };
  }

  const managed = new Set(state.managed[agent.id] ?? []);
  const wanted = desiredFor(agent, config, ctx.launcher);
  const desired = new Map<string, Entry>();
  const changes: Change[] = [];

  for (const [name, entry] of wanted) {
    const before = existing.get(name);
    const after = agent.render(entry);
    if (before !== undefined && !managed.has(name)) {
      // The user already has a server with this name; never overwrite it.
      changes.push({ name, action: 'conflict', before, after });
      continue;
    }
    desired.set(name, entry);
    changes.push({
      name,
      action: before === undefined ? 'add' : before === after ? 'keep' : 'update',
      ...(before ? { before } : {}),
      after,
    });
  }
  const drop = new Set<string>();
  for (const name of managed) {
    if (wanted.has(name)) continue;
    drop.add(name);
    const before = existing.get(name);
    if (before !== undefined) changes.push({ name, action: 'remove', before });
  }

  changes.sort((a, b) => a.name.localeCompare(b.name));
  return { plan: { ...base, status: 'ready', version: versionOfText(text), changes }, text, desired, drop };
}

/** What sync would change in each agent's config, without writing anything. */
export async function planSync(ctx: SyncContext): Promise<SyncPlan> {
  const { config, version } = await loadConfig(ctx.home);
  const state = await loadState(ctx);
  const agents = await Promise.all(AGENTS.map((a) => planAgent(ctx, a, config, state)));
  return { configVersion: version, agents: agents.map((a) => a.plan) };
}

export const pendingChanges = (p: AgentPlan) =>
  p.changes.filter((c) => c.action === 'add' || c.action === 'update' || c.action === 'remove').length;

/**
 * Writes the planned changes for the chosen agents. `versions` are the file
 * versions from the plan the user reviewed: if a file (or servers.json)
 * changed since, nothing is written and a ConflictError asks for a new preview.
 * The previous file is kept as `<file>.keelson.bak`.
 */
export async function applySync(
  ctx: SyncContext,
  request: { configVersion: string; versions: Partial<Record<AgentId, string>> },
): Promise<SyncResult[]> {
  const { config, version } = await loadConfig(ctx.home);
  if (version !== request.configVersion) throw new ConflictError('servers.json changed since the preview');
  const state = await loadState(ctx);
  const chosen = AGENTS.filter((a) => request.versions[a.id] !== undefined);
  const planned = await Promise.all(chosen.map((a) => planAgent(ctx, a, config, state)));

  for (const p of planned) {
    if (p.plan.status !== 'ready') throw new KeelsonError('VALIDATION', `${p.plan.label}: ${p.plan.message ?? 'not installed'}`);
    if (p.plan.version !== request.versions[p.plan.id]) throw new ConflictError(`${p.plan.label} config changed since the preview`);
  }

  const results: SyncResult[] = [];
  for (const p of planned) {
    const agent = AGENTS.find((a) => a.id === p.plan.id) as AgentDef;
    const written = pendingChanges(p.plan);
    let backup: string | null = null;
    if (written > 0) {
      const next = agent.write(p.text, p.desired, p.drop);
      if (p.text !== null) {
        backup = `${p.plan.file}.keelson.bak`;
        await writeAtomic(backup, p.text);
      }
      await writeAtomic(p.plan.file, next);
    }
    state.managed[agent.id] = [...p.desired.keys()];
    results.push({ id: agent.id, label: agent.label, written, backup });
  }
  await writeAtomic(stateFile(ctx.home), `${JSON.stringify(state, null, 2)}\n`);
  return results;
}
