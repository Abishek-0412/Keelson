import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { RouterProvider, createBrowserRouter } from 'react-router';
import './index.css';
import { inDesktopApp, localToken } from './lib/local';
import { StoreProvider } from './lib/store';
import { routes } from './routes';

const router = createBrowserRouter(routes);
const token = localToken();

createRoot(document.getElementById('root') as HTMLElement).render(
  <StrictMode>
    <StoreProvider {...(token ? { local: { token, desktop: inDesktopApp() } } : {})}>
      <RouterProvider router={router} />
    </StoreProvider>
  </StrictMode>,
);
