import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { RouterProvider, createMemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { openProject } from '../../../packages/mcp/src/project';
import { type UiServer, startUiServer } from '../../../packages/mcp/src/ui-server';
import { HttpAdapter, localToken } from '../src/lib/local';
import { LOCAL_POLL_MS, StoreProvider } from '../src/lib/store';
import { routes } from '../src/routes';

let ui: UiServer | null = null;
const dirs: string[] = [];
afterEach(async () => {
  vi.useRealTimers();
  await ui?.close();
  ui = null;
  while (dirs.length) await rm(dirs.pop() as string, { recursive: true, force: true });
});

async function temp() {
  const d = await mkdtemp(join(tmpdir(), 'keelson-web-'));
  dirs.push(d);
  return d;
}

/** A real `keelson ui` over a temp repo with one proposed card from an agent. */
async function startLocal() {
  const repo = await temp();
  const web = await temp();
  await writeFile(join(web, 'index.html'), '<!doctype html><html><head></head><body></body></html>');
  const project = openProject(repo);
  const proposal = await project.memory.remember('agent', { title: 'Use Fastify for HTTP', body: 'Lower overhead.', tags: ['http'] });
  ui = await startUiServer({ adapter: project.adapter, webDir: web, port: 0, token: 'tok' });
  const origin = new URL(ui.url).origin;
  const fetchLocal: typeof fetch = (input, init) => fetch(`${origin}${String(input)}`, init);
  return { project, proposal, fetchLocal, repo };
}

function renderLocal(fetchLocal: typeof fetch, path = '/') {
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  const user = userEvent.setup();
  render(
    <StoreProvider local={{ token: 'tok', fetch: fetchLocal }}>
      <RouterProvider router={router} />
    </StoreProvider>,
  );
  return { user, router };
}

describe('localToken', () => {
  it('reads the token the ui server injects, and is null on the hosted site', () => {
    expect(localToken()).toBeNull();
    const meta = document.createElement('meta');
    meta.name = 'keelson-local';
    meta.content = 'abc';
    document.head.append(meta);
    expect(localToken()).toBe('abc');
    meta.remove();
  });
});

describe('HttpAdapter', () => {
  it('on a 409 re-reads and re-applies the change, keeping the agent write that raced in', async () => {
    const { fetchLocal, project } = await startLocal();
    let raced = false;
    const racing: typeof fetch = async (input, init) => {
      if (init?.method === 'PUT' && !raced) {
        raced = true; // an agent writes between our read and our write
        await project.memory.remember('agent', { title: 'Raced in', body: 'b' });
      }
      return fetchLocal(input, init);
    };
    let attempts = 0;
    await new HttpAdapter('tok', racing).transact((d) => {
      attempts += 1;
      d.project.description = 'edited in the dashboard';
    });
    expect(attempts).toBe(2);
    const saved = await project.adapter.read();
    expect(saved.project.description).toBe('edited in the dashboard');
    expect(saved.decisions.map((d) => d.title)).toContain('Raced in');
  });

  it('gives up after repeated conflicts instead of looping', async () => {
    const { fetchLocal, project } = await startLocal();
    const alwaysRacing: typeof fetch = async (input, init) => {
      if (init?.method === 'PUT') await project.memory.remember('agent', { title: `r${Math.random()}`, body: 'b' });
      return fetchLocal(input, init);
    };
    await expect(
      new HttpAdapter('tok', alwaysRacing).transact((d) => {
        d.project.description = 'x';
      }),
    ).rejects.toThrow(/kept changing/);
  });

  it('maps server errors to Keelson codes and explains a stopped server', async () => {
    const { fetchLocal } = await startLocal();
    await expect(new HttpAdapter('wrong', fetchLocal).read()).rejects.toMatchObject({ code: 'STORAGE' });
    const down: typeof fetch = () => Promise.reject(new TypeError('fetch failed'));
    await expect(new HttpAdapter('tok', down).read()).rejects.toThrow(/Is it still running/);
  });
});

describe('dashboard in local mode', () => {
  it('skips the landing page, shows the file project, and hides browser-only actions', async () => {
    const { fetchLocal, repo } = await startLocal();
    const { router } = renderLocal(fetchLocal, '/');
    expect(await screen.findByText('Use Fastify for HTTP')).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/app/board');
    expect(screen.queryByText('Local file')).toBeNull();
    expect(screen.queryByLabelText('Active project')).toBeNull();

    await act(() => router.navigate('/app/settings'));
    expect(await screen.findByText(/Local file/, { selector: 'strong' })).toBeInTheDocument();
    expect(screen.getByText(`${repo}/.keelson/memory.json`)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Reload demo data' })).toBeNull();
  });

  it('in the desktop app, leaves out the Settings page', async () => {
    const { fetchLocal } = await startLocal();
    const router = createMemoryRouter(routes, { initialEntries: ['/'] });
    render(
      <StoreProvider local={{ token: 'tok', fetch: fetchLocal, desktop: true }}>
        <RouterProvider router={router} />
      </StoreProvider>,
    );
    expect(await screen.findByText('Use Fastify for HTTP')).toBeInTheDocument();
    const nav = screen.getByRole('navigation', { name: 'App' });
    expect(
      within(nav)
        .getAllByRole('link')
        .map((l) => l.textContent),
    ).toEqual(['Timeline', 'Board', 'Architecture', 'Search', 'Connect', 'MCP servers', 'Skills', 'Rulewarden', 'Guide']);
  });

  it('accepting a card on the board writes it to the memory file the agents read', async () => {
    const { fetchLocal, project, proposal } = await startLocal();
    const { user } = renderLocal(fetchLocal, '/app/board');
    await user.click(await screen.findByRole('button', { name: 'Accept Use Fastify for HTTP' }));
    await waitFor(async () => expect((await project.memory.get(proposal.id)).status).toBe('accepted'));
    const recalled = await project.memory.recall({ query: 'fastify' });
    expect(recalled[0]).toMatchObject({ id: proposal.id, status: 'accepted' });
    expect((await project.memory.history(proposal.id)).events.at(-1)).toMatchObject({ type: 'accepted', actor: 'human' });
  });

  it('shows a card an agent proposes while the page is open', async () => {
    const { fetchLocal, project } = await startLocal();
    renderLocal(fetchLocal, '/app/board');
    await screen.findByText('Use Fastify for HTTP');
    await project.memory.remember('agent', { title: 'Use Zod for config', body: 'Typed env.' });
    const proposed = await screen.findByRole('region', { name: /Proposed/ });
    await waitFor(() => expect(within(proposed).getByText('Use Zod for config')).toBeInTheDocument(), { timeout: LOCAL_POLL_MS + 2000 });
  });

  it('refuses to import another project into this file', async () => {
    const { fetchLocal } = await startLocal();
    renderLocal(fetchLocal, '/app/settings');
    await screen.findByRole('heading', { name: 'Settings' });
    const other = await temp();
    const foreign = await openProject(other).adapter.read();
    const input = await screen.findByTestId('import-input');
    const user = userEvent.setup();
    await user.upload(input, new File([JSON.stringify(foreign)], 'other.json', { type: 'application/json' }));
    await user.click(await within(await screen.findByRole('dialog')).findByRole('button', { name: 'Import' }));
    expect(await screen.findByText(/belongs to a different project/)).toBeInTheDocument();
  });

  it('connect page shows ready-to-copy settings for this project and copies them', async () => {
    const repo = await temp();
    const web = await temp();
    await writeFile(join(web, 'index.html'), '<!doctype html><html><head></head><body></body></html>');
    const project = openProject(repo);
    await project.adapter.read();
    ui = await startUiServer({
      adapter: project.adapter,
      webDir: web,
      port: 0,
      token: 'tok',
      servers: {
        home: { dir: join(repo, 'home'), userHome: repo },
        launcher: { command: '/opt/Keelson/keelson', args: ['/opt/k/cli.mjs'], env: { ELECTRON_RUN_AS_NODE: '1' } },
      },
      projectDir: project.dir,
    });
    const origin = new URL(ui.url).origin;
    const { user } = renderLocal((input, init) => fetch(`${origin}${String(input)}`, init), '/app/connect');
    const claude = `claude mcp add keelson --env ELECTRON_RUN_AS_NODE=1 -- "/opt/Keelson/keelson" "/opt/k/cli.mjs" "--project-dir" "${project.dir}"`;
    expect(await screen.findByText(claude)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Claude Code' })).toHaveAttribute('aria-pressed', 'true');

    await user.click(screen.getByRole('button', { name: 'Cursor' }));
    expect(screen.getByText('Save this as .cursor/mcp.json in your project folder.')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Copy' }));
    await waitFor(async () =>
      expect(JSON.parse(await navigator.clipboard.readText()).mcpServers.keelson.command).toBe('/opt/Keelson/keelson'),
    );
  });
});
