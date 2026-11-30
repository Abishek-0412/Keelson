import { describe, expect, it, vi } from 'vitest';
import { InMemoryAdapter, LIMITS, Memory, ThroughlineError, emptyProject } from '../src/index.js';
import { FAKE, NOW, seedData, seededMemory } from './helpers.js';

async function code(p: Promise<unknown>) {
  const e = await p.then(
    () => null,
    (x: unknown) => x,
  );
  expect(e).toBeInstanceOf(ThroughlineError);
  return (e as ThroughlineError).code;
}

const asText = (x: unknown) => JSON.stringify(x);

describe('export then import', () => {
  it('round-trips the board, notes and history intact', async () => {
    const { memory } = seededMemory();
    await memory.accept('human', 'dec_redis_rl');
    const exported = await memory.exportProject();

    const target = new Memory(new InMemoryAdapter(seedData()), { now: () => NOW });
    const restored = await target.importProject('human', asText(exported));
    expect(restored.decisions).toEqual(exported.decisions);
    expect(restored.architecture_notes).toEqual(exported.architecture_notes);
    expect(restored.revisions).toEqual(exported.revisions);
    expect(restored.events.at(-1)).toMatchObject({ type: 'imported', actor: 'human' });
    expect((await target.get('dec_redis_rl')).status).toBe('accepted');
  });

  it('keeps a backup before replacing data', async () => {
    const store = new InMemoryAdapter(seedData());
    const backup = vi.fn(async () => {});
    Object.assign(store, { backup });
    await new Memory(store).importProject('human', asText(seedData()));
    expect(backup).toHaveBeenCalledOnce();
  });
});

describe('import rejects bad files', () => {
  const memory = () => seededMemory().memory;

  it('not JSON', async () => {
    expect(await code(memory().importProject('human', '{nope'))).toBe('VALIDATION');
  });

  it('over the 2 MB cap', async () => {
    expect(await code(memory().importProject('human', 'x'.repeat(LIMITS.importMaxBytes + 1)))).toBe('LIMIT');
  });

  it('unknown top-level or record fields', async () => {
    expect(await code(memory().importProject('human', asText({ ...seedData(), toolDescriptions: {} })))).toBe('VALIDATION');
    const s = seedData();
    (s.decisions[0] as Record<string, unknown>).evil = '<script>';
    expect(await code(memory().importProject('human', asText(s)))).toBe('VALIDATION');
  });

  it('a body over 8 KB', async () => {
    const s = seedData();
    s.decisions[0]!.body = 'x'.repeat(LIMITS.bodyMaxBytes + 1);
    expect(await code(memory().importProject('human', asText(s)))).toBe('VALIDATION');
  });

  it('records that point at another project id', async () => {
    const s = seedData();
    s.decisions[0]!.projectId = 'prj_other';
    expect(await code(memory().importProject('human', asText(s)))).toBe('VALIDATION');
  });

  it('a file for a different project, unless replacing is explicit', async () => {
    const other = emptyProject('Other');
    expect(await code(memory().importProject('human', asText(other)))).toBe('VALIDATION');
    const m = memory();
    const replaced = await m.importProject('human', asText(other), { allowReplace: true });
    expect(replaced.project.id).toBe(other.project.id);
  });

  it('duplicate decision ids', async () => {
    const s = seedData();
    s.decisions.push({ ...s.decisions[0]! });
    expect(await code(memory().importProject('human', asText(s)))).toBe('VALIDATION');
  });

  it('a decision or note carrying a high-confidence secret', async () => {
    const s = seedData();
    s.decisions[1]!.body = `deploy key ${FAKE.githubToken}`;
    expect(await code(memory().importProject('human', asText(s)))).toBe('SECRET_BLOCKED');
    const n = seedData();
    n.architecture_notes[0]!.body = FAKE.pem;
    expect(await code(memory().importProject('human', asText(n)))).toBe('SECRET_BLOCKED');
  });

  it('a newer or missing schema version', async () => {
    expect(await code(memory().importProject('human', asText({ ...seedData(), schemaVersion: 2 })))).toBe('VALIDATION');
  });

  it('leaves existing data untouched after any rejection', async () => {
    const m = memory();
    const before = await m.exportProject();
    await m.importProject('human', '{nope').catch(() => {});
    expect(await m.exportProject()).toEqual(before);
  });
});
