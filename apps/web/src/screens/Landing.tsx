import { Link, Navigate } from 'react-router';
import { useStore } from '../lib/store';
import { Logo } from '../components/Logo';

export const GITHUB_URL = 'https://github.com/keelson-mcp/keelson';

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
      </main>
      <footer className="mx-auto max-w-5xl px-4 py-8 text-sm text-muted">MIT licensed · Local-first · No database required</footer>
    </div>
  );
}
