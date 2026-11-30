import { constants as fsc } from 'node:fs';
import { chmod, copyFile, mkdir, open, readFile, rename, rm, stat } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import type { StorageAdapter } from '../adapter.js';
import { ThroughlineError } from '../errors.js';
import { type ProjectData, ProjectData as ProjectDataSchema, SCHEMA_VERSION } from '../schemas.js';

export interface JsonFileAdapterOptions {
  /** Path to memory.json, e.g. `<repo>/.throughline/memory.json`. */
  file: string;
  /** Called to build the first version of the file when it does not exist yet. */
  init: () => ProjectData;
  /** A lock older than this is treated as abandoned. Default 10 s. */
  staleLockMs?: number;
  /** How long to wait for the lock before failing. Default 3 s. */
  lockTimeoutMs?: number;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Stores one project in a JSON file. Every write takes a lock file, re-reads
 * the file, applies the change, writes a temp file, fsyncs, and renames it
 * over the original. Files are 0600; the folder is 0700.
 */
export class JsonFileAdapter implements StorageAdapter {
  private readonly file: string;
  private readonly lock: string;
  private readonly init: () => ProjectData;
  private readonly staleLockMs: number;
  private readonly lockTimeoutMs: number;

  constructor(opts: JsonFileAdapterOptions) {
    this.file = opts.file;
    this.lock = join(dirname(opts.file), 'memory.lock');
    this.init = opts.init;
    this.staleLockMs = opts.staleLockMs ?? 10_000;
    this.lockTimeoutMs = opts.lockTimeoutMs ?? 3_000;
  }

  async read(): Promise<ProjectData> {
    const existing = await this.load();
    if (existing) return existing;
    return this.transact((d) => d);
  }

  async transact<T>(mutate: (draft: ProjectData) => T): Promise<T> {
    await this.acquire();
    try {
      const data = (await this.load()) ?? this.init();
      const result = mutate(data);
      const checked = ProjectDataSchema.safeParse(data);
      if (!checked.success) throw new ThroughlineError('STORAGE', 'Refusing to write an invalid memory file');
      await this.writeAtomic(JSON.stringify(checked.data, null, 2));
      return result;
    } finally {
      await rm(this.lock, { force: true });
    }
  }

  async backup(): Promise<void> {
    try {
      await copyFile(this.file, `${this.file}.bak`);
      await chmod(`${this.file}.bak`, 0o600);
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e;
    }
  }

  private async load(): Promise<ProjectData | null> {
    let raw: string;
    try {
      raw = await readFile(this.file, 'utf8');
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === 'ENOENT') return null;
      throw new ThroughlineError('STORAGE', 'Could not read the memory file');
    }
    let json: unknown;
    try {
      json = JSON.parse(raw);
    } catch {
      throw new ThroughlineError('STORAGE', 'The memory file is not valid JSON');
    }
    return parseStored(json);
  }

  private async writeAtomic(text: string): Promise<void> {
    await mkdir(dirname(this.file), { recursive: true, mode: 0o700 });
    const tmp = `${this.file}.tmp`;
    const fh = await open(tmp, 'w', 0o600);
    try {
      await fh.writeFile(text, 'utf8');
      await fh.sync();
    } finally {
      await fh.close();
    }
    await rename(tmp, this.file);
    await chmod(this.file, 0o600);
  }

  private async acquire(): Promise<void> {
    await mkdir(dirname(this.file), { recursive: true, mode: 0o700 });
    const deadline = Date.now() + this.lockTimeoutMs;
    for (;;) {
      try {
        const fh = await open(this.lock, fsc.O_CREAT | fsc.O_EXCL | fsc.O_WRONLY, 0o600);
        await fh.writeFile(String(process.pid));
        await fh.close();
        return;
      } catch (e) {
        if ((e as NodeJS.ErrnoException).code !== 'EEXIST') throw e;
      }
      try {
        const s = await stat(this.lock);
        if (Date.now() - s.mtimeMs > this.staleLockMs) {
          await rm(this.lock, { force: true });
          continue;
        }
      } catch {
        continue; // lock vanished between open and stat
      }
      if (Date.now() > deadline) throw new ThroughlineError('STORAGE', 'The memory file is locked by another process');
      await sleep(25);
    }
  }
}

/** Validates a stored file and runs migrations. Version 1 is the only version so far. */
export function parseStored(json: unknown): ProjectData {
  const version = (json as { schemaVersion?: unknown } | null)?.schemaVersion;
  if (typeof version !== 'number') throw new ThroughlineError('STORAGE', 'The memory file has no schemaVersion');
  if (version > SCHEMA_VERSION) {
    throw new ThroughlineError('STORAGE', 'The memory file was written by a newer Throughline; upgrade to read it');
  }
  // Future: while (version < SCHEMA_VERSION) json = migrations[version](json)
  const r = ProjectDataSchema.safeParse(json);
  if (!r.success) throw new ThroughlineError('STORAGE', 'The memory file does not match the expected schema');
  return r.data;
}
