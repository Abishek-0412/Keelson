import { useState } from 'react';
import { usePageHelp } from './context';

const KEY = 'keelson:steps-closed';

function readClosed(): string[] {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? '[]');
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
}

function rememberClosed(title: string, closed: boolean): void {
  try {
    const rest = readClosed().filter((t) => t !== title);
    localStorage.setItem(KEY, JSON.stringify(closed ? [...rest, title] : rest));
  } catch {
    // Storage blocked: the steps simply open again next time.
  }
}

/** The page's setup steps under its title: open until you close them once, then a one-line summary. */
export function PageSteps() {
  const page = usePageHelp();
  const title = page?.help.title ?? '';
  const [open, setOpen] = useState(() => !readClosed().includes(title));
  if (!page) return null;

  return (
    <details
      open={open}
      onToggle={(e) => {
        const now = e.currentTarget.open;
        setOpen(now);
        rememberClosed(title, !now);
      }}
      className="mb-6 max-w-3xl rounded-xl border border-border bg-surface text-sm"
    >
      <summary className="cursor-pointer select-none rounded-xl px-4 py-3 font-semibold hover:bg-surface-2">
        How to set up {page.help.title}
      </summary>
      <div className="px-4 pb-4">
        <ol className="list-decimal space-y-1.5 pl-5 text-muted marker:font-semibold marker:text-accent">
          {page.help.steps.map((s) => (
            <li key={s.title}>
              <span className="font-medium text-text">{s.title}.</span> {s.body}
            </li>
          ))}
        </ol>
        <button type="button" onClick={page.open} className="mt-3 font-medium text-accent hover:underline">
          Show the steps with screenshots
        </button>
      </div>
    </details>
  );
}
