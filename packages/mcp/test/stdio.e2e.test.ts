import { existsSync } from 'node:fs';
import { readFile, stat } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { describe, expect, it } from 'vitest';
import { openProject } from '../src/project.js';
import { tempDir } from './helpers.js';

const CLI = fileURLToPath(new URL('../dist/cli.js', import.meta.url));
// Runs against the build, like a real client does. CI builds first; locally, run `npm run build`.
const built = existsSync(CLI);
if (!built && process.env.CI) throw new Error('packages/mcp/dist/cli.js is missing; CI must build before testing');

async function session(dir: string) {
  const transport = new StdioClientTransport({ command: process.execPath, args: [CLI, '--project-dir', dir], stderr: 'pipe' });
  const client = new Client({ name: 'e2e', version: '0.0.0' });
  const stderr: string[] = [];
  const protocolErrors: Error[] = [];
  transport.stderr?.on('data', (b: Buffer) => stderr.push(b.toString()));
  client.onerror = (e) => protocolErrors.push(e);
  await client.connect(transport);
  const call = async (name: string, args: Record<string, unknown> = {}) => {
    const r = (await client.callTool({ name, arguments: args })) as CallToolResult;
    return r.content.map((c) => (c.type === 'text' ? c.text : '')).join('\n');
  };
  return { client, call, stderr, protocolErrors };
}

describe.skipIf(!built)('stdio server (built CLI in a subprocess)', () => {
  it('remember → human accept → recall in a second session, with a private memory file', async () => {
    const dir = await tempDir();
    const one = await session(dir);
    expect((await one.client.listTools()).tools).toHaveLength(7);
    const saved = await one.call('remember', { title: 'Use Fastify for HTTP', body: 'Lower overhead than Express.' });
    const id = /dec_\w+/.exec(saved)?.[0] as string;
    await one.client.close();

    const { file } = openProject(dir);
    expect((await stat(file)).mode & 0o777).toBe(0o600);
    expect(JSON.parse(await readFile(file, 'utf8')).decisions[0].status).toBe('proposed');
    await openProject(dir).memory.accept('human', id);

    const two = await session(dir);
    expect(await two.call('recall', { query: 'fastify' })).toContain(`[${id} | accepted] Use Fastify for HTTP`);
    await two.client.close();
  }, 20_000);

  it('keeps stdout for the protocol: logs go to stderr and the client sees no parse errors', async () => {
    const dir = await tempDir();
    const { client, call, stderr, protocolErrors } = await session(dir);
    expect(await call('list_decisions')).toBe('(no matching decisions)');
    expect(stderr.join('')).toContain('[throughline] MCP server ready');
    expect(protocolErrors).toEqual([]);
    await client.close();
  }, 20_000);

  it('serves the packed review board view from dist', async () => {
    const { client } = await session(await tempDir());
    const view = (await client.readResource({ uri: 'ui://throughline/board' })).contents[0] as { mimeType: string; text: string };
    expect(view.mimeType).toBe('text/html;profile=mcp-app');
    expect(view.text).toContain('Proposals waiting for review');
    expect(view.text).not.toMatch(/<script[^>]+src=/); // single file: nothing else to fetch
    await client.close();
  }, 20_000);
});
