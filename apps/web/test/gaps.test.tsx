import { Memory } from '@throughline/core';
import { screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { IndexedDbAdapter, ensureSeeded, harborSeed, openThroughlineDB } from '../src/lib/db';
import { pendingForgetRequests } from '../src/lib/format';
import { freshDbName, renderApp } from './render';

async function seededWithAgentForgetRequest() {
  const name = freshDbName();
  const db = await openThroughlineDB(name);
  await ensureSeeded(db);
  await new Memory(new IndexedDbAdapter(db, 'prj_harbor')).forget('agent', { id: 'dec_codes', reason: 'codes are 8 chars now' });
  db.close();
  return name;
}

describe('agent forget requests (gap G5)', () => {
  it('lists pending requests and drops them once a human acts', async () => {
    const data = harborSeed();
    const at = '2026-11-30T10:00:00.000Z';
    data.events.push({
      id: 'evt_r1',
      projectId: data.project.id,
      type: 'forget_requested',
      decisionId: 'dec_codes',
      at,
      actor: 'agent',
      detail: 'old',
    });
    expect([...pendingForgetRequests(data).keys()]).toEqual(['dec_codes']);
    data.events.push({
      id: 'evt_r2',
      projectId: data.project.id,
      type: 'forgotten',
      decisionId: 'dec_codes',
      at: '2026-11-30T11:00:00.000Z',
      actor: 'human',
      detail: 'ok',
    });
    expect(pendingForgetRequests(data).size).toBe(0);
  });

  it('ignores requests for cards that are already forgotten', () => {
    const data = harborSeed();
    data.events.push({
      id: 'evt_r1',
      projectId: data.project.id,
      type: 'forget_requested',
      decisionId: 'dec_kv_cache',
      at: '2026-11-30T10:00:00.000Z',
      actor: 'agent',
      detail: 'x',
    });
    expect(pendingForgetRequests(data).size).toBe(0);
  });

  it('shows the request on the board and lets a human confirm it from the card', async () => {
    const name = await seededWithAgentForgetRequest();
    const { user } = renderApp('/app/board', name);
    const notice = await screen.findByRole('region', { name: /Forget requests from agents \(1\)/ });
    expect(notice).toHaveTextContent('codes are 8 chars now');
    await user.click(within(notice).getByRole('link', { name: 'Short codes are 7-character base62' }));

    expect(await screen.findByRole('note')).toHaveTextContent('An agent asked to forget this decision');
    await user.click(screen.getByRole('button', { name: 'Review and forget' }));
    const dlg = screen.getByRole('dialog');
    await user.type(within(dlg).getByLabelText('Reason'), 'Agreed, superseded by the 8-char change');
    await user.click(within(dlg).getByRole('button', { name: 'Forget' }));
    await waitFor(() => expect(screen.queryByRole('note')).toBeNull());
    expect(screen.getByText(/Forgotten because:/)).toBeInTheDocument();
  });
});

describe('related decisions in the editor', () => {
  it('links two decisions from the edit dialog and shows the link on the card', async () => {
    const { user } = renderApp('/app/d/dec_db');
    await user.click(await screen.findByRole('button', { name: 'Edit' }));
    const dlg = screen.getByRole('dialog');
    await user.click(within(dlg).getByLabelText('Use Drizzle ORM (replaces Prisma)'));
    await user.click(within(dlg).getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('Related:', { exact: false })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Use Drizzle ORM (replaces Prisma)' })).toHaveAttribute('href', '/app/d/dec_orm_drizzle');
  });
});

describe('search empty state', () => {
  it('shows only accepted items (pinned first) when nothing is typed', async () => {
    renderApp('/app/search');
    const results = await screen.findByRole('list', { name: 'Results' });
    await waitFor(() => expect(within(results).getAllByRole('listitem')[0]).toHaveTextContent('Use JWT access tokens'));
    expect(results).not.toHaveTextContent('Proposed');
    expect(results).not.toHaveTextContent('Use Redis for rate-limit counters');
  });
});
