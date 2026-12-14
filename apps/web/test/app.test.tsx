import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { harborSeed } from '../src/lib/db';
import { renderApp } from './render';

const column = async (name: RegExp) => screen.findByRole('region', { name });
const openDialog = () => screen.getByRole('dialog');

describe('visitor demo path (no install)', () => {
  it('landing offers the desktop installers from the latest GitHub release', async () => {
    renderApp('/');
    const section = await screen.findByRole('region', { name: 'Download the desktop app' });
    const links = within(section)
      .getAllByRole('link', { name: /^Download for/ })
      .map((a) => a.getAttribute('href'));
    expect(links).toEqual([
      'https://github.com/Abishek-0412/Keelson/releases/latest/download/Keelson-Setup-x64.exe',
      'https://github.com/Abishek-0412/Keelson/releases/latest/download/Keelson-linux-amd64.deb',
      'https://github.com/Abishek-0412/Keelson/releases/latest/download/Keelson-linux-x86_64.AppImage',
    ]);
  });

  it('landing → Try the demo opens the Harbor board with proposals waiting', async () => {
    const { user } = renderApp('/');
    await user.click(await screen.findByRole('link', { name: 'Try the demo' }));
    const proposed = await column(/Proposed/);
    expect(within(proposed).getByText('Use Redis for rate-limit counters')).toBeInTheDocument();
    expect(screen.getByLabelText('Active project')).toHaveDisplayValue('Harbor API');
  });

  it('shows all four columns, keeping empty ones visible', async () => {
    renderApp();
    for (const name of [/Proposed/, /Accepted/, /Superseded/, /Rejected/]) expect(await column(name)).toBeInTheDocument();
  });

  it('accepting the Redis proposal moves the card and logs a timeline event', async () => {
    const { user, router } = renderApp();
    await user.click(await screen.findByRole('button', { name: 'Accept Use Redis for rate-limit counters' }));
    const accepted = await column(/Accepted/);
    await waitFor(() => expect(within(accepted).getByText('Use Redis for rate-limit counters')).toBeInTheDocument());
    expect(within(await column(/Proposed/)).queryByText('Use Redis for rate-limit counters')).toBeNull();

    await router.navigate('/app/timeline');
    const events = await screen.findByRole('list', { name: 'Events' });
    const first = within(events).getAllByRole('listitem')[0];
    expect(first?.textContent).toMatch(/^.*Accepted.*Use Redis for rate-limit counters/);
  });

  it('search "auth" puts the pinned JWT card first and its detail shows the rejected option', async () => {
    const { user } = renderApp('/app/search?q=auth');
    const results = await screen.findByRole('list', { name: 'Results' });
    await waitFor(() =>
      expect(within(results).getAllByRole('listitem')[0]).toHaveTextContent('Use JWT access tokens, not server sessions'),
    );
    await user.click(within(results).getByRole('link', { name: /JWT access tokens/ }));
    expect(await screen.findByRole('heading', { level: 1, name: 'Use JWT access tokens, not server sessions' })).toBeInTheDocument();
    expect(screen.getByText(/Rejected option:/)).toBeInTheDocument();
  });

  it('deep link /p/harbor-api/d/dec_auth opens the card; an unknown slug explains itself', async () => {
    renderApp('/p/harbor-api/d/dec_auth');
    expect(await screen.findByRole('heading', { level: 1, name: /JWT access tokens/ })).toBeInTheDocument();
  });

  it('unknown project slug shows a not-found message', async () => {
    renderApp('/p/nope');
    expect(await screen.findByRole('heading', { name: 'Project not found' })).toBeInTheDocument();
  });
});

