import { Link } from 'react-router';
import type { PageHelp } from '../../help/pages';
import { Button } from '../bits';
import { Dialog } from '../Dialog';

/** The page's guide: what it is for, then each step with a screenshot of where to click. */
export function HelpDialog({ help, open, onClose }: { help: PageHelp; open: boolean; onClose: () => void }) {
  return (
    <Dialog open={open} onClose={onClose} title={`How to use ${help.title}`} extraWide>
      <p data-initial-focus tabIndex={-1} className="mb-6 max-w-3xl text-sm text-muted outline-none">
        {help.summary}
      </p>
      <ol className="space-y-8">
        {help.steps.map((s, i) => (
          <li key={s.title} className="text-sm">
            <h2 className="mb-1.5 flex items-center gap-3 text-base font-semibold">
              <span
                aria-hidden="true"
                className="grid size-7 shrink-0 place-items-center rounded-full bg-accent text-sm font-semibold text-accent-fg"
              >
                {i + 1}
              </span>
              {s.title}
            </h2>
            <div className="max-w-3xl pl-10 text-muted [&_b]:font-semibold [&_b]:text-text">{s.body}</div>
            {s.shot && (
              <img
                src={s.shot.file}
                alt={s.shot.alt}
                width={1770}
                height={1140}
                loading="lazy"
                className="mt-3 ml-10 w-[calc(100%-2.5rem)] rounded-lg border border-border shadow-sm"
              />
            )}
          </li>
        ))}
      </ol>
      <div className="mt-8 flex flex-wrap items-center justify-between gap-3 border-t border-border pt-4 text-sm">
        <Link to="/guide" onClick={onClose}>
          Read the full guide
        </Link>
        <Button variant="primary" onClick={onClose}>
          Close
        </Button>
      </div>
    </Dialog>
  );
}
