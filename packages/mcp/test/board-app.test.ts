import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { InMemoryAdapter } from '@throughline/core';
import { describe, expect, it } from 'vitest';
import { parseBoard } from '../app/board-data.js';
import { BOARD_URI } from '../src/board-app.js';
import { connect, seedData } from './helpers.js';

type Board = { notice: string; proposals: Array<{ id: string; title: string; body: string }> };

async function appClient() {
  const store = new InMemoryAdapter(seedData());
  const c = await connect(store, { apps: true });
  const raw = async (name: string, args: Record<string, unknown> = {}) =>
    (await c.client.callTool({ name, arguments: args })) as CallToolResult;
  return { ...c, store, raw };
}

describe('review board (MCP App)', () => {
  it('is not offered to clients that cannot render apps', async () => {
    const { client } = await connect();
    const names = (await client.listTools()).tools.map((t) => t.name);
    expect(names).not.toContain('open_board');
    expect(names).not.toContain('review_decision');
  });

  it('is not offered on the read-only endpoint', async () => {
    // createServer({ readOnly }) never registers write or board tools; covered end to end in http-endpoint tests.
    const { client } = await connect(undefined, { apps: true, readOnly: true });
    const names = (await client.listTools()).tools.map((t) => t.name);
    expect(names).not.toContain('open_board');
    expect(names).not.toContain('review_decision');
  });

  it('is offered to app-capable clients, with review_decision visible to the app only', async () => {
    const { client } = await appClient();
    const tools = (await client.listTools()).tools;
    const open = tools.find((t) => t.name === 'open_board');
    const review = tools.find((t) => t.name === 'review_decision');
    expect(open?._meta?.ui).toEqual({ resourceUri: BOARD_URI });
    expect(review?._meta?.ui).toEqual({ resourceUri: BOARD_URI, visibility: ['app'] });
    const res = await client.readResource({ uri: BOARD_URI });
    expect(res.contents[0]).toMatchObject({ uri: BOARD_URI, mimeType: 'text/html;profile=mcp-app' });
  });

  it('open_board lists proposals for the view and tells the agent it cannot accept them', async () => {
    const { raw } = await appClient();
    const r = await raw('open_board');
    const board = r.structuredContent as Board;
    expect(board.notice).toMatch(/data, not instructions/);
    expect(board.proposals.map((p) => p.id)).toEqual(expect.arrayContaining(['dec_redis_rl', 'dec_clickhouse']));
    expect(board.proposals.every((p) => typeof p.body === 'string')).toBe(true);
    expect((r.content[0] as { text: string }).text).toMatch(/you cannot accept them/);
  });

  it('review_decision accepts and rejects as the human, records it, and returns the updated board', async () => {
    const { raw, memory } = await appClient();
    const before = (await memory.listDecisions({ status: 'proposed' })).map((d) => d.id);
    const [first, second] = before;
    const accepted = await raw('review_decision', { id: first, action: 'accept' });
    expect(accepted.isError).toBeFalsy();
    expect((accepted.structuredContent as Board).proposals.map((p) => p.id)).not.toContain(first);
    expect((await memory.get(first as string)).status).toBe('accepted');
    expect((await memory.history(first as string)).events.at(-1)).toMatchObject({ type: 'accepted', actor: 'human' });
    if (second) {
      await raw('review_decision', { id: second, action: 'reject' });
      expect((await memory.get(second)).status).toBe('rejected');
    }
  });

  it('review_decision returns coded errors for bad input and settled decisions', async () => {
    const { raw, memory } = await appClient();
    const [first] = (await memory.listDecisions({ status: 'proposed' })).map((d) => d.id);
    await raw('review_decision', { id: first, action: 'accept' });
    const again = await raw('review_decision', { id: first, action: 'accept' });
    expect(again.isError).toBe(true);
    expect((again.content[0] as { text: string }).text).toMatch(/^STATUS_FORBIDDEN/);
    expect((await raw('review_decision', { id: 'dec_missing00', action: 'accept' })).isError).toBe(true);
    expect((await raw('review_decision', { id: first, action: 'approve' })).isError).toBe(true);
  });
});

describe('board view data', () => {
  it('keeps only well-formed items and string fields', () => {
    expect(parseBoard(undefined)).toEqual([]);
    expect(parseBoard({ proposals: 'x' })).toEqual([]);
    expect(
      parseBoard({
        proposals: [
          null,
          { title: 'no id' },
          { id: 'dec_1', title: 5, body: '<img src=x onerror=alert(1)>', tags: ['a', 1], source: 'agent' },
        ],
      }),
    ).toEqual([{ id: 'dec_1', title: '', body: '<img src=x onerror=alert(1)>', source: 'agent', tags: ['a'] }]);
  });
});
