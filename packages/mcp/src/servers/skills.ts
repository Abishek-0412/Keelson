import { lstat, mkdir, open, readdir, readlink, stat, symlink, unlink } from 'node:fs/promises';
import { dirname, isAbsolute, join, resolve as resolvePath } from 'node:path';
import { ThroughlineError } from '@throughline/core';
import { z } from 'zod';
import { AGENT_IDS, type AgentId, ConflictError, type ServersHome, readText, versionOfText, writeAtomic } from './config.js';
import type { AgentPlan, Change } from './sync.js';

/**
 * One set of skills for every agent on this machine (`~/.throughline/skills.json`).
 * Each source is a folder of skills (`<source>/<name>/SKILL.md`); sync links
 * every skill into each agent's own skills folder, so editing a skill in its
 * source updates it for all agents at once.
 */

export const MAX_SOURCES = 20;

const controlChars = (s: string) => [...s].some((ch) => (ch.codePointAt(0) as number) < 32 || ch.codePointAt(0) === 127);

export const SkillsConfig = z.strictObject({
  version: z.literal(1),
  sources: z
    .array(
      z
        .string()
        .min(1)
        .max(1000)
        .refine((s) => isAbsolute(s), 'must be an absolute folder path')
        .refine((s) => !controlChars(s), 'contains control characters'),
    )
    .max(MAX_SOURCES)
    .refine((s) => new Set(s).size === s.length, 'lists the same folder twice'),
  agents: z
    .array(z.enum(AGENT_IDS))
    .max(AGENT_IDS.length)
    .default([...AGENT_IDS]),
});
export type SkillsConfig = z.infer<typeof SkillsConfig>;

export const skillsFile = (h: ServersHome) => join(h.dir, 'skills.json');
export const skillsStateFile = (h: ServersHome) => join(h.dir, 'skills-state.json');

const emptyConfig = (): SkillsConfig => ({ version: 1, sources: [], agents: [...AGENT_IDS] });

export function parseSkillsConfig(raw: unknown): SkillsConfig {
  const parsed = SkillsConfig.safeParse(raw);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    throw new ThroughlineError('VALIDATION', `skills.json: ${issue?.path.join('.') || 'file'}: ${issue?.message ?? 'invalid'}`);
  }
  return { ...parsed.data, sources: parsed.data.sources.map((s) => resolvePath(s)) };
}

export async function loadSkillsConfig(h: ServersHome): Promise<{ config: SkillsConfig; version: string }> {
  const raw = await readText(skillsFile(h));
  if (raw === null) return { config: emptyConfig(), version: versionOfText(null) };
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    throw new ThroughlineError('VALIDATION', 'skills.json is not valid JSON');
  }
  return { config: parseSkillsConfig(json), version: versionOfText(raw) };
}

/** Saves the config if nobody changed it since `version` was read; returns the new version. */
export async function saveSkillsConfig(h: ServersHome, config: unknown, version: string): Promise<string> {
  const checked = parseSkillsConfig(config);
  const current = await readText(skillsFile(h));
  if (versionOfText(current) !== version) throw new ConflictError('skills.json changed since it was read');
  const out = `${JSON.stringify(checked, null, 2)}\n`;
  await writeAtomic(skillsFile(h), out);
  return versionOfText(out);
}

/** A skill folder name every agent accepts and that is safe as a path segment. */
const SKILL_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;

export interface Skill {
  name: string;
  source: string;
  /** `<source>/<name>`: what each agent's link points to. */
  path: string;
  description?: string;
}

export interface SkippedSkill {
  name: string;
  source: string;
  reason: string;
}

