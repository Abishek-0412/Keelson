import { InMemoryAdapter, Memory } from '@throughline/core';
import { describe, expect, it } from 'vitest';
import { RateLimiter, createMcpEndpoint } from '../src/http-endpoint.js';
import { READ_TOOLS } from '../src/server.js';
import { seedData } from './helpers.js';

const ORIGIN = 'http://127.0.0.1:8788';
const HEADERS = { 'content-type': 'application/json', accept: 'application/json, text/event-stream' };

function endpoint(limit = 100) {
  return createMcpEndpoint({
    memory: new Memory(new InMemoryAdapter(seedData())),
    limiter: new RateLimiter(limit, 60_000),
    allowedOrigins: [ORIGIN],
    maxBodyBytes: 4096,
  });
}

const rpc = (method: string, params: unknown = {}, id = 1) => JSON.stringify({ jsonrpc: '2.0', id, method, params });
const post = (body: string, headers: Record<string, string> = {}) =>
  new Request(`${ORIGIN}/mcp`, { method: 'POST', headers: { ...HEADERS, ...headers }, body });
const INIT = rpc('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 't', version: '0' } });

describe('RateLimiter', () => {
  it('allows `limit` requests per window, then reports the wait, then resets', () => {
    let t = 0;
    const l = new RateLimiter(2, 10_000, () => t);
    expect([l.take('a'), l.take('a'), l.take('a')]).toEqual([0, 0, 10]);
    expect(l.take('b')).toBe(0); // per client
    t = 10_000;
    expect(l.take('a')).toBe(0);
  });
});

describe('read-only /mcp endpoint', () => {
  it('lists only the read tools, and answers recall from the demo data', async () => {
    const handle = endpoint();
    const tools = await (await handle(post(rpc('tools/list')), 'ip')).json();
    expect(tools.result.tools.map((t: { name: string }) => t.name).sort()).toEqual([...READ_TOOLS].sort());
    const recall = await (await handle(post(rpc('tools/call', { name: 'recall', arguments: { query: 'auth' } })), 'ip')).json();
    expect(recall.result.content[0].text).toContain('[dec_auth | accepted | pinned]');
  });

  it('refuses write tools', async () => {
    const r = await (await endpoint()(post(rpc('tools/call', { name: 'remember', arguments: { title: 't', body: 'b' } })), 'ip')).json();
    expect(r.result).toEqual({ isError: true, content: [{ type: 'text', text: 'MCP error -32602: Tool remember not found' }] });
  });

  it('initializes statelessly (no session id)', async () => {
    const res = await endpoint()(post(INIT), 'ip');
    expect(res.status).toBe(200);
    expect(res.headers.get('mcp-session-id')).toBeNull();
    expect((await res.json()).result.serverInfo.name).toBe('throughline');
  });

  it('refuses other browser origins and other methods', async () => {
    const handle = endpoint();
    expect((await handle(post(INIT, { origin: 'https://evil.example' }), 'ip')).status).toBe(403);
    expect((await handle(post(INIT, { origin: ORIGIN }), 'ip')).status).toBe(200);
    const get = await handle(new Request(`${ORIGIN}/mcp`), 'ip');
    expect(get.status).toBe(405);
    expect(get.headers.get('allow')).toBe('POST');
    expect(
      (await handle(new Request(`${ORIGIN}/mcp`, { method: 'OPTIONS', headers: { origin: 'https://evil.example' } }), 'ip')).headers.get(
        'access-control-allow-origin',
      ),
    ).toBeNull();
  });

  it('rate limits per client with 429 and Retry-After', async () => {
    const handle = endpoint(2);
    await handle(post(INIT), 'a');
    await handle(post(INIT), 'a');
    const limited = await handle(post(INIT), 'a');
    expect(limited.status).toBe(429);
    expect(Number(limited.headers.get('retry-after'))).toBeGreaterThan(0);
    expect((await handle(post(INIT), 'b')).status).toBe(200);
  });

  it('caps the body size and rejects malformed JSON', async () => {
    const handle = endpoint();
    expect((await handle(post(rpc('tools/call', { name: 'recall', arguments: { query: 'x'.repeat(5000) } })), 'ip')).status).toBe(413);
    const bad = await handle(post('{nope'), 'ip');
    expect(bad.status).toBe(400);
    expect((await bad.json()).error.code).toBe(-32700);
  });
});
