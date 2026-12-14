import { mkdir, mkdtemp, readlink, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { RouterProvider, createMemoryRouter } from 'react-router';
import { afterEach, describe, expect, it } from 'vitest';
import { openProject } from '../../../packages/mcp/src/project';
import { type UiServer, startUiServer } from '../../../packages/mcp/src/ui-server';
import { StoreProvider } from '../src/lib/store';
import { routes } from '../src/routes';
import { renderApp } from './render';

let ui: UiServer | null = null;
const dirs: string[] = [];
afterEach(async () => {
  await ui?.close();
  ui = null;
  while (dirs.length) await rm(dirs.pop() as string, { recursive: true, force: true });
});

async function temp() {
  const d = await mkdtemp(join(tmpdir(), 'throughline-skills-'));
  dirs.push(d);
  return d;
}

/** A real `throughline ui` over a temp home where only Claude Code is installed, and one folder with a skill and a broken entry. */
async function renderSkills() {
  const user = await temp();
  const web = await temp();
  await writeFile(join(web, 'index.html'), '<!doctype html><html><head></head><body></body></html>');
  await mkdir(join(user, '.claude'));
  const source = join(user, 'team-skills');
  await mkdir(join(source, 'commit'), { recursive: true });
  await writeFile(join(source, 'commit', 'SKILL.md'), '---\nname: commit\ndescription: Write a good commit\n---\n');
  await mkdir(join(source, 'coder'));
  await writeFile(join(source, 'coder', 'notes.md'), 'no SKILL.md here');
  const home = { dir: join(user, '.throughline'), userHome: user };
  ui = await startUiServer({
    adapter: openProject(await temp()).adapter,
    webDir: web,
    port: 0,
    token: 'tok',
    servers: { home, launcher: { command: 'node', args: ['cli.js'] }, env: {} },
  });
  const origin = new URL(ui.url).origin;
  const fetchLocal: typeof fetch = (input, init) => fetch(`${origin}${String(input)}`, init);
  const router = createMemoryRouter(routes, { initialEntries: ['/app/skills'] });
  const u = userEvent.setup();
  render(
    <StoreProvider local={{ token: 'tok', fetch: fetchLocal }}>
      <RouterProvider router={router} />
    </StoreProvider>,
  );
  await screen.findByRole('heading', { name: 'Skills' }, { timeout: 3000 });
  await screen.findByText(/No folders yet/, {}, { timeout: 3000 });
  return { user: u, home, source, userHome: user };
}

describe('Skills page', () => {
  it('explains that it needs the local dashboard when opened in the browser demo', async () => {
    renderApp('/app/skills');
    expect(await screen.findByText(/only works in the local dashboard/)).toBeInTheDocument();
  });

  it('adds a folder, shows what it found, and links the skill into Claude Code after review', async () => {
    const { user, source, userHome } = await renderSkills();
    await user.type(screen.getByLabelText('Add a skill folder'), source);
    await user.click(screen.getByRole('button', { name: 'Add folder' }));

    expect(await screen.findByText('Write a good commit')).toBeInTheDocument();
    expect(within(screen.getByRole('region', { name: 'Not shared' })).getByText(/No SKILL\.md/)).toBeInTheDocument();
    await waitFor(() => expect(within(screen.getByTestId('agent-claude')).getByText('1 change to write')).toBeInTheDocument());

    await user.click(screen.getByRole('button', { name: 'Review and sync (1)' }));
    const review = await screen.findByRole('dialog', { name: 'Review and sync' });
    expect(within(review).getByRole('region', { name: 'Cursor' })).toHaveTextContent('Not found on this computer; skipped.');
    await user.click(within(review).getByRole('button', { name: 'Write 1 change' }));

    expect(await screen.findByText(/Synced skills to Claude Code/)).toBeInTheDocument();
    expect(await readlink(join(userHome, '.claude', 'skills', 'commit'))).toBe(join(source, 'commit'));
    await waitFor(() => expect(within(screen.getByTestId('agent-claude')).getByText('In sync')).toBeInTheDocument());
  });

  it('shows the reason when a folder path is refused', async () => {
    const { user } = await renderSkills();
    await user.type(screen.getByLabelText('Add a skill folder'), 'relative/path');
    await user.click(screen.getByRole('button', { name: 'Add folder' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/absolute folder path/);
  });
});
