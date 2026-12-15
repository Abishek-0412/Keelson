import { createContext, useContext } from 'react';
import type { PageHelp } from '../../help/pages';

export interface Help {
  help: PageHelp;
  /** Opens the guide with screenshots for the current page. */
  open: () => void;
}

export const HelpCtx = createContext<Help | null>(null);

/** The current page's guide, or null on pages without one (or outside the app shell). */
export const usePageHelp = () => useContext(HelpCtx);
