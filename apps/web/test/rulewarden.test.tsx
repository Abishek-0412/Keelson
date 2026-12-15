import { execFile } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { RouterProvider, createMemoryRouter } from 'react-router';
import { afterEach, describe, expect, it } from 'vitest';
import { openProject } from '../../../packages/mcp/src/project';
import { loadConfig } from '../../../packages/mcp/src/servers/config';
import { type UiServer, startUiServer } from '../../../packages/mcp/src/ui-server';
import { StoreProvider } from '../src/lib/store';
import { routes } from '../src/routes';
import { renderApp } from './render';

const exec = promisify(execFile);
let ui: UiServer | null = null;
const dirs: string[] = [];
afterEach(async () => {
  await ui?.close();
  ui = null;
  while (dirs.length) await rm(dirs.pop() as string, { recursive: true, force: true });
});

async function temp() {
  const d = await mkdtemp(join(tmpdir(), 'keelson-rulewarden-'));
  dirs.push(d);
  return d;
}

/** A real `keelson ui` over a workspace holding one git repo, `api`. */
async function renderRulewarden({ withRepo = true } = {}) {
  const workspace = await temp();
  const web = await temp();
  await writeFile(join(web, 'index.html'), '<!doctype html><html><head></head><body></body></html>');
  await mkdir(join(workspace, 'api'));
  if (withRepo) await exec('git', ['init', '-q'], { cwd: join(workspace, 'api') });
  const home = { dir: join(await temp(), '.keelson'), userHome: await temp() };
  ui = await startUiServer({
    adapter: openProject(workspace).adapter,
    webDir: web,
    port: 0,
    token: 'tok',
    projectDir: workspace,
    servers: { home, launcher: { command: 'node', args: ['cli.js'] }, env: {} },
  });
  const origin = new URL(ui.url).origin;
  const fetchLocal: typeof fetch = (input, init) => fetch(`${origin}${String(input)}`, init);
  const router = createMemoryRouter(routes, { initialEntries: ['/app/rulewarden'] });
  const user = userEvent.setup();
  render(
    <StoreProvider local={{ token: 'tok', fetch: fetchLocal }}>
      <RouterProvider router={router} />
    </StoreProvider>,
  );
  await screen.findByRole('heading', { name: 'Rulewarden' }, { timeout: 3000 });
  return { user, home, file: join(workspace, 'api', 'rulewarden.yaml') };
}