describe('decision lifecycle', () => {
  it('reject needs a reason, then the card moves and shows it', async () => {
    const { user } = renderApp();
    await user.click(await screen.findByRole('button', { name: 'Reject Store click analytics in ClickHouse' }));
    await user.click(within(openDialog()).getByRole('button', { name: 'Reject' }));
    expect(within(openDialog()).getByRole('alert')).toHaveTextContent('A reason is required.');
    await user.type(within(openDialog()).getByLabelText('Reason'), 'Postgres is enough for now');
    await user.click(within(openDialog()).getByRole('button', { name: 'Reject' }));
    const rejected = await column(/Rejected/);
    await waitFor(() => expect(within(rejected).getByText('Store click analytics in ClickHouse')).toBeInTheDocument());
  });

  it('supersede from the board retires the old card', async () => {
    const { user } = renderApp();
    await user.click(await screen.findByRole('button', { name: 'Supersede Short codes are 7-character base62' }));
    const dlg = openDialog();
    await user.type(within(dlg).getByLabelText('Title'), 'Short codes are 8-character base62');
    await user.type(within(dlg).getByLabelText('Body (Markdown)'), 'More headroom.');
    await user.click(within(dlg).getByRole('button', { name: 'Supersede' }));
    const superseded = await column(/Superseded/);
    await waitFor(() => expect(within(superseded).getByText('Short codes are 7-character base62')).toBeInTheDocument());
    expect(within(await column(/Accepted/)).getByText('Short codes are 8-character base62')).toBeInTheDocument();
  });

  it('forget hides a card from the board; restore brings it back', async () => {
    const { user, router } = renderApp('/app/d/dec_db');
    await user.click(await screen.findByRole('button', { name: 'Forget' }));
    await user.type(within(openDialog()).getByLabelText('Reason'), 'Testing forget');
    await user.click(within(openDialog()).getByRole('button', { name: 'Forget' }));
    expect(await screen.findByText(/Forgotten because: Testing forget/)).toBeInTheDocument();
    await router.navigate('/app/board');
    await column(/Accepted/);
    expect(screen.queryByText('Use PostgreSQL; do not introduce MongoDB')).toBeNull();
    await router.navigate('/app/d/dec_db');
    await user.click(await screen.findByRole('button', { name: 'Restore' }));
    expect(await screen.findByRole('button', { name: 'Forget' })).toBeInTheDocument();
  });

  it('pin toggles and copy-as-markdown writes to the clipboard', async () => {
    const { user } = renderApp('/app/d/dec_db');
    await user.click(await screen.findByRole('button', { name: 'Pin' }));
    expect(await screen.findByRole('button', { name: 'Unpin' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Copy as Markdown' }));
    await waitFor(async () => expect(await navigator.clipboard.readText()).toContain('## Use PostgreSQL; do not introduce MongoDB'));
  });

  it('shows predecessor and successor links on a supersede chain', async () => {
    renderApp('/app/d/dec_orm_drizzle');
    expect(await screen.findByRole('link', { name: 'Use Prisma as the ORM' })).toHaveAttribute('href', '/app/d/dec_orm_prisma');
  });
});

describe('editor safety', () => {
  const AWS = ['AKIA', 'IOSFODNN7', 'EXAMPLE'].join('');

  it('blocks a secret until a human overrides with a reason, then flags the card', async () => {
    const { user } = renderApp();
    await user.click(await screen.findByRole('button', { name: 'Remember' }));
    const dlg = openDialog();
    await user.type(within(dlg).getByLabelText('Title'), 'Deploy notes');
    await user.type(within(dlg).getByLabelText('Body (Markdown)'), `key ${AWS}`);
    expect(within(dlg).getByText(/Saving is blocked/)).toBeInTheDocument();
    await user.click(within(dlg).getByRole('button', { name: 'Save' }));
    expect(within(dlg).getByRole('alert')).toHaveTextContent(/looks like a secret/i);

    await user.click(within(dlg).getByLabelText(/false positive/));
    await user.type(within(dlg).getByLabelText('Reason for the override'), 'AWS docs example key');
    await user.click(within(dlg).getByRole('button', { name: 'Save' }));
    const card = await screen.findByText('Deploy notes');
    expect(card.closest('li')?.textContent).toContain('May contain a secret');
  });

  it('stores HTML in a title as text, never as markup', async () => {
    const { user } = renderApp();
    await user.click(await screen.findByRole('button', { name: 'Remember' }));
    const dlg = openDialog();
    await user.type(within(dlg).getByLabelText('Title'), '<img src=x onerror=alert(1)>');
    await user.click(within(dlg).getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('<img src=x onerror=alert(1)>')).toBeInTheDocument();
    expect(document.querySelector('img')).toBeNull();
  });

  it('shows a validation error for bad tags', async () => {
    const { user } = renderApp();
    await user.click(await screen.findByRole('button', { name: 'Remember' }));
    const dlg = openDialog();
    await user.type(within(dlg).getByLabelText('Title'), 'x');
    await user.type(within(dlg).getByLabelText('Tags'), 'bad_tag!');
    await user.click(within(dlg).getByRole('button', { name: 'Save' }));
    expect(await within(dlg).findByRole('alert')).toHaveTextContent(/Check the fields/);
  });
});

describe('projects, import and export', () => {
  it('creates a project from the switcher and starts it empty', async () => {
    const { user } = renderApp();
    await user.selectOptions(await screen.findByLabelText('Active project'), '__new__');
    await user.type(within(openDialog()).getByLabelText('Name'), 'My Repo');
    await user.click(within(openDialog()).getByRole('button', { name: 'Create' }));
    await waitFor(() => expect(screen.getByLabelText('Active project')).toHaveDisplayValue('My Repo'));
    expect(await screen.findByText('Nothing waiting for review.')).toBeInTheDocument();
  });

  it('export asks first, then downloads the project JSON', async () => {
    const { user } = renderApp();
    await user.click(await screen.findByRole('button', { name: 'Export' }));
    expect(URL.createObjectURL).not.toHaveBeenCalled();
    await user.click(within(openDialog()).getByRole('button', { name: 'Download JSON' }));
    expect(URL.createObjectURL).toHaveBeenCalledOnce();
  });

  it('import rejects an oversized file before reading it', async () => {
    renderApp('/app/settings');
    const input = await screen.findByTestId('import-input');
    const big = new File(['x'], 'big.json', { type: 'application/json' });
    Object.defineProperty(big, 'size', { value: 3 * 1024 * 1024 });
    fireEvent.change(input, { target: { files: [big] } });
    expect(await screen.findByText(/over the 2 MB import limit/)).toBeInTheDocument();
  });

  it('import of a crafted file is refused and leaves no stray project', async () => {
    const { user } = renderApp('/app/settings');
    const bad = harborSeed();
    bad.project.id = 'prj_crafted';
    bad.decisions[0]!.projectId = 'prj_elsewhere';
    const input = await screen.findByTestId('import-input');
    fireEvent.change(input, { target: { files: [new File([JSON.stringify(bad)], 'bad.json', { type: 'application/json' })] } });
    await user.click(await within(await screen.findByRole('dialog')).findByRole('button', { name: 'Import' }));
    expect(await screen.findByText(/mixes records from another project/)).toBeInTheDocument();
    const options = within(screen.getByLabelText('Active project'))
      .getAllByRole('option')
      .map((o) => o.textContent);
    expect(options).toEqual(['Harbor API', '+ New project…']);
  });

  it('import of a valid new project adds it and switches to it', async () => {
    const { user } = renderApp('/app/settings');
    const other = harborSeed();
    other.project = { ...other.project, id: 'prj_copy', name: 'Harbor Copy', slug: 'harbor-copy' };
    for (const d of other.decisions) d.projectId = 'prj_copy';
    for (const n of other.architecture_notes) n.projectId = 'prj_copy';
    for (const e of other.events) e.projectId = 'prj_copy';
    const input = await screen.findByTestId('import-input');
    fireEvent.change(input, { target: { files: [new File([JSON.stringify(other)], 'copy.json', { type: 'application/json' })] } });
    await user.click(await within(await screen.findByRole('dialog')).findByRole('button', { name: 'Import' }));
    await waitFor(() => expect(screen.getByLabelText('Active project')).toHaveDisplayValue('Harbor Copy'));
  });

  it('wipe needs the project name typed before it runs', async () => {
    const { user, router } = renderApp('/app/settings');
    await user.click(await screen.findByRole('button', { name: "Wipe this project's memory" }));
    const confirm = within(openDialog()).getByRole('button', { name: 'Wipe memory' });
    expect(confirm).toBeDisabled();
    await user.type(within(openDialog()).getByLabelText(/Type “Harbor API”/), 'Harbor API');
    await user.click(confirm);
    await router.navigate('/app/board');
    expect(await screen.findByText('Nothing waiting for review.')).toBeInTheDocument();
    expect(screen.getByText('No accepted decisions yet.')).toBeInTheDocument();
  });

  it('reload demo data restores the seed after changes', async () => {
    const { user, router } = renderApp('/app/settings');
    await user.click(await screen.findByRole('button', { name: "Wipe this project's memory" }));
    await user.type(within(openDialog()).getByLabelText(/Type “Harbor API”/), 'Harbor API');
    await user.click(within(openDialog()).getByRole('button', { name: 'Wipe memory' }));
    await user.click(await screen.findByRole('button', { name: 'Reload demo data' }));
    await user.click(within(openDialog()).getByRole('button', { name: 'Reload' }));
    await router.navigate('/app/board');
    expect(await screen.findByText('Use Redis for rate-limit counters')).toBeInTheDocument();
  });
});

describe('other screens', () => {
  it('architecture lists seed notes by section and saves a new note', async () => {
    const { user } = renderApp('/app/architecture');
    expect(await screen.findByRole('heading', { name: 'Constraints', level: 2 })).toBeInTheDocument();
    expect(screen.getByText(/Do not introduce MongoDB/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'New note' }));
    const dlg = openDialog();
    await user.selectOptions(within(dlg).getByLabelText('Section'), 'other');
    await user.type(within(dlg).getByLabelText('Title'), 'Hosting');
    await user.type(within(dlg).getByLabelText('Body (Markdown)'), 'Cloudflare Pages');
    await user.click(within(dlg).getByLabelText('Use PostgreSQL; do not introduce MongoDB'));
    await user.click(within(dlg).getByRole('button', { name: 'Save note' }));
    expect(await screen.findByRole('heading', { name: 'Other', level: 2 })).toBeInTheDocument();
    expect(screen.getByText('Cloudflare Pages')).toBeInTheDocument();
  });

  it('timeline filters by source', async () => {
    const { user } = renderApp('/app/timeline');
    await screen.findByRole('heading', { name: 'Timeline' });
    await user.selectOptions(screen.getByLabelText('Source'), 'agent');
    const rows = within(screen.getByRole('list', { name: 'Events' })).getAllByRole('listitem');
    expect(rows.length).toBeGreaterThan(0);
    for (const r of rows) expect(r.textContent).toMatch(/Agent$/);
  });

  it('connect page shows copy-ready install commands and the data scope', async () => {
    const { user } = renderApp('/app/connect');
    expect((await screen.findAllByText(/claude mcp add keelson/)).length).toBe(2);
    expect(screen.getByRole('heading', { name: 'Data scope' })).toBeInTheDocument();
    await user.click(screen.getAllByRole('button', { name: 'Copy' })[0] as HTMLElement);
    await waitFor(async () => expect(await navigator.clipboard.readText()).toContain('claude mcp add'));
  });

  it('an unknown decision id shows a not-found message', async () => {
    renderApp('/app/d/dec_missing');
    expect(await screen.findByRole('heading', { name: 'Decision not found' })).toBeInTheDocument();
  });
});
