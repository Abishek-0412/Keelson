import { Memory, ThroughlineError, emptyProject } from '@throughline/core';
import { describe, expect, it } from 'vitest';
import {
  IndexedDbAdapter,
  ensureSeeded,
  getActiveProjectId,
  harborSeed,
  listProjects,
  openThroughlineDB,
  putProject,
  setActiveProjectId,
} from '../src/lib/db';
import { freshDbName } from './render';

describe('IndexedDB storage', () => {
  it('seeds Harbor API on first open and makes it active', async () => {
    const db = await openThroughlineDB(freshDbName());
    const id = await ensureSeeded(db);
    expect(id).toBe('prj_harbor');
    expect(await getActiveProjectId(db)).toBe('prj_harbor');
    expect(await listProjects(db)).toEqual([{ id: 'prj_harbor', name: 'Harbor API', slug: 'harbor-api' }]);
  });

  it('does not reseed once projects exist, and falls back when the active one is gone', async () => {
    const db = await openThroughlineDB(freshDbName());
    const other = emptyProject('Other');
    await putProject(db, other);
    await setActiveProjectId(db, 'prj_missing');
    expect(await ensureSeeded(db)).toBe(other.project.id);
    expect(await listProjects(db)).toHaveLength(1);
  });

  it('persists writes across connections (a reload keeps accepted cards)', async () => {
    const name = freshDbName();
    const db1 = await openThroughlineDB(name);
    await ensureSeeded(db1);
    await new Memory(new IndexedDbAdapter(db1, 'prj_harbor')).accept('human', 'dec_redis_rl');
    db1.close();
    const db2 = await openThroughlineDB(name);
    const d = (await new IndexedDbAdapter(db2, 'prj_harbor').read()).decisions.find((x) => x.id === 'dec_redis_rl');
    expect(d?.status).toBe('accepted');
  });

  it('rolls back a failed transaction', async () => {
    const db = await openThroughlineDB(freshDbName());
    await ensureSeeded(db);
    const adapter = new IndexedDbAdapter(db, 'prj_harbor');
    await expect(
      adapter.transact((d) => {
        d.decisions = [];
        throw new Error('boom');
      }),
    ).rejects.toThrow('boom');
    expect((await adapter.read()).decisions).toHaveLength(harborSeed().decisions.length);
  });

  it('refuses to store data that breaks the schema', async () => {
    const db = await openThroughlineDB(freshDbName());
    await ensureSeeded(db);
    const adapter = new IndexedDbAdapter(db, 'prj_harbor');
    const err = await adapter
      .transact((d) => {
        d.project.name = '';
      })
      .catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ThroughlineError);
    expect((await adapter.read()).project.name).toBe('Harbor API');
  });

  it('reports a missing project as NOT_FOUND', async () => {
    const db = await openThroughlineDB(freshDbName());
    const err = await new IndexedDbAdapter(db, 'prj_nope').read().catch((e: unknown) => e);
    expect((err as ThroughlineError).code).toBe('NOT_FOUND');
    const err2 = await new IndexedDbAdapter(db, 'prj_nope').transact((d) => d).catch((e: unknown) => e);
    expect((err2 as ThroughlineError).code).toBe('NOT_FOUND');
  });
});
