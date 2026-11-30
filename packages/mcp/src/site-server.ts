import { readFile } from 'node:fs/promises';
import { type IncomingMessage, type ServerResponse, createServer } from 'node:http';
import { join } from 'node:path';
import { InMemoryAdapter, Memory, type ProjectData, ThroughlineError } from '@throughline/core';
import { SECURITY_HEADERS, contentSecurityPolicy } from '@throughline/core/node';
import { RateLimiter, createMcpEndpoint } from './http-endpoint.js';
import { type StaticSite, closeServer, listenLocal, readBody, sendJson, serveStatic } from './http-util.js';
import { logError } from './log.js';

export interface SiteServerOptions {
  /** The built dashboard (apps/web/dist). */
  webDir: string;
  /** Demo data the read-only /mcp endpoint serves. */
  seed: ProjectData;
  port?: number;
  /** Requests per minute per client on /mcp. */
  rateLimit?: number;
}

export interface SiteServer {
  url: string;
  close(): Promise<void>;
}

const MCP_MAX_BODY = 64 * 1024;

/**
 * Runs the public site on this machine the way static hosting would: the
 * built files with the production security headers, plus the read-only
 * `/mcp` endpoint over the demo project.
 */
export async function startSiteServer(opts: SiteServerOptions): Promise<SiteServer> {
  const html = await readFile(join(opts.webDir, 'index.html'), 'utf8');
  const site: StaticSite = {
    root: opts.webDir,
    page: html,
    pageHeaders: { 'content-security-policy': contentSecurityPolicy(html) },
    headers: { ...SECURITY_HEADERS },
    assetCache: 'public, max-age=31536000, immutable',
  };
  // Read-only tools never write, so one shared in-memory copy of the seed is enough.
  const memory = new Memory(new InMemoryAdapter(opts.seed));
  const origins: string[] = [];
  const mcp = createMcpEndpoint({
    memory,
    limiter: new RateLimiter(opts.rateLimit ?? 60, 60_000),
    allowedOrigins: origins,
    maxBodyBytes: MCP_MAX_BODY,
  });

  async function handleMcp(req: IncomingMessage, res: ServerResponse): Promise<void> {
    let body: string | undefined;
    if (req.method === 'POST') {
      try {
        body = await readBody(req, MCP_MAX_BODY);
      } catch (e) {
        if (e instanceof ThroughlineError && e.code === 'LIMIT')
          return sendJson(res, 413, { jsonrpc: '2.0', error: { code: -32000, message: 'Request body is too large' }, id: null });
        throw e;
      }
    }
    const headers = new Headers();
    for (const [k, v] of Object.entries(req.headers)) if (typeof v === 'string') headers.set(k, v);
    const request = new Request(new URL(req.url ?? '/mcp', `http://${req.headers.host ?? 'localhost'}`), {
      method: req.method ?? 'GET',
      headers,
      ...(body !== undefined ? { body } : {}),
    });
    const response = await mcp(request, req.socket.remoteAddress ?? 'unknown');
    res.writeHead(response.status, { ...Object.fromEntries(response.headers), ...SECURITY_HEADERS });
    res.end(Buffer.from(await response.arrayBuffer()));
  }

  const server = createServer((req, res) => {
    const path = new URL(req.url ?? '/', 'http://localhost').pathname;
    const handled = path === '/mcp' ? handleMcp(req, res) : serveStatic(req, res, path, site);
    handled.catch((e: unknown) => {
      logError('site', e);
      if (res.headersSent) return res.destroy();
      sendJson(res, 500, { code: 'STORAGE', message: 'Unexpected error' });
    });
  });

  const port = await listenLocal(server, opts.port ?? 8788);
  origins.push(`http://127.0.0.1:${port}`, `http://localhost:${port}`);
  return { url: `http://127.0.0.1:${port}/`, close: () => closeServer(server) };
}
