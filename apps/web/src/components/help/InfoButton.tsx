import { Button } from '../bits';
import { usePageHelp } from './context';

/** The ⓘ button in the header: opens the current page's guide with screenshots. */
export function InfoButton() {
  const page = usePageHelp();
  if (!page) return null;
  const label = `How to use ${page.help.title}`;
  return (
    <Button variant="ghost" onClick={page.open} aria-label={label} title={label}>
      <svg
        viewBox="0 0 24 24"
        aria-hidden="true"
        className="size-5"
        fill="none"
        stroke="currentColor"
        strokeWidth={1.7}
        strokeLinecap="round"
      >
        <circle cx="12" cy="12" r="9" />
        <path d="M12 11v5M12 7.6v.1" />
      </svg>
    </Button>
  );
}
