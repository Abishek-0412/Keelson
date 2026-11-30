import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { afterEach, describe, expect, it } from 'vitest';
import { type SiteServer, startSiteServer } from '../src/site-server.js';
import { seedData, tempDir } from './helpers.js';

let site: SiteServer | null = null;
afterEach(async () => {
  await site?.close();
  site = null;
});

async function start(rateLimit = 60) {
  const webDir = await tempDir();
  await writeFile(join(webDir, 'index.html'), '<!doctype html><html><head><script>x=1</script></head><body></body></html>');
  await mkdir(join(webDir, 'assets'));
  await writeFile(join(webDir, 'assets', 'app-abc123.js'), 'x');
  await writeFile(join(webDir, 'robots.txt'), 'User-agent: *');
  site = await startSiteServer({ webDir, seed: seedData(), port: 0, rateLimit });
  return site.url.replace(/\/$/, '');
}

describe('local site server', () => {
  it('serves pages with the production security headers and no local token', async () => {
    const base = await start();
    const res = await fetch(`${base}/app/board`);
    expect(res.headers.get('content-security-policy')).toMatch(/script-src 'self' 'sha256-/);
    expect(res.headers.get('x-content-type-options')).toBe('nosniff');
    expect(res.headers.get('permissions-policy')).toContain('camera=()');
    expect(await res.text()).not.toContain('throughline-local');
  });

  it('caches hashed assets for a year and other files not at all', async () => {
    const base = await start();
    expect((await fetch(`${base}/assets/app-abc123.js`)).headers.get('cache-control')).toBe('public, max-age=31536000, immutable');
    expect((await fetch(`${base}/robots.txt`)).headers.get('cache-control')).toBe('no-cache');
    expect((await fetch(`${base}/`)).headers.get('cache-control')).toBe('no-store');
  });

  it('serves the read-only MCP endpoint to a real Streamable HTTP client', async () => {
    const base = await start();
    const client = new Client({ name: 'e2e', version: '0' });
    await client.connect(new StreamableHTTPClientTransport(new URL(`${base}/mcp`)));
    expect((await client.listTools()).tools.map((t) => t.name).sort()).toEqual([
      'get_architecture',
      'list_decisions',
      'recall',
      'search_memory',
    ]);
    const r = (await client.callTool({ name: 'recall', arguments: { query: 'mongodb' } })) as CallToolResult;
    expect(r.content[0]).toMatchObject({ type: 'text', text: expect.stringContaining('dec_db') });
    expect(client.getInstructions()).toMatch(/read-only/);
    await client.close();
  });

  it('rejects oversized MCP bodies before parsing them and rate limits', async () => {
    const base = await start(3);
    const big = await fetch(`${base}/mcp`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: 'x'.repeat(70 * 1024),
    });
    expect(big.status).toBe(413);
    const statuses: number[] = [];
    for (let i = 0; i < 4; i++)
      statuses.push((await fetch(`${base}/mcp`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' })).status);
    expect(statuses.at(-1)).toBe(429);
  });
});
