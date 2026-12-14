import { type FormEvent, useEffect, useState, useSyncExternalStore } from 'react';
import { Link, NavLink, Outlet } from 'react-router';
import { Dialog } from '../components/Dialog';
import { ConfirmDialog } from '../components/dialogs';
import { Button, ErrorText, Field, inputClass } from '../components/bits';
import { downloadText, errorMessage, exportFileName } from '../lib/format';
import { useStore } from '../lib/store';
import { renderedScheme, toggleScheme, watchSchemeAcrossTabs } from '../lib/theme';
import { Logo } from '../components/Logo';

const NAV = [
  { to: '/app/timeline', label: 'Timeline' },
  { to: '/app/board', label: 'Board' },
  { to: '/app/architecture', label: 'Architecture' },
  { to: '/app/search', label: 'Search' },
  { to: '/app/connect', label: 'Connect' },
  { to: '/app/servers', label: 'MCP servers' },
  { to: '/app/skills', label: 'Skills' },
  { to: '/app/settings', label: 'Settings' },
  { to: '/guide', label: 'Guide' },
];

const WIDE = '(min-width: 768px)';

function useWide(): boolean {
  return useSyncExternalStore(
    (cb) => {
      const mq = window.matchMedia(WIDE);
      mq.addEventListener('change', cb);
      return () => mq.removeEventListener('change', cb);
    },
    () => window.matchMedia(WIDE).matches,
  );
}

export function AppShell() {
  const { ready, loadError } = useStore();
  if (loadError) {
    return (
      <main className="mx-auto max-w-lg p-8">
        <h1 className="mb-2 text-xl font-semibold">Browser storage is unavailable</h1>
        <p className="text-muted">
          Keelson keeps demo data in IndexedDB. It could not open ({loadError}). Private windows or blocked site data can cause this.
        </p>
      </main>
    );
  }
  if (!ready) {
    return (
      <p role="status" className="p-8 text-muted">
        Loading…
      </p>
    );
  }
  return <Shell />;
}

function Shell() {
  const wide = useWide();
  const { data, notice } = useStore();
  const [shownNotice, setShownNotice] = useState(notice);

  useEffect(() => {
    setShownNotice(notice);
    if (!notice) return;
    const t = setTimeout(() => setShownNotice(null), 4000);
    return () => clearTimeout(t);
  }, [notice]);

  const closeMenu = () => {
    if (!wide) document.getElementById('app-nav')?.hidePopover?.();
  };

  return (
    <div className="min-h-dvh bg-bg text-text">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:absolute focus:left-2 focus:top-2 focus:z-10 focus:rounded focus:bg-surface focus:p-2"
      >
        Skip to content
      </a>
      <header className="sticky top-0 z-10 flex flex-wrap items-center gap-2 border-b border-border bg-surface/95 px-4 py-2 backdrop-blur">
        <Link to="/" className="mr-2 flex items-center gap-2 font-semibold no-underline" style={{ color: 'var(--color-text)' }}>
          <Logo className="h-6 w-9" />
          Keelson
        </Link>
        {!wide && (
          <button
            type="button"
            popoverTarget="app-nav"
            aria-controls="app-nav"
            className="menu-button rounded-md border border-border px-2.5 py-1 text-sm"
          >
            Menu
          </button>
        )}
        <div className="ml-auto flex flex-wrap items-center gap-2">
          <ProjectSwitcher />
          <ExportButton />
          <ThemeToggle />
        </div>
      </header>

      <div className="mx-auto flex max-w-7xl">
        <nav aria-label="App" className={wide ? 'w-48 shrink-0 border-r border-border p-3' : ''}>
          <ul id="app-nav" {...(wide ? {} : { popover: 'auto' as const })} className={wide ? 'space-y-1' : 'app-nav-popover'}>
            {NAV.map((n) => (
              <li key={n.to}>
                <NavLink
                  to={n.to}
                  onClick={closeMenu}
                  className="block rounded-md px-3 py-1.5 text-sm hover:bg-surface-2 aria-[current=page]:bg-accent/15 aria-[current=page]:font-semibold aria-[current=page]:text-accent"
                >
                  {n.label}
                </NavLink>
              </li>
            ))}
          </ul>
        </nav>
        <main id="main" className="min-w-0 flex-1 p-4 md:p-6">
          <p className="mb-1 text-xs uppercase tracking-wide text-muted">Project</p>
          <p className="mb-4 text-sm font-medium" data-testid="active-project">
            {data?.project.name}
          </p>
          <Outlet />
        </main>
      </div>

      <div role="status" aria-live="polite" className="fixed bottom-4 left-1/2 z-20 -translate-x-1/2">
        {shownNotice && (
          <p
            className={`rounded-md border px-4 py-2 text-sm shadow-lg ${shownNotice.kind === 'error' ? 'border-rejected bg-surface text-rejected' : 'border-border bg-surface'}`}
          >
            {shownNotice.text}
          </p>
        )}
      </div>
    </div>
  );
}

