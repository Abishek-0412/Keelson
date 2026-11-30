import { LIMITS, Memory, type ProjectData, ThroughlineError, emptyProject, slugify } from '@throughline/core';
import { type ReactNode, createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import {
  type DB,
  IndexedDbAdapter,
  type ProjectSummary,
  deleteProject,
  ensureSeeded,
  harborSeed,
  listProjects,
  openThroughlineDB,
  putProject,
  setActiveProjectId,
} from './db';

export interface Notice {
  id: number;
  text: string;
  kind: 'info' | 'error';
}

export interface StoreValue {
  ready: boolean;
  loadError: string | null;
  projects: ProjectSummary[];
  data: ProjectData | null;
  /** Runs a domain call against the active project, then refreshes the snapshot. */
  run<T>(fn: (m: Memory) => Promise<T>): Promise<T>;
  /** Read-only call against the active project; does not refresh the snapshot. */
  query<T>(fn: (m: Memory) => Promise<T>): Promise<T>;
  switchProject(id: string): Promise<void>;
  switchProjectBySlug(slug: string): Promise<boolean>;
  createProject(input: { name: string; description?: string; repoPath?: string }): Promise<void>;
  renameProject(name: string): Promise<void>;
  reloadDemo(): Promise<void>;
  wipeProject(): Promise<void>;
  importFile(text: string): Promise<ProjectData>;
  notice: Notice | null;
  notify(text: string, kind?: Notice['kind']): void;
}

const StoreContext = createContext<StoreValue | null>(null);

export function useStore(): StoreValue {
  const v = useContext(StoreContext);
  if (!v) throw new Error('useStore must be used inside <StoreProvider>');
  return v;
}

/** The active project's data; only call below a screen that has checked `ready`. */
export function useProject(): { data: ProjectData; run: StoreValue['run']; query: StoreValue['query'] } {
  const { data, run, query } = useStore();
  if (!data) throw new Error('No active project');
  return { data, run, query };
}

interface Props {
  children: ReactNode;
  openDb?: () => Promise<DB>;
  now?: () => Date;
}

export function StoreProvider({ children, openDb = openThroughlineDB, now }: Props) {
  const dbRef = useRef<DB | null>(null);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [projects, setProjects] = useState<ProjectSummary[]>([]);
  const [data, setData] = useState<ProjectData | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);
  const noticeId = useRef(0);

  const memoryFor = useCallback(
    (id: string) => new Memory(new IndexedDbAdapter(dbRef.current as DB, id), now ? { now } : {}),
    [now],
  );

  const refresh = useCallback(async (id: string) => {
    const db = dbRef.current as DB;
    const [list, snapshot] = await Promise.all([listProjects(db), new IndexedDbAdapter(db, id).read()]);
    setProjects(list);
    setData(snapshot);
    setActiveId(id);
  }, []);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const db = await openDb();
        if (cancelled) return;
        dbRef.current = db;
        await refresh(await ensureSeeded(db));
      } catch (e) {
        if (!cancelled) setLoadError(e instanceof Error ? e.message : 'Could not open browser storage');
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [openDb, refresh]);

  const notify = useCallback((text: string, kind: Notice['kind'] = 'info') => {
    noticeId.current += 1;
    setNotice({ id: noticeId.current, text, kind });
  }, []);

  const requireActive = useCallback(() => {
    if (!activeId || !dbRef.current) throw new ThroughlineError('STORAGE', 'Storage is not ready yet');
    return activeId;
  }, [activeId]);

  const run = useCallback(
    async <T,>(fn: (m: Memory) => Promise<T>): Promise<T> => {
      const id = requireActive();
      try {
        return await fn(memoryFor(id));
      } finally {
        await refresh(id);
      }
    },
    [memoryFor, refresh, requireActive],
  );

  const query = useCallback(
    async <T,>(fn: (m: Memory) => Promise<T>): Promise<T> => fn(memoryFor(requireActive())),
    [memoryFor, requireActive],
  );

  const switchProject = useCallback(
    async (id: string) => {
      await setActiveProjectId(dbRef.current as DB, id);
      await refresh(id);
    },
    [refresh],
  );

  const switchProjectBySlug = useCallback(
    async (slug: string) => {
      const match = (await listProjects(dbRef.current as DB)).find((p) => p.slug === slug);
      if (!match) return false;
      await switchProject(match.id);
      return true;
    },
    [switchProject],
  );

  const createProject = useCallback(
    async (input: { name: string; description?: string; repoPath?: string }) => {
      const db = dbRef.current as DB;
      const name = input.name.trim();
      if (!name) throw new ThroughlineError('VALIDATION', 'A project needs a name');
      const taken = new Set((await listProjects(db)).map((p) => p.slug));
      const data = emptyProject(name, {
        ...(input.description ? { description: input.description.trim().slice(0, 500) } : {}),
        ...(input.repoPath ? { repoPath: input.repoPath.trim().slice(0, 500) } : {}),
      });
      let slug = slugify(name);
      for (let n = 2; taken.has(slug); n++) slug = `${slugify(name).slice(0, 60)}-${n}`;
      data.project.slug = slug;
      await putProject(db, data);
      await switchProject(data.project.id);
    },
    [switchProject],
  );

  const renameProject = useCallback(
    async (name: string) => {
      const id = requireActive();
      const trimmed = name.trim();
      if (!trimmed || trimmed.length > 100) throw new ThroughlineError('VALIDATION', 'Names are 1 to 100 characters');
      await new IndexedDbAdapter(dbRef.current as DB, id).transact((d) => {
        d.project.name = trimmed;
        d.project.updatedAt = new Date().toISOString();
      });
      await refresh(id);
    },
    [refresh, requireActive],
  );

  const reloadDemo = useCallback(async () => {
    const seed = harborSeed();
    await putProject(dbRef.current as DB, seed);
    await switchProject(seed.project.id);
  }, [switchProject]);

  const wipeProject = useCallback(async () => {
    const id = requireActive();
    await new IndexedDbAdapter(dbRef.current as DB, id).transact((d) => {
      d.decisions = [];
      d.revisions = [];
      d.events = [];
      d.architecture_notes = [];
    });
    await refresh(id);
  }, [refresh, requireActive]);

  const importFile = useCallback(
    async (text: string): Promise<ProjectData> => {
      const db = dbRef.current as DB;
      if (new TextEncoder().encode(text).length > LIMITS.importMaxBytes) {
        throw new ThroughlineError('LIMIT', 'Import files are limited to 2 MB');
      }
      let incomingId: unknown;
      try {
        incomingId = (JSON.parse(text) as { project?: { id?: unknown } })?.project?.id;
      } catch {
        throw new ThroughlineError('VALIDATION', 'Import file is not valid JSON');
      }
      if (typeof incomingId !== 'string') throw new ThroughlineError('VALIDATION', 'Import file has no project id');
      const exists = (await listProjects(db)).some((p) => p.id === incomingId);
      if (!exists) {
        // New project: a placeholder with the same id lets the core run its usual checks.
        const placeholder = emptyProject('Importing');
        placeholder.project.id = incomingId;
        try {
          await putProject(db, placeholder);
        } catch {
          throw new ThroughlineError('VALIDATION', 'Import file has an invalid project id');
        }
      }
      try {
        const result = await memoryFor(incomingId).importProject('human', text);
        await switchProject(incomingId);
        return result;
      } catch (e) {
        if (!exists) await deleteProject(db, incomingId);
        throw e;
      }
    },
    [memoryFor, switchProject],
  );

  const value = useMemo<StoreValue>(
    () => ({
      ready: data !== null,
      loadError,
      projects,
      data,
      run,
      query,
      switchProject,
      switchProjectBySlug,
      createProject,
      renameProject,
      reloadDemo,
      wipeProject,
      importFile,
      notice,
      notify,
    }),
    [data, loadError, projects, run, query, switchProject, switchProjectBySlug, createProject, renameProject, reloadDemo, wipeProject, importFile, notice, notify],
  );

  return <StoreContext.Provider value={value}>{children}</StoreContext.Provider>;
}
