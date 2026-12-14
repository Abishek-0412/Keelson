import { LIMITS, Memory, type ProjectData, KeelsonError, emptyProject, slugify } from '@keelson/core';
import { type ReactNode, createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { type Backend, LOCAL_POLL_MS, browserBackend, localBackend } from './backends';
import { type DB, type ProjectSummary, harborSeed, openKeelsonDB } from './db';
import { HttpAdapter } from './local';

export { LOCAL_POLL_MS } from './backends';

export interface Notice {
  id: number;
  text: string;
  kind: 'info' | 'error';
}

export interface StoreValue {
  mode: Backend['mode'];
  /** How to reach `keelson ui` (local mode only), for pages with their own API such as MCP servers. */
  local: LocalAccess | null;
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

export interface LocalAccess {
  token: string;
  fetch?: typeof fetch;
  /** Running inside the desktop app, which hides pages meant for the browser and terminal. */
  desktop?: boolean;
}

interface Props {
  children: ReactNode;
  openDb?: () => Promise<DB>;
  /** Run against `keelson ui` instead of IndexedDB. */
  local?: LocalAccess;
  now?: () => Date;
}

export function StoreProvider({ children, openDb = openKeelsonDB, local, now }: Props) {
  const mode: Backend['mode'] = local ? 'local' : 'browser';
  const backendRef = useRef<Backend | null>(null);
  const localRef = useRef(local);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [projects, setProjects] = useState<ProjectSummary[]>([]);
  const [data, setData] = useState<ProjectData | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);
  const noticeId = useRef(0);

  const backend = useCallback(() => backendRef.current as Backend, []);

  const memoryFor = useCallback((id: string) => new Memory(backend().adapter(id), now ? { now } : {}), [now, backend]);

  const refresh = useCallback(
    async (id: string) => {
      const b = backend();
      const snapshot = await b.adapter(id).read();
      setProjects(await b.list());
      setData(snapshot);
      setActiveId(id);
    },
    [backend],
  );

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const opts = localRef.current;
        const b = opts ? localBackend(new HttpAdapter(opts.token, opts.fetch)) : browserBackend(await openDb());
        if (cancelled) return;
        backendRef.current = b;
        await refresh(await b.start());
      } catch (e) {
        if (!cancelled) setLoadError(e instanceof Error ? e.message : 'Could not open storage');
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [openDb, refresh]);

  // Local mode: pick up cards an agent wrote to the file while the page is open.
  useEffect(() => {
    if (mode !== 'local' || !activeId) return;
    const timer = setInterval(() => {
      if (document.visibilityState !== 'visible') return;
      const http = backend().adapter(activeId) as HttpAdapter;
      const seen = http.version;
      http
        .read()
        .then((snapshot) => {
          if (http.version !== seen) setData(snapshot);
        })
        .catch(() => {});
    }, LOCAL_POLL_MS);
    return () => clearInterval(timer);
  }, [mode, activeId, backend]);

  const notify = useCallback((text: string, kind: Notice['kind'] = 'info') => {
    noticeId.current += 1;
    setNotice({ id: noticeId.current, text, kind });
  }, []);

  const requireActive = useCallback(() => {
    if (!activeId || !backendRef.current) throw new KeelsonError('STORAGE', 'Storage is not ready yet');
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
      await backend().setActive(id);
      await refresh(id);
    },
    [refresh, backend],
  );

  const switchProjectBySlug = useCallback(
    async (slug: string) => {
      const match = (await backend().list()).find((p) => p.slug === slug);
      if (!match) return false;
      await switchProject(match.id);
      return true;
    },
    [switchProject, backend],
  );

  const createProject = useCallback(
    async (input: { name: string; description?: string; repoPath?: string }) => {
      const name = input.name.trim();
      if (!name) throw new KeelsonError('VALIDATION', 'A project needs a name');
      const taken = new Set((await backend().list()).map((p) => p.slug));
      const data = emptyProject(name, {
        ...(input.description ? { description: input.description.trim().slice(0, 500) } : {}),
        ...(input.repoPath ? { repoPath: input.repoPath.trim().slice(0, 500) } : {}),
      });
      let slug = slugify(name);
      for (let n = 2; taken.has(slug); n++) slug = `${slugify(name).slice(0, 60)}-${n}`;
      data.project.slug = slug;
      await backend().put(data);
      await switchProject(data.project.id);
    },
    [switchProject, backend],
  );

  const renameProject = useCallback(
    async (name: string) => {
      const id = requireActive();
      const trimmed = name.trim();
      if (!trimmed || trimmed.length > 100) throw new KeelsonError('VALIDATION', 'Names are 1 to 100 characters');
      await backend()
        .adapter(id)
        .transact((d) => {
          d.project.name = trimmed;
          d.project.updatedAt = new Date().toISOString();
        });
      await refresh(id);
    },
    [refresh, requireActive, backend],
  );

  const reloadDemo = useCallback(async () => {
    const seed = harborSeed();
    await backend().put(seed);
    await switchProject(seed.project.id);
  }, [switchProject, backend]);

  const wipeProject = useCallback(async () => {
    const id = requireActive();
    await backend()
      .adapter(id)
      .transact((d) => {
        d.decisions = [];
        d.revisions = [];
        d.events = [];
        d.architecture_notes = [];
      });
    await refresh(id);
  }, [refresh, requireActive, backend]);

  const importFile = useCallback(
    async (text: string): Promise<ProjectData> => {
      const b = backend();
      if (new TextEncoder().encode(text).length > LIMITS.importMaxBytes) {
        throw new KeelsonError('LIMIT', 'Import files are limited to 2 MB');
      }
      let incomingId: unknown;
      try {
        incomingId = (JSON.parse(text) as { project?: { id?: unknown } })?.project?.id;
      } catch {
        throw new KeelsonError('VALIDATION', 'Import file is not valid JSON');
      }
      if (typeof incomingId !== 'string') throw new KeelsonError('VALIDATION', 'Import file has no project id');
      if (b.mode === 'local') {
        // One file, one project: the core refuses a file from another project.
        const result = await memoryFor(requireActive()).importProject('human', text);
        await refresh(result.project.id);
        return result;
      }
      const exists = (await b.list()).some((p) => p.id === incomingId);
      if (!exists) {
        // New project: a placeholder with the same id lets the core run its usual checks.
        const placeholder = emptyProject('Importing');
        placeholder.project.id = incomingId;
        try {
          await b.put(placeholder);
        } catch {
          throw new KeelsonError('VALIDATION', 'Import file has an invalid project id');
        }
      }
      try {
        const result = await memoryFor(incomingId).importProject('human', text);
        await switchProject(incomingId);
        return result;
      } catch (e) {
        if (!exists) await b.remove(incomingId);
        throw e;
      }
    },
    [memoryFor, refresh, requireActive, switchProject, backend],
  );

  const value = useMemo<StoreValue>(
    () => ({
      mode,
      local: localRef.current ?? null,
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
    [
      mode,
      data,
      loadError,
      projects,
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
    ],
  );

  return <StoreContext.Provider value={value}>{children}</StoreContext.Provider>;
}
