import { lstat, mkdir, readlink, symlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ConflictError } from '../src/servers/config.js';
import { applySkills, loadSkillsConfig, parseSkillsConfig, planSkills, saveSkillsConfig } from '../src/servers/skills.js';
import { pendingChanges } from '../src/servers/sync.js';
import { tempDir } from './helpers.js';

async function skill(source: string, name: string, description = `Does ${name}`) {
  await mkdir(join(source, name), { recursive: true });
  await writeFile(join(source, name, 'SKILL.md'), `---\nname: ${name}\ndescription: ${description}\n---\n\nBody\n`);
}

/** A home with Claude Code and Codex installed, Cursor not; one skills source with two skills and two broken entries. */
async function setup() {
  const user = await tempDir();
  const home = { dir: join(user, '.throughline'), userHome: user };
  await mkdir(join(user, '.claude', 'skills'), { recursive: true });
  await mkdir(join(user, '.codex'));
  const source = join(user, 'team', 'skills');
  await skill(source, 'commit');
  await skill(source, 'review');
  await mkdir(join(source, 'notes'));
  await writeFile(join(source, 'notes', 'notes.md'), 'not a skill');
  await writeFile(join(source, 'spec.docx'), 'ignored');
  const ctx = { home, env: {} };
  const { version } = await loadSkillsConfig(home);
  await saveSkillsConfig(home, { version: 1, sources: [source] }, version);
  return { user, home, source, ctx };
}

async function syncAll(ctx: Awaited<ReturnType<typeof setup>>['ctx']) {
  const plan = await planSkills(ctx);
  const versions = Object.fromEntries(plan.agents.filter((a) => a.status === 'ready' && pendingChanges(a)).map((a) => [a.id, a.version]));
  return applySkills(ctx, { configVersion: plan.configVersion, versions });
}

describe('skills.json', () => {
  it('needs absolute folders, no repeats, and known agents', () => {
    expect(() => parseSkillsConfig({ version: 1, sources: ['rel/path'] })).toThrow(/absolute/);
    expect(() => parseSkillsConfig({ version: 1, sources: ['/a', '/a'] })).toThrow(/twice/);
    expect(() => parseSkillsConfig({ version: 1, sources: [], agents: ['vim'] })).toThrow();
    expect(parseSkillsConfig({ version: 1, sources: ['/a/b/../c'] })).toEqual({
      version: 1,
      sources: ['/a/c'],
      agents: ['claude', 'codex', 'cursor'],
    });
  });

  it('refuses a stale save', async () => {
    const { home } = await setup();
    await expect(saveSkillsConfig(home, { version: 1, sources: [] }, 'none')).rejects.toBeInstanceOf(ConflictError);
  });
});

describe('skills sync', () => {
  it('previews links per agent and lists what it skipped', async () => {
    const { ctx, user, source } = await setup();
    const plan = await planSkills(ctx);
    expect(plan.skills.map((s) => [s.name, s.description])).toEqual([
      ['commit', 'Does commit'],
      ['review', 'Does review'],
    ]);
    expect(plan.skipped).toEqual([{ name: 'notes', source, reason: 'No SKILL.md in this folder' }]);
    const claude = plan.agents.find((a) => a.id === 'claude');
    expect(claude?.file).toBe(join(user, '.claude', 'skills'));
    expect(claude?.changes.map((c) => [c.name, c.action])).toEqual([
      ['commit', 'add'],
      ['review', 'add'],
    ]);
    expect(plan.agents.find((a) => a.id === 'cursor')?.status).toBe('not-installed');
  });

  it('links every skill into each installed agent and is then in sync', async () => {
    const { ctx, user, source } = await setup();
    const results = await syncAll(ctx);
    expect(results.map((r) => [r.id, r.written])).toEqual([
      ['claude', 2],
      ['codex', 2],
    ]);
    expect(await readlink(join(user, '.claude', 'skills', 'commit'))).toBe(join(source, 'commit'));
    expect(await readlink(join(user, '.codex', 'skills', 'review'))).toBe(join(source, 'review'));
    const again = await planSkills(ctx);
    expect(again.agents.every((a) => pendingChanges(a) === 0)).toBe(true);
  });

  it('never replaces a skill the agent already has under the same name', async () => {
    const { ctx, user } = await setup();
    await mkdir(join(user, '.claude', 'skills', 'commit'));
    await writeFile(join(user, '.claude', 'skills', 'commit', 'SKILL.md'), 'mine');
    const plan = await planSkills(ctx);
    const commit = plan.agents.find((a) => a.id === 'claude')?.changes.find((c) => c.name === 'commit');
    expect(commit?.action).toBe('conflict');
    await syncAll(ctx);
    expect((await lstat(join(user, '.claude', 'skills', 'commit'))).isSymbolicLink()).toBe(false);
  });

  it('removes only its own links when a source or agent is dropped', async () => {
    const { ctx, home, user } = await setup();
    await syncAll(ctx);
    const other = join(user, 'elsewhere');
    await mkdir(other);
    await symlink(other, join(user, '.claude', 'skills', 'mine'));

    const { config, version } = await loadSkillsConfig(home);
    await saveSkillsConfig(home, { ...config, agents: ['codex'] }, version);
    const plan = await planSkills(ctx);
    expect(plan.agents.find((a) => a.id === 'claude')?.changes.map((c) => [c.name, c.action])).toEqual([
      ['commit', 'remove'],
      ['review', 'remove'],
    ]);
    await syncAll(ctx);
    await expect(lstat(join(user, '.claude', 'skills', 'commit'))).rejects.toThrow();
    expect(await readlink(join(user, '.claude', 'skills', 'mine'))).toBe(other);
    expect((await lstat(join(user, '.codex', 'skills', 'commit'))).isSymbolicLink()).toBe(true);
  });

  it('moves its link when the skill now comes from another source', async () => {
    const { ctx, home, user, source } = await setup();
    await syncAll(ctx);
    const second = join(user, 'second');
    await skill(second, 'commit');
    const { config, version } = await loadSkillsConfig(home);
    await saveSkillsConfig(home, { ...config, sources: [second, source] }, version);
    const plan = await planSkills(ctx);
    expect(plan.skipped.find((s) => s.name === 'commit')?.reason).toBe(`Same name as a skill in ${second}`);
    expect(plan.agents.find((a) => a.id === 'claude')?.changes.find((c) => c.name === 'commit')?.action).toBe('update');
    await syncAll(ctx);
    expect(await readlink(join(user, '.claude', 'skills', 'commit'))).toBe(join(second, 'commit'));
  });

  it('refuses to apply a stale preview', async () => {
    const { ctx, user } = await setup();
    const plan = await planSkills(ctx);
    await mkdir(join(user, '.claude', 'skills', 'review'));
    const versions = Object.fromEntries(plan.agents.filter((a) => a.status === 'ready').map((a) => [a.id, a.version]));
    await expect(applySkills(ctx, { configVersion: plan.configVersion, versions })).rejects.toBeInstanceOf(ConflictError);
    await expect(lstat(join(user, '.claude', 'skills', 'commit'))).rejects.toThrow();
  });

  it('reports a missing source folder instead of failing', async () => {
    const { ctx, home } = await setup();
    const { config, version } = await loadSkillsConfig(home);
    await saveSkillsConfig(home, { ...config, sources: [...config.sources, '/nowhere/skills'] }, version);
    const plan = await planSkills(ctx);
    expect(plan.skipped).toContainEqual({ name: '', source: '/nowhere/skills', reason: 'Folder not found or not readable' });
    expect(plan.skills).toHaveLength(2);
  });
});
