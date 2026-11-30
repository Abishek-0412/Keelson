import { render } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { RouterProvider, createMemoryRouter } from 'react-router';
import { openThroughlineDB } from '../src/lib/db';
import { StoreProvider } from '../src/lib/store';
import { routes } from '../src/routes';

let n = 0;
export const freshDbName = () => `test-${Date.now()}-${++n}`;

/** Renders the whole app at `path` against a fresh IndexedDB database. */
export function renderApp(path = '/app/board', dbName = freshDbName()) {
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  const user = userEvent.setup();
  const utils = render(
    <StoreProvider openDb={() => openThroughlineDB(dbName)}>
      <RouterProvider router={router} />
    </StoreProvider>,
  );
  return { ...utils, user, router, dbName };
}
