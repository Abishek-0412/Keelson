import type { ProjectData } from './schemas.js';

/**
 * One API, many backends (JSON file, IndexedDB, later D1). An adapter holds
 * one project. `transact` gives the mutator a private copy; if the mutator
 * throws, nothing is persisted.
 */
export interface StorageAdapter {
  read(): Promise<ProjectData>;
  transact<T>(mutate: (draft: ProjectData) => T): Promise<T>;
  /** Optional: keep a copy of the current data before a destructive import. */
  backup?(): Promise<void>;
}

/** In-memory adapter for tests and for the browser before IndexedDB is wired. */
export class InMemoryAdapter implements StorageAdapter {
  private data: ProjectData;

  constructor(initial: ProjectData) {
    this.data = structuredClone(initial);
  }

  async read(): Promise<ProjectData> {
    return structuredClone(this.data);
  }

  async transact<T>(mutate: (draft: ProjectData) => T): Promise<T> {
    const draft = structuredClone(this.data);
    const result = mutate(draft);
    this.data = draft;
    return result;
  }
}
