import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js';
import type { Memory } from '@throughline/core';
import { createServer } from './server.js';

/**
 * The public, read-only MCP endpoint (Streamable HTTP, stateless, JSON
 * responses). It uses only web-standard Request/Response, so the same code
 * runs in Node (local site server) or a serverless function.
 */

/** Fixed-window counter per client key. Memory stays bounded by pruning expired windows. */
export class RateLimiter {
  private readonly hits = new Map<string, { count: number; resetAt: number }>();

  constructor(
    private readonly limit: number,
    private readonly windowMs: number,
    private readonly now: () => number = Date.now,
  ) {}

  /** Records one request; returns the seconds to wait when over the limit, otherwise 0. */
  take(key: string): number {
    const t = this.now();
    if (this.hits.size > 10_000) for (const [k, v] of this.hits) if (v.resetAt <= t) this.hits.delete(k);
    const entry = this.hits.get(key);
    if (!entry || entry.resetAt <= t) {
      this.hits.set(key, { count: 1, resetAt: t + this.windowMs });
      return 0;
    }
    entry.count += 1;
    return entry.count > this.limit ? Math.ceil((entry.resetAt - t) / 1000) : 0;
  }
}

export interface McpEndpointOptions {
  memory: Memory;
  limiter: RateLimiter;
  /** Browser origins allowed to call the endpoint; requests from any other Origin are refused. */
  allowedOrigins: string[];
  maxBodyBytes?: number;
}

const jsonError = (status: number, message: string, headers: Record<string, string> = {}) =>
  Response.json({ jsonrpc: '2.0', error: { code: -32000, message }, id: null }, { status, headers });

export function createMcpEndpoint({ memory, limiter, allowedOrigins, maxBodyBytes = 64 * 1024 }: McpEndpointOptions) {
  return async function handle(req: Request, clientKey: string): Promise<Response> {
    // No CORS headers are ever sent, so browsers on other sites cannot read responses; refuse them outright too.
    const origin = req.headers.get('origin');
    if (origin && !allowedOrigins.includes(origin)) return jsonError(403, 'Origin not allowed');
    if (req.method !== 'POST') return jsonError(405, 'This endpoint is stateless: send JSON-RPC with POST', { allow: 'POST' });

    const wait = limiter.take(clientKey);
    if (wait > 0) return jsonError(429, 'Too many requests', { 'retry-after': String(wait) });

    if (Number(req.headers.get('content-length') ?? 0) > maxBodyBytes) return jsonError(413, 'Request body is too large');
    const raw = await req.text();
    if (new TextEncoder().encode(raw).length > maxBodyBytes) return jsonError(413, 'Request body is too large');
    let body: unknown;
    try {
      body = JSON.parse(raw);
    } catch {
      return Response.json({ jsonrpc: '2.0', error: { code: -32700, message: 'Parse error' }, id: null }, { status: 400 });
    }

    const server = createServer(memory, { readOnly: true });
    const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
    await server.connect(transport);
    try {
      return await transport.handleRequest(req, { parsedBody: body });
    } finally {
      await server.close();
    }
  };
}
