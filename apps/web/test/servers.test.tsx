import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { RouterProvider, createMemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { openProject } from '../../../packages/mcp/src/project';
import { type UiServer, startUiServer } from '../../../packages/mcp/src/ui-server';
import { linesToList, linesToRecord, placeholders, recordToLines, signsInItself } from '../src/lib/servers';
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
  const d = await mkdtemp(join(tmpdir(), 'keelson-servers-'));
  dirs.push(d);
  return d;
}

/** A real `keelson ui` with the Servers API over a temp home where only Claude Code is installed. */
async function renderServers() {
  const user = await temp();
  const web = await temp();
  await writeFile(join(web, 'index.html'), '<!doctype html><html><head></head><body></body></html>');
  const claudeFile = join(user, '.claude.json');
  await writeFile(claudeFile, JSON.stringify({ theme: 'dark', mcpServers: {} }));
  const home = { dir: join(user, '.keelson'), userHome: user };
  ui = await startUiServer({
    adapter: openProject(await temp()).adapter,
    webDir: web,
    port: 0,
    token: 'tok',
    servers: { home, launcher: { command: 'node', args: ['cli.js'] }, env: {} },
  });
  const origin = new URL(ui.url).origin;
  const fetchLocal: typeof fetch = (input, init) => fetch(`${origin}${String(input)}`, init);
  const router = createMemoryRouter(routes, { initialEntries: ['/app/servers'] });
  const u = userEvent.setup();
  render(
    <StoreProvider local={{ token: 'tok', fetch: fetchLocal }}>
      <RouterProvider router={router} />
    </StoreProvider>,
  );
  await screen.findByRole('heading', { name: 'MCP servers' }, { timeout: 3000 });
  await screen.findByText('No servers yet', {}, { timeout: 3000 });
  return { user: u, claudeFile, home };
}

const claudeCard = () => screen.getByTestId('agent-claude');

