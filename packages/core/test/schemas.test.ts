import { describe, expect, it } from 'vitest';
import { Decision, LIMITS, ProjectData, RecallInput, RememberInput, emptyProject, newId, slugify } from '../src/index.js';
import { seedData } from './helpers.js';

describe('Harbor API seed', () => {
  const seed = seedData();

  it('parses strictly against the ProjectData schema', () => {
    expect(ProjectData.safeParse(seed).success).toBe(true);
  });

  it('covers every status, a pin, a supersede chain and a forgotten card', () => {
    const statuses = new Set(seed.decisions.map((d) => d.status));
    expect([...statuses].sort()).toEqual(['accepted', 'proposed', 'rejected', 'superseded']);
    expect(seed.decisions.some((d) => d.pinned)).toBe(true);
    expect(seed.decisions.some((d) => d.forgottenAt)).toBe(true);
    const prisma = seed.decisions.find((d) => d.id === 'dec_orm_prisma');
    const drizzle = seed.decisions.find((d) => d.id === 'dec_orm_drizzle');
    expect(prisma?.successorId).toBe('dec_orm_drizzle');
    expect(drizzle?.predecessorId).toBe('dec_orm_prisma');
  });

  it('has the Redis proposal the demo accepts, and the JWT card the demo recalls', () => {
    expect(seed.decisions.find((d) => d.id === 'dec_redis_rl')?.status).toBe('proposed');
    expect(seed.decisions.find((d) => d.id === 'dec_auth')?.body).toMatch(/Rejected option/);
  });

  it('links notes only to decisions that exist', () => {
    const ids = new Set(seed.decisions.map((d) => d.id));
    for (const n of seed.architecture_notes) for (const id of n.linkedDecisionIds) expect(ids.has(id)).toBe(true);
  });
});

describe('schema limits', () => {
  const ok = { title: 'T', body: 'B', tags: ['a'] };

  it('accepts a minimal valid input', () => {
    expect(RememberInput.safeParse(ok).success).toBe(true);
  });

  it.each([
    ['title too long', { ...ok, title: 'x'.repeat(LIMITS.titleMax + 1) }],
    ['empty title', { ...ok, title: '   ' }],
    ['body over 8 KB', { ...ok, body: 'x'.repeat(LIMITS.bodyMaxBytes + 1) }],
    ['multi-byte body over 8 KB', { ...ok, body: 'é'.repeat(LIMITS.bodyMaxBytes / 2 + 1) }],
    ['too many tags', { ...ok, tags: Array.from({ length: 11 }, (_, i) => `t${i}`) }],
    ['tag with uppercase', { ...ok, tags: ['Auth'] }],
    ['tag too long', { ...ok, tags: ['x'.repeat(33)] }],
    ['unknown field', { ...ok, projectId: 'prj_other' }],
    ['status outside the enum', { ...ok, status: 'superseded' }],
  ])('rejects %s', (_label, input) => {
    expect(RememberInput.safeParse(input).success).toBe(false);
  });

  it('caps recall limit at 20 and defaults it to 5', () => {
    expect(RecallInput.parse({}).limit).toBe(5);
    expect(RecallInput.safeParse({ limit: 20 }).success).toBe(true);
    expect(RecallInput.safeParse({ limit: 21 }).success).toBe(false);
  });

  it('rejects unknown fields on a stored decision', () => {
    const d = seedData().decisions[0];
    expect(Decision.safeParse({ ...d, evil: true }).success).toBe(false);
  });
});

describe('ids and projects', () => {
  it('generates prefixed 12-character base62 ids', () => {
    const ids = new Set(Array.from({ length: 500 }, () => newId('dec')));
    expect(ids.size).toBe(500);
    for (const id of ids) expect(id).toMatch(/^dec_[0-9A-Za-z]{12}$/);
  });

  it('slugifies names and never returns an empty slug', () => {
    expect(slugify('Harbor API!')).toBe('harbor-api');
    expect(slugify('***')).toBe('project');
  });

  it('builds an empty project that passes the schema', () => {
    expect(ProjectData.safeParse(emptyProject('My repo', { repoPath: '/tmp/x' })).success).toBe(true);
  });
});