describe('Rulewarden page', () => {
  it('explains that it needs the desktop app when opened in the browser demo', async () => {
    renderApp('/app/rulewarden');
    expect(await screen.findByRole('heading', { name: 'Rulewarden needs Keelson on your computer' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Download the desktop app' })).toHaveAttribute(
      'href',
      expect.stringContaining('/releases/latest'),
    );
  });

  it('says what folder to open when the project folder has no git repos', async () => {
    await renderRulewarden({ withRepo: false });
    expect(await screen.findByRole('heading', { name: 'Open a folder that has git repos' }, { timeout: 3000 })).toBeInTheDocument();
    expect(screen.getByText(/keelson-mcp ui --project-dir/)).toBeInTheDocument();
    expect(screen.getByText('How to set up Rulewarden')).toBeInTheDocument();
  });

  it('sets up a repo, switches a built-in rule off, and adds, edits and removes an own rule', async () => {
    const { user, file } = await renderRulewarden();
    await user.click(await screen.findByRole('button', { name: 'Set up Rulewarden' }, { timeout: 3000 }));
    const debuggerSwitch = await screen.findByRole('switch', { name: /no-debugger/ }, { timeout: 3000 });
    expect(debuggerSwitch).toHaveAttribute('aria-checked', 'true');
    expect(screen.queryByRole('button', { name: 'Remove no-secrets' })).toBeNull();

    await user.click(debuggerSwitch);
    await waitFor(() => expect(screen.getByRole('switch', { name: /no-debugger/ })).toHaveAttribute('aria-checked', 'false'));
    expect(await readFile(file, 'utf8')).toMatch(/disabled: \[ ?no-debugger ?\]/);

    await user.click(screen.getByRole('button', { name: 'Add a rule' }));
    const dialog = await screen.findByRole('dialog');
    await user.type(within(dialog).getByLabelText('Name'), 'no-axios');
    await user.selectOptions(within(dialog).getByLabelText('Kind of rule'), 'import');
    await user.type(within(dialog).getByLabelText('Packages that must not be imported'), 'axios');
    await user.click(within(dialog).getByRole('button', { name: 'Add rule' }));
    await screen.findByRole('switch', { name: /no-axios/ });
    expect(await readFile(file, 'utf8')).toMatch(/^ {2}- id: no-axios/m);

    await user.click(screen.getByRole('button', { name: 'Edit no-axios' }));
    const edit = await screen.findByRole('dialog');
    await user.type(within(edit).getByLabelText('Packages that must not be imported'), '{Enter}got');
    await user.click(within(edit).getByRole('button', { name: 'Save rule' }));
    await waitFor(async () => expect(await readFile(file, 'utf8')).toMatch(/- axios\s*\n\s*- got/));

    await user.click(screen.getByRole('button', { name: 'Remove no-axios' }));
    await user.click(await screen.findByRole('button', { name: 'Remove rule' }));
    await waitFor(() => expect(screen.queryByRole('switch', { name: /no-axios/ })).toBeNull());
    expect(await readFile(file, 'utf8')).not.toMatch(/^ {2}- id: no-axios/m);
  });

  it('groups built-in rules by category and switches every rule on in one click', async () => {
    const { user, file } = await renderRulewarden();
    await user.click(await screen.findByRole('button', { name: 'Set up Rulewarden' }, { timeout: 3000 }));
    const size = await screen.findByRole('region', { name: 'Size limits' }, { timeout: 3000 });
    expect(within(size).getByRole('heading', { name: /Size limits \(0 of 3 on\)/ })).toBeInTheDocument();
    expect(within(size).getByRole('switch', { name: /max-file-lines/ })).toHaveAttribute('aria-checked', 'false');
    expect(within(screen.getByRole('region', { name: 'Security' })).getByRole('switch', { name: /no-secrets/ })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Turn all rules on' }));
    expect(await screen.findByRole('button', { name: 'All rules are on' }, { timeout: 3000 })).toBeDisabled();
    expect(screen.getAllByRole('switch').every((s) => s.getAttribute('aria-checked') === 'true')).toBe(true);
    expect(await readFile(file, 'utf8')).toMatch(/enabled: \[ ?tests-beside-source,/);
  });

  it('asks to update an old rulewarden before switching on rules it cannot read', async () => {
    const { user, file } = await renderRulewarden();
    const pkg = join(file, '..', 'node_modules', 'rulewarden');
    await mkdir(pkg, { recursive: true });
    await writeFile(join(pkg, 'package.json'), '{"name":"rulewarden","version":"0.1.0"}');
    await user.click(await screen.findByRole('button', { name: 'Set up Rulewarden' }, { timeout: 3000 }));
    expect(await screen.findByText('Update rulewarden: this repo has 0.1.0', {}, { timeout: 3000 })).toBeInTheDocument();
    expect(screen.getByText('npm install --save-dev rulewarden@latest')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Turn all rules on' }));
    expect(await screen.findByText(/This repo uses rulewarden 0\.1\.0/, {}, { timeout: 3000 })).toBeInTheDocument();
    expect(await readFile(file, 'utf8')).not.toMatch(/^enabled:/m);
  });

  it('adds the Rulewarden MCP server to the shared list once, for every agent', async () => {
    const { user, home } = await renderRulewarden();
    await user.click(await screen.findByRole('button', { name: 'Set up Rulewarden' }, { timeout: 3000 }));
    await user.click(await screen.findByRole('button', { name: 'Add to my agents' }, { timeout: 3000 }));
    expect(await screen.findByRole('link', { name: /Review and sync on MCP servers/ }, { timeout: 3000 })).toBeInTheDocument();
    const { servers } = (await loadConfig(home)).config;
    expect(screen.getByText(/codex mcp add rulewarden-api -- npx -y @abishek-0412\/rulewarden-mcp --repo "\$\(pwd\)"/)).toBeInTheDocument();
    expect(servers.rulewarden).toMatchObject({
      command: 'npx',
      args: ['-y', '@abishek-0412/rulewarden-mcp'],
      agents: ['claude', 'codex', 'cursor'],
    });
  });

  it('shows the server’s reason when a rule is not valid', async () => {
    const { user } = await renderRulewarden();
    await user.click(await screen.findByRole('button', { name: 'Set up Rulewarden' }, { timeout: 3000 }));
    await user.click(await screen.findByRole('button', { name: 'Add a rule' }, { timeout: 3000 }));
    const dialog = await screen.findByRole('dialog');
    await user.type(within(dialog).getByLabelText('Name'), 'Bad Name');
    await user.click(within(dialog).getByRole('button', { name: 'Add rule' }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent(/lowercase letters/);
  });
});
