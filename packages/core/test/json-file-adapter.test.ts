import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, rm, stat, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Memory, ThroughlineError, emptyProject } from '../src/index.js';
import { JsonFileAdapter, parseStored } from '../src/node/index.js';
import { seedData } from './helpers.js';

let dir: string;
let file: string;

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'throughline-'));
  file = join(dir, '.throughline', 'memory.json');
});

afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

const adapter = (opts: Partial<ConstructorParameters<typeof JsonFileAdapter>[0]> = {}) =>
  new JsonFileAdapter({ file, init: () => emptyProject('Repo'), ...opts });

async function code(p: Promise<unknown>) {
  const e = await p.then(() => null, (x: unknown) => x);
  expect(e).toBeInstanceOf(ThroughlineError);
  return (e as ThroughlineError).code;
}

describe('JsonFileAdapter', () => {
  it('creates the file on first read with private permissions', async () => {
    const data = await adapter().read();
    expect(data.project.name).toBe('Repo');
    expect((await stat(file)).mode & 0o777).toBe(0o600);
    expect((await stat(join(dir, '.throughline'))).mode & 0o777).toBe(0o700);
  });

  it('persists across adapter instances (a new session sees old memories)', async () => {
    await new Memory(adapter()).remember('agent', { title: 'Use Postgres', body: 'No MongoDB.' });
    const items = await new Memory(adapter()).recall({ query: 'postgres' });
    expect(items).toHaveLength(1);
    expect(items[0]?.status).toBe('proposed');
  });

  it('leaves no temp or lock file behind', async () => {
    await new Memory(adapter()).remember('human', { title: 'a', body: 'b' });
    expect(existsSync(`${file}.tmp`)).toBe(false);
    expect(existsSync(join(dir, '.throughline', 'memory.lock'))).toBe(false);
  });

  it('loses no writes when two processes write at once', async () => {
    await adapter().read();
    const a = new Memory(adapter());
    const b = new Memory(adapter());
    await Promise.all(
      Array.from({ length: 20 }, (_, i) => (i % 2 ? a : b).remember('agent', { title: `d${i}`, body: 'b' })),
    );
    expect((await adapter().read()).decisions).toHaveLength(20);
  });

  it('does not write anything when the change fails', async () => {
    const m = new Memory(adapter());
    await m.remember('human', { title: 'keep', body: 'b' });
    const before = await readFile(file, 'utf8');
    await m.accept('human', 'dec_missing').catch(() => {});
    expect(await readFile(file, 'utf8')).toBe(before);
  });

  it('refuses to persist data that breaks the schema', async () => {
    const a = adapter();
    await a.read();
    expect(
      await code(
        a.transact((d) => {
          (d.project as Record<string, unknown>).name = '';
        }),
      ),
    ).toBe('STORAGE');
  });

  it('times out on a live lock and clears a stale one', async () => {
    await adapter().read();
    const lock = join(dir, '.throughline', 'memory.lock');
    await writeFile(lock, '999');
    expect(await code(adapter({ lockTimeoutMs: 100 }).transact((d) => d))).toBe('STORAGE');

    const old = new Date(Date.now() - 60_000);
    await utimes(lock, old, old);
    await expect(adapter({ lockTimeoutMs: 100 }).transact(() => 'ok')).resolves.toBe('ok');
  });

  it('reports corrupt, unversioned, newer and invalid files as STORAGE errors', async () => {
    await mkdir(join(dir, '.throughline'), { recursive: true });
    await writeFile(file, '{not json');
    expect(await code(adapter().read())).toBe('STORAGE');
    await writeFile(file, JSON.stringify({ hello: 1 }));
    expect(await code(adapter().read())).toBe('STORAGE');
    await writeFile(file, JSON.stringify({ ...seedData(), schemaVersion: 99 }));
    expect(await code(adapter().read())).toBe('STORAGE');
    await writeFile(file, JSON.stringify({ ...seedData(), decisions: 'nope' }));
    expect(await code(adapter().read())).toBe('STORAGE');
  });

  it('reads the Harbor seed file as stored data', () => {
    expect(parseStored(seedData()).project.slug).toBe('harbor-api');
  });

  it('writes a private .bak before an import replaces data', async () => {
    const m = new Memory(adapter());
    await m.remember('human', { title: 'original', body: 'b' });
    const exported = await m.exportProject();
    await m.importProject('human', JSON.stringify(exported));
    const bak = `${file}.bak`;
    expect(JSON.parse(await readFile(bak, 'utf8')).decisions[0].title).toBe('original');
    expect((await stat(bak)).mode & 0o777).toBe(0o600);
  });
});