describe('MCP servers page', () => {
  it('explains that it needs the local dashboard when opened in the browser demo', async () => {
    renderApp('/app/servers');
    expect(await screen.findByText(/only works in the local dashboard/)).toBeInTheDocument();
  });

  it('adds a preset, flags its missing secret, previews the sync and writes it to Claude Code only', async () => {
    const { user, claudeFile } = await renderServers();
    expect(within(screen.getByTestId('agent-cursor')).getByText('Not found on this computer')).toBeInTheDocument();
    expect(within(claudeCard()).getByText('In sync')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Add your first server' }));
    const dialog = await screen.findByRole('dialog', { name: 'Add a server' });
    await user.click(within(dialog).getByRole('button', { name: /PostgreSQL/ }));
    expect(within(dialog).getByLabelText('Name')).toHaveValue('postgres');
    expect(within(dialog).getByLabelText('Arguments')).toHaveValue('-y\n@modelcontextprotocol/server-postgres\n${POSTGRES_URL}');
    await user.click(within(dialog).getByRole('button', { name: 'Add server' }));

    const card = await screen.findByRole('listitem', { name: /postgres/ });
    expect(within(card).getByText(/is not in secrets\.env/)).toBeInTheDocument();
    await waitFor(() => expect(within(claudeCard()).getByText('1 change to write')).toBeInTheDocument());

    await user.click(screen.getByRole('button', { name: 'Review and sync (1)' }));
    const review = await screen.findByRole('dialog', { name: 'Review and sync' });
    const claude = within(review).getByRole('region', { name: 'Claude Code' });
    expect(within(claude).getByText('Add')).toBeInTheDocument();
    expect(within(review).getByRole('region', { name: 'Cursor' })).toHaveTextContent('Not found on this computer; skipped.');
    // Nothing is written until the person confirms.
    expect(JSON.parse(await readFile(claudeFile, 'utf8')).mcpServers).toEqual({});
    await user.click(within(review).getByRole('button', { name: 'Write 1 change' }));

    expect(await screen.findByText(/Synced Claude Code\. Restart it/)).toBeInTheDocument();
    const written = JSON.parse(await readFile(claudeFile, 'utf8'));
    expect(written.theme).toBe('dark');
    expect(written.mcpServers.postgres).toEqual({ type: 'stdio', command: 'node', args: ['cli.js', 'run', 'postgres'], env: {} });
    expect(JSON.stringify(written)).not.toContain('POSTGRES_URL');
    await waitFor(() => expect(within(claudeCard()).getByText('In sync')).toBeInTheDocument());
  });

  it('keeps the editor open with the reason when a literal secret is refused', async () => {
    const { user, home } = await renderServers();
    await user.click(screen.getByRole('button', { name: 'Add server' }));
    const dialog = await screen.findByRole('dialog', { name: 'Add a server' });
    await user.click(within(dialog).getByRole('button', { name: /Custom server/ }));
    await user.type(within(dialog).getByLabelText('Name'), 'metrics');
    await user.click(within(dialog).getByRole('radio', { name: /Remote URL/ }));
    await user.type(within(dialog).getByLabelText('URL'), 'https://metrics.test/mcp');
    await user.type(within(dialog).getByLabelText('Headers'), 'Api-Key: abc123');
    await user.click(within(dialog).getByRole('button', { name: 'Add server' }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent(/header Api-Key looks like a secret/);
    await expect(readFile(join(home.dir, 'servers.json'), 'utf8')).rejects.toThrow();

    await user.clear(within(dialog).getByLabelText('Headers'));
    // userEvent treats { as a key descriptor; {{ types a literal brace.
    await user.type(within(dialog).getByLabelText('Headers'), 'Api-Key: ${{METRICS_KEY}');
    await user.click(within(dialog).getByRole('button', { name: 'Add server' }));
    expect(await screen.findByRole('listitem', { name: /metrics/ })).toHaveTextContent('https://metrics.test/mcp');
  });

  it('checks names and line formats before saving', async () => {
    const { user } = await renderServers();
    await user.click(screen.getByRole('button', { name: 'Add server' }));
    const dialog = await screen.findByRole('dialog', { name: 'Add a server' });
    await user.click(within(dialog).getByRole('button', { name: /Custom server/ }));
    await user.type(within(dialog).getByLabelText('Name'), 'Bad Name');
    await user.click(within(dialog).getByRole('button', { name: 'Add server' }));
    expect(within(dialog).getByRole('alert')).toHaveTextContent(/lowercase letters/);
    await user.clear(within(dialog).getByLabelText('Name'));
    await user.type(within(dialog).getByLabelText('Name'), 'tool');
    await user.type(within(dialog).getByLabelText('Command'), 'tool-mcp');
    await user.type(within(dialog).getByLabelText('Environment'), 'NOEQUALS');
    await user.click(within(dialog).getByRole('button', { name: 'Add server' }));
    expect(within(dialog).getByRole('alert')).toHaveTextContent('Environment: Line 1: write NAME=value');
  });

  it('turns an agent off for one server and removes a server after confirming', async () => {
    const { user, home } = await renderServers();
    await user.click(screen.getByRole('button', { name: 'Add your first server' }));
    const dialog = await screen.findByRole('dialog', { name: 'Add a server' });
    await user.click(within(dialog).getByRole('button', { name: /Linear/ }));
    await user.click(within(dialog).getByRole('button', { name: 'Add server' }));
    const card = await screen.findByRole('listitem', { name: /linear/ });
    expect(card).toHaveTextContent('Each agent connects directly and signs in the first time.');

    await user.click(within(card).getByRole('checkbox', { name: 'Codex' }));
    await waitFor(async () =>
      expect(JSON.parse(await readFile(join(home.dir, 'servers.json'), 'utf8')).servers.linear.agents).toEqual(['claude', 'cursor']),
    );

    await user.click(within(card).getByRole('button', { name: 'Remove linear' }));
    const confirm = await screen.findByRole('dialog', { name: 'Remove linear?' });
    await user.click(within(confirm).getByRole('button', { name: 'Remove' }));
    expect(await screen.findByText('No servers yet')).toBeInTheDocument();
  });
});

describe('servers helpers', () => {
  it('imports a pasted .mcp.json: secrets go to secrets.env, the list keeps placeholders, export gives them back', async () => {
    const { user, home } = await renderServers();
    await user.click(screen.getByRole('button', { name: 'Import .mcp.json' }));
    const dialog = screen.getByRole('dialog', { name: 'Import MCP servers' });
    const file = {
      mcpServers: {
        db: { command: 'npx', args: ['-y', 'pg-mcp', 'postgresql://app:s3cret@db/app'] },
        docs: { url: 'https://docs.example.com/mcp' },
      },
    };
    await user.click(within(dialog).getByLabelText('Or paste JSON'));
    await user.paste(JSON.stringify(file));
    await user.click(within(dialog).getByRole('button', { name: 'Preview' }));
    expect(within(dialog).getByText('Secrets moved to secrets.env: DB_URL')).toBeInTheDocument();
    await user.click(within(dialog).getByRole('checkbox', { name: /docs/ }));
    await user.click(within(dialog).getByRole('button', { name: 'Import 1 server' }));

    await screen.findByText(/Imported 1 server/);
    const saved = await readFile(join(home.dir, 'servers.json'), 'utf8');
    expect(JSON.parse(saved).servers.db.args).toEqual(['-y', 'pg-mcp', '${DB_URL}']);
    expect(saved).not.toContain('s3cret');
    expect(await readFile(join(home.dir, 'secrets.env'), 'utf8')).toBe('DB_URL="postgresql://app:s3cret@db/app"\n');
    expect(JSON.parse(saved).servers.docs).toBeUndefined();

    let exported: Blob | undefined;
    const spy = vi.spyOn(URL, 'createObjectURL').mockImplementation((b) => {
      exported = b as Blob;
      return 'blob:x';
    });
    await user.click(screen.getByRole('button', { name: 'Export' }));
    spy.mockRestore();
    expect(JSON.parse(await (exported as Blob).text())).toEqual({
      mcpServers: { db: { command: 'npx', args: ['-y', 'pg-mcp', '${DB_URL}'] } },
    });
  });

  it('converts line lists both ways and names the bad line', () => {
    expect(linesToRecord('A=1\n\n B = two \n', '=')).toEqual({ record: { A: '1', B: 'two' } });
    expect(linesToRecord('Api-Key: ${K}', ':')).toEqual({ record: { 'Api-Key': '${K}' } });
    expect(linesToRecord('ok: 1\nbroken', ':').error).toBe('Line 2: write Header-Name: value');
    expect(recordToLines({ 'Api-Key': '${K}' }, ': ')).toBe('Api-Key: ${K}');
    expect(linesToList(' -y \n\npkg\n')).toEqual(['-y', 'pkg']);
  });

  it('finds placeholders and which remote servers sign in by themselves', () => {
    const base = { enabled: true, agents: [] };
    expect(placeholders({ transport: 'stdio', command: 'x', args: ['${A}', '${B}${A}'], env: { C: '${C}' }, ...base })).toEqual([
      'A',
      'B',
      'C',
    ]);
    expect(signsInItself({ transport: 'http', url: 'https://x.test', headers: {}, ...base })).toBe(true);
    expect(signsInItself({ transport: 'http', url: 'https://x.test', headers: { K: '${K}' }, ...base })).toBe(false);
  });
});
