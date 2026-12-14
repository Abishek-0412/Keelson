import { useEffect, useState } from 'react';
import { Link, Navigate, type RouteObject, useParams } from 'react-router';
import { useStore } from './lib/store';
import { AppShell } from './screens/AppShell';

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
          There is no project “{slug}” here. <Link to="/app/board">Open the dashboard</Link>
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

// Screens load on demand: the landing page and the board do not pay for Markdown or settings code.
export const routes: RouteObject[] = [
  { path: '/', lazy: () => import('./screens/Landing').then((m) => ({ Component: m.Landing })) },
  {
    path: '/app',
    element: <AppShell />,
    children: [
      { index: true, element: <Navigate to="board" replace /> },
      { path: 'timeline', lazy: () => import('./screens/Timeline').then((m) => ({ Component: m.Timeline })) },
      { path: 'board', lazy: () => import('./screens/Board').then((m) => ({ Component: m.Board })) },
      { path: 'd/:id', lazy: () => import('./screens/DecisionDetail').then((m) => ({ Component: m.DecisionDetail })) },
      { path: 'architecture', lazy: () => import('./screens/Architecture').then((m) => ({ Component: m.Architecture })) },
      { path: 'search', lazy: () => import('./screens/Search').then((m) => ({ Component: m.Search })) },
      { path: 'connect', lazy: () => import('./screens/Connect').then((m) => ({ Component: m.Connect })) },
      { path: 'rulewarden', lazy: () => import('./screens/Rulewarden').then((m) => ({ Component: m.Rulewarden })) },
      { path: 'servers', lazy: () => import('./screens/Servers').then((m) => ({ Component: m.Servers })) },
      { path: 'skills', lazy: () => import('./screens/Skills').then((m) => ({ Component: m.Skills })) },
      { path: 'settings', lazy: () => import('./screens/Settings').then((m) => ({ Component: m.Settings })) },
    ],
  },
  { path: '/guide', lazy: () => import('./screens/Guide').then((m) => ({ Component: m.Guide })) },
  { path: '/p/:slug', element: <ProjectLink /> },
  { path: '/p/:slug/d/:id', element: <ProjectLink /> },
  { path: '*', element: <NotFound /> },
];
