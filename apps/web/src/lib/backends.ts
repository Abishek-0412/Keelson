import { type ProjectData, type StorageAdapter, ThroughlineError } from '@throughline/core';
import {
  type DB,
  IndexedDbAdapter,
  type ProjectSummary,
  deleteProject,
  ensureSeeded,
  listProjects,
  putProject,
  setActiveProjectId,
} from './db';
import type { HttpAdapter } from './local';

/** Where projects live: IndexedDB in the browser, or one memory file behind `throughline ui`. */
export interface Backend {
  mode: 'browser' | 'local';
  start(): Promise<string>;
  list(): Promise<ProjectSummary[]>;
  adapter(id: string): StorageAdapter;
  setActive(id: string): Promise<void>;
  put(data: ProjectData): Promise<void>;
  remove(id: string): Promise<void>;
}

export function browserBackend(db: DB): Backend {
  return {
    mode: 'browser',
    start: () => ensureSeeded(db),
    list: () => listProjects(db),
    adapter: (id) => new IndexedDbAdapter(db, id),
    setActive: (id) => setActiveProjectId(db, id),
    put: (data) => putProject(db, data),
    remove: (id) => deleteProject(db, id),
  };
}

const LOCAL_ONLY = 'The local dashboard works on one memory file; open another repo with its own `throughline ui`.';

export function localBackend(http: HttpAdapter): Backend {
  let current: ProjectSummary | null = null;
  const summary = async () => {
    const { project } = await http.read();
    current = { id: project.id, name: project.name, slug: project.slug };
    return current;
  };
  return {
    mode: 'local',
    start: async () => (await summary()).id,
    list: async () => (current ? [current] : [await summary()]),
    adapter: () => http,
    setActive: async (id) => {
      if (id !== current?.id) throw new ThroughlineError('NOT_FOUND', LOCAL_ONLY);
    },
    put: async () => {
      throw new ThroughlineError('STATUS_FORBIDDEN', LOCAL_ONLY);
    },
    remove: async () => {
      throw new ThroughlineError('STATUS_FORBIDDEN', LOCAL_ONLY);
    },
  };
}

/** How often the local dashboard looks for changes an agent made to the file. */
export const LOCAL_POLL_MS = 3000;