function ProjectSwitcher() {
  const { mode, data, projects, switchProject } = useStore();
  const [creating, setCreating] = useState(false);
  if (mode === 'local') {
    return (
      <span className="rounded-md border border-border px-2 py-1 text-sm" title="Memory file served by keelson ui">
        Local file
      </span>
    );
  }
  return (
    <>
      <label className="flex items-center gap-1 text-sm">
        <span className="sr-only">Active project</span>
        <select
          className={`${inputClass} w-auto max-w-48`}
          value={data?.project.id}
          onChange={(e) => {
            if (e.target.value === '__new__') setCreating(true);
            else void switchProject(e.target.value);
          }}
        >
          {projects.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
          <option value="__new__">+ New project…</option>
        </select>
      </label>
      <Dialog open={creating} onClose={() => setCreating(false)} title="New project">
        <NewProjectForm onClose={() => setCreating(false)} />
      </Dialog>
    </>
  );
}

function NewProjectForm({ onClose }: { onClose: () => void }) {
  const { createProject } = useStore();
  const [name, setName] = useState('');
  const [repoPath, setRepoPath] = useState('');
  const [description, setDescription] = useState('');
  const [error, setError] = useState('');
  async function submit(e: FormEvent) {
    e.preventDefault();
    try {
      await createProject({ name, repoPath, description });
      onClose();
    } catch (err) {
      setError(errorMessage(err));
    }
  }
  return (
    <form onSubmit={submit} noValidate>
      <ErrorText>{error}</ErrorText>
      <Field label="Name">
        <input className={inputClass} value={name} onChange={(e) => setName(e.target.value)} maxLength={100} autoFocus />
      </Field>
      <Field label="Repo path (optional)">
        <input className={inputClass} value={repoPath} onChange={(e) => setRepoPath(e.target.value)} />
      </Field>
      <Field label="Description (optional)">
        <textarea className={inputClass} value={description} onChange={(e) => setDescription(e.target.value)} maxLength={500} />
      </Field>
      <div className="flex justify-end gap-2">
        <Button onClick={onClose}>Cancel</Button>
        <Button type="submit" variant="primary">
          Create
        </Button>
      </div>
    </form>
  );
}

export function ExportButton() {
  const { data } = useStore();
  const [open, setOpen] = useState(false);
  if (!data) return null;
  return (
    <>
      <Button onClick={() => setOpen(true)}>Export</Button>
      <ConfirmDialog
        open={open}
        title="Export this project?"
        confirmLabel="Download JSON"
        onClose={() => setOpen(false)}
        onConfirm={() => downloadText(exportFileName(data), JSON.stringify(data, null, 2))}
      >
        <p>
          The file holds every decision, note and history entry in <strong>{data.project.name}</strong>. Treat it as private unless the
          whole team is happy for these notes to be public.
        </p>
      </ConfirmDialog>
    </>
  );
}

function ThemeToggle() {
  const [scheme, setScheme] = useState(renderedScheme);
  useEffect(() => watchSchemeAcrossTabs(() => setScheme(renderedScheme())), []);
  const next = scheme === 'dark' ? 'light' : 'dark';
  return (
    <Button
      variant="ghost"
      onClick={() => setScheme(toggleScheme())}
      aria-label={`Switch to ${next} theme`}
      title={`Switch to ${next} theme`}
    >
      <span aria-hidden="true">{scheme === 'dark' ? '☾' : '☀'}</span>
    </Button>
  );
}
