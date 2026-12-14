import { Link, Navigate } from 'react-router';
import { useStore } from '../lib/store';
import { Logo } from '../components/Logo';

export const GITHUB_URL = 'https://github.com/Abishek-0412/Keelson';

/** Installers attached to the newest GitHub release; the file names stay the same across versions (electron-builder.yml). */
export const DOWNLOAD_BASE = `${GITHUB_URL}/releases/latest/download`;

type OsId = 'windows' | 'deb' | 'appimage';
export const DOWNLOADS: Array<{ id: OsId; label: string; file: string; detail: string; command?: string; note?: string }> = [
  {
    id: 'windows',
    label: 'Windows',
    file: 'Keelson-Setup-x64.exe',
    detail: 'Windows 10 and 11, 64-bit. Installs for your user, no administrator rights needed.',
    note: 'Windows may say it protected your PC, because the installer is not signed yet. Choose More info, then Run anyway.',
  },
  {
    id: 'deb',
    label: 'Ubuntu and Debian',
    file: 'Keelson-linux-amd64.deb',
    detail: '64-bit. Install it from a terminal in your Downloads folder, then open Keelson from the app menu.',
    command: 'sudo apt install ./Keelson-linux-amd64.deb',
  },
  {
    id: 'appimage',
    label: 'Other Linux (AppImage)',
    file: 'Keelson-linux-x86_64.AppImage',
    detail: 'Any 64-bit Linux. Make the file executable, then run it.',
    command: 'chmod +x Keelson-linux-x86_64.AppImage',
    note: 'Ubuntu 22.04 and later need the libfuse2 package first (libfuse2t64 on 24.04).',
  },
];

/** The download that fits the visitor's computer, if we can tell. */
function suggestedDownload(): OsId | null {
  const ua = typeof navigator === 'undefined' ? '' : navigator.userAgent;
  if (/Windows/i.test(ua)) return 'windows';
  if (/Linux/i.test(ua) && !/Android/i.test(ua)) return 'deb';
  return null;
}

function Downloads() {
  const suggested = suggestedDownload();
  return (
    <section id="download" aria-labelledby="download-title" className="border-t border-border bg-surface">
      <div className="mx-auto max-w-5xl px-4 py-12">
        <h2 id="download-title" className="mb-2 text-xl font-semibold">
          Download the desktop app
        </h2>
        <p className="mb-6 max-w-2xl text-muted">
          The dashboard and agent setup in one window. Everything stays on your computer: no account, and nothing else to install.
        </p>
        <ul className="grid gap-4 md:grid-cols-3">
          {DOWNLOADS.map((d) => (
            <li key={d.id} className="flex flex-col gap-2 rounded-xl border border-border bg-bg p-5">
              <h3 className="flex flex-wrap items-center gap-2 font-semibold">
                {d.label}
                {suggested === d.id && (
                  <span className="rounded-full bg-accent/15 px-2 py-0.5 text-xs font-medium text-accent">For this computer</span>
                )}
              </h3>
              <p className="text-sm text-muted">{d.detail}</p>
              {d.command && <code className="block overflow-x-auto rounded-md bg-surface-2 px-2 py-1 text-xs">{d.command}</code>}
              {d.note && <p className="text-xs text-muted">{d.note}</p>}
              <a
                href={`${DOWNLOAD_BASE}/${d.file}`}
                className="mt-auto rounded-md bg-accent px-4 py-2 text-center font-medium text-accent-fg no-underline hover:opacity-90"
                aria-label={`Download for ${d.label}`}
              >
                Download
              </a>
              <span className="text-center font-mono text-xs text-muted">{d.file}</span>
            </li>
          ))}
        </ul>
        <p className="mt-4 text-sm text-muted">
          Release notes and earlier versions are on the <a href={`${GITHUB_URL}/releases`}>releases page</a>. Install, update and uninstall
          steps: <a href={`${GITHUB_URL}/blob/main/docs/desktop.md`}>desktop guide</a>.
        </p>
      </div>
    </section>
  );
}

