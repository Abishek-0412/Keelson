import { type FormEvent, useEffect, useState, useSyncExternalStore } from 'react';
import { Link, NavLink, Outlet } from 'react-router';
import { Dialog } from '../components/Dialog';
import { ConfirmDialog } from '../components/dialogs';
import { Button, ErrorText, Field, inputClass } from '../components/bits';
import { downloadText, errorMessage, exportFileName } from '../lib/format';
import { useStore } from '../lib/store';
import { renderedScheme, toggleScheme, watchSchemeAcrossTabs } from '../lib/theme';
import { Logo } from '../components/Logo';
import { UpdateBanner } from '../components/UpdateBanner';
import { HelpProvider } from '../components/help/HelpProvider';
import { InfoButton } from '../components/help/InfoButton';

/** Outline icons (24px grid) for the navigation. */
const ICONS: Record<string, string> = {
  timeline: 'M12 7v5l3 2M12 3a9 9 0 100 18 9 9 0 000-18z',
  board: 'M4 4h5v16H4zM10.5 4h5v10h-5zM17 4h3v13h-3z',
  architecture: 'M12 3l9 5-9 5-9-5zM3 13l9 5 9-5M3 17.5l9 5 9-5',
  search: 'M11 4a7 7 0 110 14 7 7 0 010-14zM20 20l-4-4',
  connect: 'M9 7V3M15 7V3M6 7h12v4a6 6 0 01-12 0zM12 17v4',
  servers: 'M4 5h16v5H4zM4 14h16v5H4zM8 7.5h.01M8 16.5h.01',
  rules: 'M12 3l7 3v5c0 4.5-3 8.5-7 10-4-1.5-7-5.5-7-10V6zM9 12l2 2 4-4',
  skills: 'M12 3l2.6 5.4 5.9.8-4.3 4.1 1 5.8L12 16.4 6.8 19.1l1-5.8L3.5 9.2l5.9-.8z',
  settings:
    'M12 9a3 3 0 100 6 3 3 0 000-6zM19 12l2-1-1-3-2.2.2-1.5-1.5L16.5 4l-3-1-1 2h-1l-1-2-3 1 .2 2.2L6.2 7.7 4 7.5l-1 3 2 1v1l-2 1 1 3 2.2-.2 1.5 1.5L7.5 20l3 1 1-2h1l1 2 3-1-.2-2.2 1.5-1.5 2.2.2 1-3-2-1z',
  guide: 'M5 4h10a4 4 0 014 4v12H9a4 4 0 01-4-4zM5 16a4 4 0 014-4h10M9 8h6',
};

function Icon({ name }: { name: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      aria-hidden="true"
      className="size-5 shrink-0"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.7}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d={ICONS[name]} />
    </svg>
  );
}

