import { useEffect, useState } from 'react';
import { Link, Navigate, type RouteObject, useParams } from 'react-router';
import { useStore } from './lib/store';
import { AppShell } from './screens/AppShell';
import { Architecture } from './screens/Architecture';
import { Board } from './screens/Board';
import { Connect } from './screens/Connect';
import { DecisionDetail } from './screens/DecisionDetail';
import { Landing } from './screens/Landing';
import { Search } from './screens/Search';
import { Settings } from './screens/Settings';
import { Timeline } from './screens/Timeline';

/** /p/:slug and /p/:slug/d/:id: switch to the project by slug, then open the board or the card. */
function ProjectLink() {
  const { slug = '', id } = useParams();
  const { ready, switchProjectBySlug } = useStore();
  const [state, setState] = useState<'pending' | 'ok' | 'missing'>('pending');

  useEffect(() => {
    if (!ready) return;
    let cancelled = false;
    switchProjectBySlug(slug).then((ok) => !cancelled && setState(ok ? 'ok' : 'missing'));
    return () => {
      cancelled = true;
    };
  }, [ready, slug, switchProjectBySlug]);

  if (state === 'ok') return <Navigate to={id ? `/app/d/${id}` : '/app/board'} replace />;
  if (state === 'missing') {
    return (
      <main className="mx-auto max-w-lg p-8">
        <h1 className="mb-2 text-xl font-semibold">Project not found</h1>
        <p className="text-muted">
          There is no project “{slug}” in this browser. <Link to="/app/board">Open the dashboard</Link>
        </p>
      </main>
    );
  }
  return (
    <p role="status" className="p-8 text-muted">
      Opening project…
    </p>
  );
}

function NotFound() {
  return (
    <main className="mx-auto max-w-lg p-8">
      <h1 className="mb-2 text-xl font-semibold">Page not found</h1>
      <Link to="/">Go to the home page</Link>
    </main>
  );
}

export const routes: RouteObject[] = [
  { path: '/', element: <Landing /> },
  {
    path: '/app',
    element: <AppShell />,
    children: [
      { index: true, element: <Navigate to="board" replace /> },
      { path: 'timeline', element: <Timeline /> },
      { path: 'board', element: <Board /> },
      { path: 'd/:id', element: <DecisionDetail /> },
      { path: 'architecture', element: <Architecture /> },
      { path: 'search', element: <Search /> },
      { path: 'connect', element: <Connect /> },
      { path: 'settings', element: <Settings /> },
    ],
  },
  { path: '/p/:slug', element: <ProjectLink /> },
  { path: '/p/:slug/d/:id', element: <ProjectLink /> },
  { path: '*', element: <NotFound /> },
];
