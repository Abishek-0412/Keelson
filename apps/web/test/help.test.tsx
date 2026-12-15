import { screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { helpFor } from '../src/help/pages';
import { renderApp } from './render';

afterEach(() => localStorage.clear());

describe('page guides', () => {
  it('opens the page’s guide with every step and its screenshot from the info button', async () => {
    const { user } = renderApp('/app/board');
    await user.click(await screen.findByRole('button', { name: 'How to use Board' }));
    const dialog = await screen.findByRole('dialog', { name: 'How to use Board' });
    const steps = helpFor('/app/board')?.steps ?? [];
    for (const s of steps) expect(within(dialog).getByRole('heading', { name: new RegExp(s.title) })).toBeInTheDocument();
    expect(within(dialog).getByRole('img', { name: /Proposed column outlined/ })).toHaveAttribute('src', '/help/board-1.webp');
    await user.click(within(dialog).getByRole('button', { name: 'Close' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('shows the setup steps under the title until they are closed, and remembers that', async () => {
    const first = renderApp('/app/architecture');
    const steps = (await screen.findByText('How to set up Architecture')).closest('details') as HTMLDetailsElement;
    expect(steps.open).toBe(true);
    await first.user.click(screen.getByText('How to set up Architecture'));
    await waitFor(() => expect(steps.open).toBe(false));
    first.unmount();

    renderApp('/app/architecture');
    const again = (await screen.findByText('How to set up Architecture')).closest('details') as HTMLDetailsElement;
    expect(again.open).toBe(false);
  });

  it('opens the same guide from the steps’ screenshot link', async () => {
    const { user } = renderApp('/app/search');
    await user.click(await screen.findByRole('button', { name: 'Show the steps with screenshots' }));
    expect(await screen.findByRole('dialog', { name: 'How to use Search' })).toBeInTheDocument();
  });

  it('has a guide, with screenshots that exist, for every page in the navigation', async () => {
    const { readdir } = await import('node:fs/promises');
    const { join } = await import('node:path');
    const shipped = new Set(await readdir(join(import.meta.dirname, '../public/help')));
    for (const path of ['board', 'timeline', 'architecture', 'search', 'connect', 'servers', 'skills', 'rulewarden']) {
      const help = helpFor(`/app/${path}`);
      expect(help, path).toBeDefined();
      for (const s of help?.steps ?? []) if (s.shot) expect(shipped, s.shot.file).toContain(s.shot.file.replace('/help/', ''));
    }
  });
});
