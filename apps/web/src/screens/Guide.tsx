import { useEffect, useRef } from 'react';
import { Link } from 'react-router';
import guideSource from '../../../../docs/how-to-run.md?raw';
import { DocMarkdown } from '../components/DocMarkdown';
import { parseGuide } from '../lib/guide';
import { useStore } from '../lib/store';

// The page renders docs/how-to-run.md, so the repo guide and the site never disagree.
const GUIDE = parseGuide(guideSource);

const FLOW = [
  { step: 'Agent proposes', detail: '`remember` saves it as proposed' },
  { step: 'You review', detail: 'accept or reject on the board' },
  { step: 'Saved in your repo', detail: '.keelson/memory.json' },
  { step: 'Every agent recalls', detail: '`recall` in any client, any session' },
];

/**
 * Highlights the table-of-contents link for the section in view. Browsers with
 * `scroll-target-group` do the styling in CSS (`:target-current`); others get
 * an IntersectionObserver fallback. Both keep `aria-current` in sync.
 */
function useScrollSpy(nav: React.RefObject<HTMLElement | null>) {
  useEffect(() => {
    const root = nav.current;
    if (!root) return;
    const links = [...root.querySelectorAll<HTMLAnchorElement>('a[href^="#"]')];
    const mark = (active: Element | null) => {
      for (const link of links) {
        const on = link === active;
        link.classList.toggle('target-current', on);
        if (on) link.setAttribute('aria-current', 'true');
        else link.removeAttribute('aria-current');
      }
    };

    if (typeof CSS !== 'undefined' && CSS.supports('scroll-target-group: auto')) {
      const sync = () => mark(root.querySelector('a:target-current'));
      sync();
      // Check once per frame while scrolling, and after a table-of-contents jump: Chrome updates
      // :target-current only after the jump's scroll events, so wait for the hash change too.
      let frame = 0;
      const later = () => {
        cancelAnimationFrame(frame);
        frame = requestAnimationFrame(() => {
          frame = requestAnimationFrame(sync);
        });
      };
      document.addEventListener('scroll', later, { passive: true });
      window.addEventListener('hashchange', later);
      return () => {
        cancelAnimationFrame(frame);
        document.removeEventListener('scroll', later);
        window.removeEventListener('hashchange', later);
      };
    }
    if (typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(
      (entries) => {
        for (const e of entries) if (e.isIntersecting) mark(links.find((l) => l.hash === `#${e.target.id}`) ?? null);
      },
      { rootMargin: '-45% 0px -50% 0px' },
    );
    for (const l of links) {
      const target = document.getElementById(decodeURIComponent(l.hash.slice(1)));
      if (target) observer.observe(target);
    }
    return () => observer.disconnect();
  }, [nav]);
}

function Toc({ id }: { id: string }) {
  return (
    <ol className="space-y-1 text-sm">
      {GUIDE.sections.map((s) => (
        <li key={s.id}>
          <a href={`#${s.id}`} className="block rounded px-2 py-1 text-muted no-underline hover:bg-surface-2 hover:text-text" data-toc={id}>
            {s.title}
          </a>
        </li>
      ))}
    </ol>
  );
}

export function Guide() {
  const nav = useRef<HTMLElement>(null);
  useScrollSpy(nav);
  const local = useStore().mode === 'local';

  useEffect(() => {
    const previous = document.title;
    document.title = 'How to run · Keelson';
    return () => {
      document.title = previous;
    };
  }, []);

  return (
    <div className="min-h-dvh bg-bg text-text">
      <header className="border-b border-border bg-surface">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-3">
          <Link to={local ? '/app/board' : '/'} className="font-semibold text-text no-underline">
            Keelson
          </Link>
          <nav aria-label="Site" className="flex gap-4 text-sm">
            <Link to="/app/board">Dashboard</Link>
            <Link to="/app/connect">Connect</Link>
          </nav>
        </div>
      </header>

      <div className="mx-auto max-w-6xl px-4 py-8 lg:grid lg:grid-cols-[14rem_minmax(0,1fr)] lg:gap-10">
        <aside className="hidden lg:block">
          <nav ref={nav} aria-label="On this page" className="toc sticky top-6 max-h-[calc(100dvh-3rem)] overflow-y-auto">
            <p className="mb-2 px-2 text-xs font-semibold tracking-wide text-muted uppercase">On this page</p>
            <Toc id="side" />
          </nav>
        </aside>

        <main className="min-w-0">
          <h1 className="text-3xl font-bold tracking-tight">{GUIDE.title}</h1>
          <div className="mt-3 max-w-3xl text-muted">
            <DocMarkdown text={GUIDE.intro} />
          </div>

          <section aria-labelledby="flow-title" className="mt-8 rounded-xl border border-border bg-surface p-4">
            <h2 id="flow-title" className="mb-3 font-semibold">
              How it works, in four steps
            </h2>
            <ol className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {FLOW.map((f, i) => (
                <li key={f.step} className="flow-step rounded-lg border border-border bg-bg p-3">
                  <span className="text-xs font-semibold text-accent">Step {i + 1}</span>
                  <p className="font-medium">{f.step}</p>
                  <p className="text-sm text-muted">{f.detail.replace(/`/g, '')}</p>
                </li>
              ))}
            </ol>
            <p className="mt-3 text-sm text-muted">
              Agents can never accept their own proposals; only a person turns a proposal into a decision.
            </p>
          </section>

          <details className="mt-6 rounded-lg border border-border bg-surface p-3 lg:hidden">
            <summary className="cursor-pointer font-medium">On this page</summary>
            <nav aria-label="On this page (compact)" className="mt-2">
              <Toc id="top" />
            </nav>
          </details>

          {GUIDE.sections.map((s) => (
            <section key={s.id} id={s.id} tabIndex={-1} aria-labelledby={`${s.id}-h`} className="guide-section mt-12 scroll-mt-6">
              <h2 id={`${s.id}-h`} className="mb-3 border-b border-border pb-2 text-2xl font-semibold">
                {s.title}
              </h2>
              <DocMarkdown text={s.body} />
            </section>
          ))}

          <p className="mt-12 text-sm text-muted">
            This page is generated from <code>docs/how-to-run.md</code>. Diagrams of the design live in <code>docs/architecture.md</code>{' '}
            and <code>docs/workflows.md</code>.
          </p>
        </main>
      </div>
    </div>
  );
}