/** `description:` from SKILL.md front matter; agents use it to decide when to load the skill. */
async function readDescription(file: string): Promise<string | undefined> {
  const handle = await open(file, 'r');
  try {
    const buf = Buffer.alloc(8192);
    const { bytesRead } = await handle.read(buf, 0, buf.length, 0);
    const text = buf.subarray(0, bytesRead).toString('utf8').replace(/\r\n/g, '\n');
    const front = /^---\n([\s\S]*?)\n---/.exec(text)?.[1];
    const line = front && /^description:\s*(.+)$/m.exec(front)?.[1]?.trim();
    return line ? line.replace(/^(["'])(.*)\1$/, '$2').slice(0, 300) : undefined;
  } finally {
    await handle.close();
  }
}

const isFile = (p: string) =>
  stat(p).then(
    (s) => s.isFile(),
    () => false,
  );

/** Every skill in the sources, in order; a name found twice keeps the first. */
export async function discoverSkills(config: SkillsConfig): Promise<{ skills: Skill[]; skipped: SkippedSkill[] }> {
  const skills: Skill[] = [];
  const skipped: SkippedSkill[] = [];
  const seen = new Map<string, string>();
  for (const source of config.sources) {
    let entries: string[];
    try {
      entries = (await readdir(source)).sort();
    } catch {
      skipped.push({ name: '', source, reason: 'Folder not found or not readable' });
      continue;
    }
    for (const name of entries) {
      if (name.startsWith('.')) continue;
      const path = join(source, name);
      const isDir = await stat(path).then(
        (s) => s.isDirectory(),
        () => false,
      );
      if (!isDir) continue;
      if (!SKILL_NAME.test(name)) {
        skipped.push({ name, source, reason: 'Folder name must be letters, digits, dots, dashes or underscores (max 64)' });
        continue;
      }
      const skillMd = join(path, 'SKILL.md');
      if (!(await isFile(skillMd))) {
        skipped.push({ name, source, reason: 'No SKILL.md in this folder' });
        continue;
      }
      const first = seen.get(name);
      if (first !== undefined) {
        skipped.push({ name, source, reason: `Same name as a skill in ${first}` });
        continue;
      }
      seen.set(name, source);
      const description = await readDescription(skillMd).catch(() => undefined);
      skills.push({ name, source, path, ...(description ? { description } : {}) });
    }
  }
  return { skills, skipped };
}

interface SkillsAgent {
  id: AgentId;
  label: string;
  dir(h: ServersHome, env: NodeJS.ProcessEnv): string;
  installed(h: ServersHome, env: NodeJS.ProcessEnv): Promise<boolean>;
}

const exists = (p: string) =>
  stat(p).then(
    () => true,
    () => false,
  );

const codexHome = (h: ServersHome, env: NodeJS.ProcessEnv) => env.CODEX_HOME || join(h.userHome, '.codex');

/** Where each agent looks for user-level skills. */
export const SKILL_AGENTS: readonly SkillsAgent[] = [
  {
    id: 'claude',
    label: 'Claude Code',
    dir: (h) => join(h.userHome, '.claude', 'skills'),
    installed: (h) => exists(join(h.userHome, '.claude')),
  },
  {
    id: 'codex',
    label: 'Codex',
    dir: (h, env) => join(codexHome(h, env), 'skills'),
    installed: (h, env) => exists(codexHome(h, env)),
  },
  {
    id: 'cursor',
    label: 'Cursor',
    dir: (h) => join(h.userHome, '.cursor', 'skills'),
    installed: (h) => exists(join(h.userHome, '.cursor')),
  },
];

export interface SkillsContext {
  home: ServersHome;
  env?: NodeJS.ProcessEnv;
}

export interface SkillsPlan {
  configVersion: string;
  skills: Skill[];
  skipped: SkippedSkill[];
  agents: AgentPlan[];
}

export interface SkillsResult {
  id: AgentId;
  label: string;
  written: number;
}

interface SkillsState {
  managed: Partial<Record<AgentId, string[]>>;
}

async function loadState(h: ServersHome): Promise<SkillsState> {
  try {
    const raw = JSON.parse((await readText(skillsStateFile(h))) ?? '{}') as Partial<SkillsState>;
    const managed: SkillsState['managed'] = {};
    for (const id of AGENT_IDS) {
      const names = raw.managed?.[id];
      if (Array.isArray(names)) managed[id] = names.filter((n): n is string => typeof n === 'string' && SKILL_NAME.test(n));
    }
    return { managed };
  } catch {
    return { managed: {} };
  }
}

/** What is at `<agent dir>/<name>` now: nothing, a link (and where it points), or a real file or folder. */
type Found = { kind: 'none' } | { kind: 'link'; target: string } | { kind: 'other' };

async function inspect(path: string): Promise<Found> {
  try {
    const info = await lstat(path);
    if (!info.isSymbolicLink()) return { kind: 'other' };
    return { kind: 'link', target: resolvePath(dirname(path), await readlink(path)) };
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return { kind: 'none' };
    throw e;
  }
}

const describe = (f: Found) => (f.kind === 'link' ? `link → ${f.target}` : f.kind === 'other' ? 'your own folder (not a link)' : undefined);

type Op = { name: string; action: 'add' | 'update' | 'remove'; path?: string };

interface Planned {
  plan: AgentPlan;
  ops: Op[];
  /** Names Throughline owns in this agent's folder after the ops run. */
  managed: string[];
}

async function planAgent(
  ctx: SkillsContext,
  agent: SkillsAgent,
  config: SkillsConfig,
  skills: Skill[],
  state: SkillsState,
): Promise<Planned> {
  const env = ctx.env ?? process.env;
  const dir = agent.dir(ctx.home, env);
  const base = { id: agent.id, label: agent.label, file: dir };
  if (!(await agent.installed(ctx.home, env))) {
    return { plan: { ...base, status: 'not-installed', version: versionOfText(null), changes: [] }, ops: [], managed: [] };
  }
  const wanted = config.agents.includes(agent.id) ? skills : [];
  const managed = new Set(state.managed[agent.id] ?? []);
  const names = [...new Set([...wanted.map((s) => s.name), ...managed])].sort();
  const found = new Map<string, Found>();
  try {
    for (const name of names) found.set(name, await inspect(join(dir, name)));
  } catch {
    const message = `Cannot read ${dir}`;
    return { plan: { ...base, status: 'unreadable', message, version: versionOfText(null), changes: [] }, ops: [], managed: [] };
  }

  const changes: Change[] = [];
  const ops: Op[] = [];
  const owned: string[] = [];
  const wantedNames = new Set(wanted.map((s) => s.name));
  for (const skill of wanted) {
    const now = found.get(skill.name) as Found;
    const after = `link → ${skill.path}`;
    const before = describe(now);
    if (skill.path === join(dir, skill.name)) {
      // The source is this agent's own skills folder; the skill is already in place.
      changes.push({ name: skill.name, action: 'keep', after: 'already in this folder' });
    } else if (now.kind === 'none') {
      ops.push({ name: skill.name, action: 'add', path: skill.path });
      changes.push({ name: skill.name, action: 'add', after });
      owned.push(skill.name);
    } else if (now.kind === 'link' && now.target === skill.path) {
      changes.push({ name: skill.name, action: 'keep', before, after });
      owned.push(skill.name);
    } else if (now.kind === 'link' && managed.has(skill.name)) {
      ops.push({ name: skill.name, action: 'update', path: skill.path });
      changes.push({ name: skill.name, action: 'update', before, after });
      owned.push(skill.name);
    } else {
      // The agent already has its own skill with this name; never replace it.
      changes.push({ name: skill.name, action: 'conflict', ...(before ? { before } : {}), after });
    }
  }
  for (const name of managed) {
    if (wantedNames.has(name)) continue;
    const now = found.get(name) as Found;
    // Only a link sync made is removed; anything the user put there instead stays.
    if (now.kind !== 'link') continue;
    ops.push({ name, action: 'remove' });
    changes.push({ name, action: 'remove', before: describe(now) as string });
  }
  changes.sort((a, b) => a.name.localeCompare(b.name));
  const version = versionOfText(JSON.stringify(names.map((n) => [n, found.get(n)])));
  return { plan: { ...base, status: 'ready', version, changes }, ops, managed: owned };
}

/** What skills sync would link or unlink in each agent's skills folder, without changing anything. */
export async function planSkills(ctx: SkillsContext): Promise<SkillsPlan> {
  const { config, version } = await loadSkillsConfig(ctx.home);
  const { skills, skipped } = await discoverSkills(config);
  const state = await loadState(ctx.home);
  const agents = await Promise.all(SKILL_AGENTS.map((a) => planAgent(ctx, a, config, skills, state)));
  return { configVersion: version, skills, skipped, agents: agents.map((a) => a.plan) };
}

/**
 * Links and unlinks skills for the chosen agents. `versions` come from the
 * plan the user reviewed: if skills.json or an agent's folder changed since,
 * nothing is changed and a ConflictError asks for a new preview. Only
 * symlinks are created or removed; real files and folders are never touched.
 */
export async function applySkills(
  ctx: SkillsContext,
  request: { configVersion: string; versions: Partial<Record<AgentId, string>> },
): Promise<SkillsResult[]> {
  const { config, version } = await loadSkillsConfig(ctx.home);
  if (version !== request.configVersion) throw new ConflictError('skills.json changed since the preview');
  const { skills } = await discoverSkills(config);
  const state = await loadState(ctx.home);
  const env = ctx.env ?? process.env;
  const chosen = SKILL_AGENTS.filter((a) => request.versions[a.id] !== undefined);
  const planned = await Promise.all(chosen.map((a) => planAgent(ctx, a, config, skills, state)));
  for (const p of planned) {
    if (p.plan.status !== 'ready') throw new ThroughlineError('VALIDATION', `${p.plan.label}: ${p.plan.message ?? 'not installed'}`);
    if (p.plan.version !== request.versions[p.plan.id]) throw new ConflictError(`${p.plan.label} skills folder changed since the preview`);
  }

  const results: SkillsResult[] = [];
  for (const p of planned) {
    const agent = SKILL_AGENTS.find((a) => a.id === p.plan.id) as SkillsAgent;
    const dir = agent.dir(ctx.home, env);
    if (p.ops.length) await mkdir(dir, { recursive: true });
    for (const op of p.ops) {
      const link = join(dir, op.name);
      if (op.action !== 'add') await unlink(link);
      // 'junction' lets Windows link folders without admin rights; other systems ignore it.
      if (op.action !== 'remove') await symlink(op.path as string, link, 'junction');
    }
    state.managed[agent.id] = p.managed;
    results.push({ id: agent.id, label: agent.label, written: p.ops.length });
  }
  await writeAtomic(skillsStateFile(ctx.home), `${JSON.stringify(state, null, 2)}\n`);
  return results;
}