/** `desktop: false` pages are left out of the desktop app. */
const NAV = [
  { to: '/app/timeline', label: 'Timeline', icon: 'timeline', group: 'Decisions' },
  { to: '/app/board', label: 'Board', icon: 'board', group: 'Decisions' },
  { to: '/app/architecture', label: 'Architecture', icon: 'architecture', group: 'Decisions' },
  { to: '/app/search', label: 'Search', icon: 'search', group: 'Decisions' },
  { to: '/app/connect', label: 'Connect', icon: 'connect', group: 'Agents' },
  { to: '/app/servers', label: 'MCP servers', icon: 'servers', group: 'Agents' },
  { to: '/app/skills', label: 'Skills', icon: 'skills', group: 'Agents' },
  { to: '/app/rulewarden', label: 'Rulewarden', icon: 'rules', group: 'Agents' },
  { to: '/app/settings', label: 'Settings', icon: 'settings', group: 'Help', desktop: false },
  { to: '/guide', label: 'Guide', icon: 'guide', group: 'Help' },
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

function Brand({ compact = false }: { compact?: boolean }) {
  return (
    <Link to="/" className="flex items-center gap-2.5 font-semibold tracking-tight text-text no-underline">
      <Logo className="h-6 w-9 shrink-0" />
      <span className={compact ? '' : 'sr-only lg:not-sr-only'}>Keelson</span>
    </Link>
  );
}

function Shell() {
  const wide = useWide();
  const { notice, local } = useStore();
  const desktop = local?.desktop === true;
  const nav = desktop ? NAV.filter((n) => n.desktop !== false) : NAV;
  const groups = [...new Set(nav.map((n) => n.group))];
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

  // Wide: a sidebar with labels (lg and up) or an icon rail (md). Narrow: the list is a popover under Menu.
  const links = (
    <ul id="app-nav" {...(wide ? {} : { popover: 'auto' as const })} className={wide ? 'space-y-5' : 'app-nav-popover space-y-4'}>
      {groups.map((g) => (
        <li key={g}>
          <p className={`mb-1.5 px-3 text-[0.7rem] font-semibold uppercase tracking-wider text-muted ${wide ? 'hidden lg:block' : ''}`}>
            {g}
          </p>
          <ul className="space-y-0.5">
            {nav
              .filter((n) => n.group === g)
              .map((n) => (
                <li key={n.to}>
                  <NavLink
                    to={n.to}
                    onClick={closeMenu}
                    title={n.label}
                    className="relative flex items-center gap-3 rounded-lg px-3 py-2 text-sm text-muted no-underline transition-colors hover:bg-surface-2 hover:text-text max-lg:md:justify-center aria-[current=page]:bg-accent/12 aria-[current=page]:font-semibold aria-[current=page]:text-accent aria-[current=page]:before:absolute aria-[current=page]:before:inset-y-2 aria-[current=page]:before:-left-3 aria-[current=page]:before:w-1 aria-[current=page]:before:rounded-full aria-[current=page]:before:bg-accent"
                  >
                    <Icon name={n.icon} />
                    <span className={wide ? 'sr-only lg:not-sr-only' : ''}>{n.label}</span>
                  </NavLink>
                </li>
              ))}
          </ul>
        </li>
      ))}
    </ul>
  );

  return (
    <HelpProvider>
      <div className="flex min-h-dvh bg-bg text-text">
        <a
          href="#main"
          className="sr-only focus:not-sr-only focus:absolute focus:left-2 focus:top-2 focus:z-30 focus:rounded focus:bg-surface focus:p-2"
        >
          Skip to content
        </a>

        {wide && (
          <aside className="sticky top-0 flex h-dvh w-18 shrink-0 flex-col border-r border-border bg-surface px-3 py-4 lg:w-60">
            <div className="mb-6 flex justify-center px-1 lg:justify-start lg:px-3">
              <Brand />
            </div>
            <nav aria-label="App" className="-mx-3 flex-1 overflow-y-auto px-3">
              {links}
            </nav>
          </aside>
        )}

        <div className="flex min-w-0 flex-1 flex-col">
          <header className="sticky top-0 z-10 flex flex-wrap items-center gap-2 border-b border-border bg-surface/85 px-4 py-2.5 backdrop-blur-md md:px-6 lg:px-8">
            {!wide && (
              <>
                <div className="mr-1">
                  <Brand compact />
                </div>
                <button
                  type="button"
                  popoverTarget="app-nav"
                  aria-controls="app-nav"
                  className="menu-button rounded-lg border border-border px-3 py-1 text-sm shadow-xs"
                >
                  Menu
                </button>
                <nav aria-label="App">{links}</nav>
              </>
            )}
            <div className="ml-auto flex flex-wrap items-center gap-2">
              <ProjectSwitcher />
              <InfoButton />
              <ThemeToggle />
            </div>
          </header>
          {desktop && <UpdateBanner />}
          <main id="main" className="min-w-0 flex-1 px-4 py-6 md:px-6 lg:px-8 lg:py-8">
            <Outlet />
          </main>
        </div>

        <div role="status" aria-live="polite" className="fixed bottom-4 left-1/2 z-20 -translate-x-1/2">
          {shownNotice && (
            <p
              className={`rounded-xl border px-4 py-2.5 text-sm shadow-xl ${shownNotice.kind === 'error' ? 'border-rejected bg-surface text-rejected' : 'border-border bg-surface'}`}
            >
              {shownNotice.text}
            </p>
          )}
        </div>
      </div>
    </HelpProvider>
  );
}

function ProjectSwitcher() {
  const { mode, data, projects, switchProject } = useStore();
  const [creating, setCreating] = useState(false);
  // A local dashboard serves one memory file, so there is nothing to switch.
  if (mode === 'local') return null;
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