const STEPS = [
  { title: 'Agents propose', body: 'Claude, Cursor or Copilot call remember. The decision lands as Proposed, never as canon.' },
  { title: 'You accept', body: 'Review the inbox on the board. Accept, reject with a reason, or supersede an old call.' },
  { title: 'Every session recalls', body: 'A new chat asks “what did we decide about auth?” and gets the accepted card, with its id.' },
];

export function Landing() {
  // `keelson ui` is a working tool, not a pitch: go straight to the board.
  if (useStore().mode === 'local') return <Navigate to="/app/board" replace />;
  return (
    <div className="min-h-dvh bg-bg text-text">
      <header className="mx-auto flex max-w-5xl items-center justify-between px-4 py-4">
        <span className="flex items-center gap-2 font-semibold">
          <Logo className="h-7 w-10" />
          Keelson
        </span>
        <nav aria-label="Site" className="flex gap-4 text-sm">
          <a href="#download">Download</a>
          <Link to="/guide">How to run</Link>
          <Link to="/app/connect">Connect</Link>
          <a href={GITHUB_URL} rel="noopener noreferrer">
            GitHub
          </a>
        </nav>
      </header>
      <main>
        <section className="mx-auto max-w-5xl px-4 py-16">
          <h1 className="max-w-3xl text-4xl font-bold tracking-tight sm:text-5xl">A shared decision memory for your AI coding agents.</h1>
          <p className="mt-4 max-w-2xl text-lg text-muted">
            Claude, Cursor, Copilot and ChatGPT never start a session blank. Every decision is inspectable, portable, and reviewed by a
            human before it becomes canon.
          </p>
          <div className="mt-8 flex flex-wrap gap-3">
            <Link to="/p/harbor-api" className="rounded-md bg-accent px-4 py-2 font-medium text-accent-fg hover:opacity-90">
              Try the demo
            </Link>
            <a href="#download" className="rounded-md border border-border px-4 py-2 font-medium no-underline hover:bg-surface-2">
              Download the app
            </a>
            <Link to="/app/connect" className="rounded-md border border-border px-4 py-2 font-medium hover:bg-surface-2">
              Connect an agent
            </Link>
            <Link to="/guide" className="rounded-md border border-border px-4 py-2 font-medium hover:bg-surface-2">
              How it works
            </Link>
          </div>
          <p className="mt-3 text-sm text-muted">No account. The demo runs in your browser on a fictional project, Harbor API.</p>
        </section>

        <section className="border-y border-border bg-surface">
          <div className="mx-auto grid max-w-5xl gap-8 px-4 py-12 md:grid-cols-2">
            <div>
              <h2 className="mb-2 text-xl font-semibold">The problem</h2>
              <p className="text-muted">
                Every new agent session starts blank. You re-explain the stack, the option you already rejected, and the rules the repo
                depends on. Cursor memories don't reach Claude; Claude memories don't reach Copilot.
              </p>
            </div>
            <div>
              <h2 className="mb-2 text-xl font-semibold">The fix</h2>
              <p className="text-muted">
                One project-scoped decision log, shared by every MCP client. It's a plain JSON file in your repo and a board you can read,
                not a hidden vendor memory.
              </p>
            </div>
          </div>
        </section>

        <section className="mx-auto max-w-5xl px-4 py-12">
          <h2 className="mb-6 text-xl font-semibold">How it works</h2>
          <ol className="grid gap-4 md:grid-cols-3">
            {STEPS.map((s, i) => (
              <li key={s.title} className="rounded-xl border border-border bg-surface p-5">
                <p className="mb-1 text-sm text-muted">Step {i + 1}</p>
                <h3 className="mb-2 font-semibold">{s.title}</h3>
                <p className="text-sm text-muted">{s.body}</p>
              </li>
            ))}
          </ol>
        </section>
        <Downloads />
      </main>
      <footer className="mx-auto max-w-5xl px-4 py-8 text-sm text-muted">MIT licensed · Local-first · No database required</footer>
    </div>
  );
}
