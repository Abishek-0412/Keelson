import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { InMemoryAdapter, Memory, type StorageAdapter } from '@throughline/core';
import { afterEach } from 'vitest';
import { createServer } from '../src/server.js';
import { NOW, seedData } from '../../core/test/helpers.js';

export { FAKE, NOW, seedData } from '../../core/test/helpers.js';

const cleanups: Array<() => Promise<void>> = [];
afterEach(async () => {
  while (cleanups.length) await cleanups.pop()?.();
});

export async function tempDir(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), 'throughline-mcp-'));
  cleanups.push(() => rm(dir, { recursive: true, force: true }));
  return dir;
}

/** An MCP client connected in-process to a server over `store`. */
export async function connect(store: StorageAdapter = new InMemoryAdapter(seedData()), opts: { apps?: boolean; readOnly?: boolean } = {}) {
  const memory = new Memory(store, { now: () => NOW });
  const server = createServer(memory, { readOnly: opts.readOnly, boardHtml: async () => '<!doctype html><title>board</title>' });
  // MCP Apps hosts advertise the extension in their capabilities (SEP-1724 `extensions`).
  const capabilities = opts.apps ? { extensions: { 'io.modelcontextprotocol/ui': { mimeTypes: ['text/html;profile=mcp-app'] } } } : {};
  const client = new Client({ name: 'test-client', version: '0.0.0' }, { capabilities: capabilities as Record<string, never> });
  const [a, b] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(a), client.connect(b)]);
  cleanups.push(async () => {
    await client.close();
    await server.close();
  });

  async function call(name: string, args: Record<string, unknown> = {}) {
    const r = (await client.callTool({ name, arguments: args })) as CallToolResult;
    const text = r.content.map((c) => (c.type === 'text' ? c.text : '')).join('\n');
    return { isError: r.isError === true, text };
  }
  return { client, memory, store, call };
}
