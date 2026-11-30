import { readFile } from 'node:fs/promises';
import { RESOURCE_MIME_TYPE, getUiCapability, registerAppResource, registerAppTool } from '@modelcontextprotocol/ext-apps/server';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { type Memory, RECALL_PREFACE, ThroughlineError, formatDecisionListForAgent } from '@throughline/core';
import { z } from 'zod';

/*
 * MCP App: a review board the host renders inside the chat.
 *
 * Trust assumption: `review_decision` acts as the human. It is registered
 * with visibility ["app"], so a conforming host hides it from the model and
 * only lets the board's own buttons call it. The server cannot tell who
 * pressed a button, so this is only as strong as the host's enforcement;
 * it is therefore offered only to clients that advertise MCP Apps support,
 * and every review is recorded in the decision's history. See docs/security.md.
 */

export const BOARD_URI = 'ui://throughline/board';
export const BOARD_MAX = 50;

/** The built single-file view; packed next to dist/ (dist/app/board.html). */
export const loadBoardHtml = () => readFile(new URL('./app/index.html', import.meta.url), 'utf8');

/** True when the connected client says it can render MCP App views. */
export function clientSupportsApps(capabilities: Parameters<typeof getUiCapability>[0]): boolean {
  return getUiCapability(capabilities)?.mimeTypes?.includes(RESOURCE_MIME_TYPE) ?? false;
}

async function board(memory: Memory): Promise<CallToolResult> {
  const rows = (await memory.listDecisions({ status: 'proposed' })).slice(0, BOARD_MAX);
  const proposals = await Promise.all(
    rows.map(async (r) => {
      const d = await memory.get(r.id);
      return { id: d.id, title: d.title, body: d.body, source: d.source, tags: d.tags };
    }),
  );
  return {
    content: [
      {
        type: 'text',
        text: `Opened the review board. A person reviews these; you cannot accept them.\n${formatDecisionListForAgent(rows)}`,
      },
    ],
    // The view renders this; some hosts also show it to the model, so it carries the same warning as recall.
    structuredContent: { notice: RECALL_PREFACE, proposals },
  };
}

export function registerBoardResource(server: McpServer, loadHtml: () => Promise<string> = loadBoardHtml): void {
  registerAppResource(server, 'Throughline review board', BOARD_URI, { description: 'Accept or reject proposed decisions' }, async () => ({
    contents: [{ uri: BOARD_URI, mimeType: RESOURCE_MIME_TYPE, text: await loadHtml() }],
  }));
}

export function registerBoardTools(server: McpServer, memory: Memory): void {
  registerAppTool(
    server,
    'open_board',
    {
      title: 'Open the review board',
      description: 'Show the person the proposals waiting for review, with Accept and Reject buttons. Use after remember or supersede.',
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
      _meta: { ui: { resourceUri: BOARD_URI } },
    },
    () => board(memory),
  );

  registerAppTool(
    server,
    'review_decision',
    {
      title: 'Review a proposal (board only)',
      description: 'Called by the review board when the person presses Accept or Reject. Not for agents.',
      inputSchema: { id: z.string(), action: z.enum(['accept', 'reject']) },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
      _meta: { ui: { resourceUri: BOARD_URI, visibility: ['app'] } },
    },
    async ({ id, action }) => {
      try {
        if (action === 'accept') await memory.accept('human', id);
        else await memory.reject('human', { id, reason: 'Rejected from the review board' });
        return await board(memory);
      } catch (e) {
        if (e instanceof ThroughlineError) return { isError: true, content: [{ type: 'text', text: `${e.code}: ${e.message}` }] };
        throw e;
      }
    },
  );
}
