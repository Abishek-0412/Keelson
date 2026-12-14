import { type ProjectData, ProjectData as ProjectDataSchema, type StorageAdapter, ThroughlineError } from '@throughline/core';
import { type DBSchema, type IDBPDatabase, openDB } from 'idb';
import seed from '@fixtures/harbor-api.json';

interface ThroughlineDB extends DBSchema {
  projects: { key: string; value: ProjectData };
  meta: { key: string; value: string };
}

export type DB = IDBPDatabase<ThroughlineDB>;

export const DB_NAME = 'throughline';
const ACTIVE_KEY = 'activeProjectId';

export function harborSeed(): ProjectData {
  // Parsing fills defaults for fields the fixture leaves out (such as lastUsedAt).
  return ProjectDataSchema.parse(structuredClone(seed));
}

export function openThroughlineDB(name = DB_NAME): Promise<DB> {
  return openDB<ThroughlineDB>(name, 1, {
    upgrade(db) {
      db.createObjectStore('projects', { keyPath: 'project.id' });
      db.createObjectStore('meta');
    },
  });
}

function validate(value: unknown): ProjectData {
  const r = ProjectDataSchema.safeParse(value);
  if (!r.success) throw new ThroughlineError('STORAGE', 'Stored project data is invalid');
  return r.data;
}

/**
 * One project stored as one IndexedDB record. A write reads, mutates a copy and
 * puts it back inside a single readwrite transaction, so it is all-or-nothing.
 */
export class IndexedDbAdapter implements StorageAdapter {
  constructor(
    private readonly db: DB,
    readonly projectId: string,
  ) {}

  async read(): Promise<ProjectData> {
    const value = await this.db.get('projects', this.projectId);
    if (!value) throw new ThroughlineError('NOT_FOUND', 'Project not found in this browser');
    return validate(value);
  }

  async transact<T>(mutate: (draft: ProjectData) => T): Promise<T> {
    const tx = this.db.transaction('projects', 'readwrite');
    const current = await tx.store.get(this.projectId);
    if (!current) {
      tx.abort();
      await tx.done.catch(() => {});
      throw new ThroughlineError('NOT_FOUND', 'Project not found in this browser');
    }
    const draft = structuredClone(current);
    let result: T;
    try {
      result = mutate(draft);
      validate(draft);
    } catch (e) {
      tx.abort();
      await tx.done.catch(() => {});
      throw e;
    }
    await tx.store.put(draft);
    await tx.done;
    return result;
  }
}

export interface ProjectSummary {
  id: string;
  name: string;
  slug: string;
}

export async function listProjects(db: DB): Promise<ProjectSummary[]> {
  const all = await db.getAll('projects');
  return all.map((d) => ({ id: d.project.id, name: d.project.name, slug: d.project.slug })).sort((a, b) => a.name.localeCompare(b.name));
}

export async function putProject(db: DB, data: ProjectData): Promise<void> {
  await db.put('projects', validate(data));
}

export async function deleteProject(db: DB, id: string): Promise<void> {
  await db.delete('projects', id);
}

export async function getActiveProjectId(db: DB): Promise<string | undefined> {
  return db.get('meta', ACTIVE_KEY);
}

export async function setActiveProjectId(db: DB, id: string): Promise<void> {
  await db.put('meta', id, ACTIVE_KEY);
}

/** First visit: load the Harbor API seed so the board is never empty on a demo visit. */
export async function ensureSeeded(db: DB): Promise<string> {
  if ((await db.count('projects')) === 0) {
    const data = harborSeed();
    await putProject(db, data);
    await setActiveProjectId(db, data.project.id);
    return data.project.id;
  }
  const active = await getActiveProjectId(db);
  if (active && (await db.get('projects', active))) return active;
  const [first] = await listProjects(db);
  if (!first) throw new ThroughlineError('STORAGE', 'No projects found');
  await setActiveProjectId(db, first.id);
  return first.id;
}
