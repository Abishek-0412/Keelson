import { type ReactNode, useEffect, useState } from 'react';
import { useLocation } from 'react-router';
import { helpFor } from '../../help/pages';
import { HelpCtx } from './context';
import { HelpDialog } from './HelpDialog';

/** The current page's guide, and one popup that the header button and the page's own steps both open. */
export function HelpProvider({ children }: { children: ReactNode }) {
  const { pathname } = useLocation();
  const help = helpFor(pathname);
  const [shown, setShown] = useState(false);

  // A guide belongs to its page: leaving the page closes it.
  // biome-ignore lint/correctness/useExhaustiveDependencies: runs on navigation only
  useEffect(() => setShown(false), [pathname]);

  return (
    <HelpCtx.Provider value={help ? { help, open: () => setShown(true) } : null}>
      {children}
      {help && <HelpDialog help={help} open={shown} onClose={() => setShown(false)} />}
    </HelpCtx.Provider>
  );
}
