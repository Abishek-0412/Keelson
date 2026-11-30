import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { readFile, stat } from 'node:fs/promises';
import { type IncomingMessage, type ServerResponse, createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { extname, join, normalize, sep } from 'node:path';
import { LIMITS, type ProjectData, ProjectData as ProjectDataSchema, type StorageAdapter, ThroughlineError } from '@throughline/core';
import { logError } from './log.js';

export interface UiServerOptions {
  adapter: StorageAdapter;
  /** Folder with the built dashboard (index.html + assets). */
  webDir: string;
  /** 0 picks a free port. */
  port?: number;
  /** Fixed token for tests; normally random per launch. */
  token?: string;
}

export interface UiServer {
  url: string;
  token: string;
  close(): Promise<void>;
}

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.json': 'application/json',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
};

const MAX_BODY = LIMITS.importMaxBytes + 64 * 1024;

/** Content hash of a snapshot; the client sends it back so a stale write is refused. */
export const versionOf = (d: ProjectData) => createHash('sha256').update(JSON.stringify(d)).digest('base64url');

class Conflict extends Error {}

function send(res: ServerResponse, status: number, body: unknown, headers: Record<string, string> = {}): void {
  const json = body === null ? '' : JSON.stringify(body);
  res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store', ...headers });
  res.end(json);
}

async function readBody(req: IncomingMessage): Promise<string> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    size += (chunk as Buffer).length;
    if (size > MAX_BODY) throw new ThroughlineError('LIMIT', 'Request body is too large');
    chunks.push(chunk as Buffer);
  }
  return Buffer.concat(chunks).toString('utf8');
}

function sameToken(given: string | undefined, token: string): boolean {
  if (!given) return false;
  const a = Buffer.from(given);
  const b = Buffer.from(token);
  return a.length === b.length && timingSafeEqual(a, b);
}

/** Adds the token for the page and a CSP that allows only the page's own inline theme script. */
function preparePage(html: string, token: string): { html: string; csp: string } {
  const inline = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(
    (m) =>
      `'sha256-${createHash('sha256')
        .update(m[1] ?? '')
        .digest('base64')}'`,
  );
  const csp = [
    "default-src 'self'",
    `script-src 'self' ${inline.join(' ')}`.trim(),
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data:",
    "connect-src 'self'",
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join('; ');
  return { html: html.replace('</head>', `<meta name="throughline-local" content="${token}"></head>`), csp };
}

/**
 * Serves the dashboard on 127.0.0.1 over the same memory file the MCP server
 * uses (gap G2). The API needs a per-launch token that only the served page
 * knows, and the Host header must be the loopback address, which blocks
 * other sites and DNS-rebinding pages from reaching it.
 */
export async function startUiServer(opts: UiServerOptions): Promise<UiServer> {
  const token = opts.token ?? randomBytes(24).toString('base64url');
  const root = normalize(opts.webDir + sep);
  const page = preparePage(await readFile(join(root, 'index.html'), 'utf8'), token);
  const allowedHosts = new Set<string>();

  const security = {
    'x-content-type-options': 'nosniff',
    'referrer-policy': 'no-referrer',
    'cross-origin-opener-policy': 'same-origin',
    'cross-origin-resource-policy': 'same-origin',
  };

  async function api(req: IncomingMessage, res: ServerResponse, path: string): Promise<void> {
    if (!sameToken(req.headers['x-throughline-token'] as string | undefined, token))
      return send(res, 403, { code: 'FORBIDDEN', message: 'Missing or wrong token' });
    if (path === '/api/project' && req.method === 'GET') {
      const data = await opts.adapter.read();
      return send(res, 200, { version: versionOf(data), data });
    }
    if (path === '/api/project' && req.method === 'PUT') {
      if (!String(req.headers['content-type'] ?? '').startsWith('application/json')) {
        return send(res, 415, { code: 'VALIDATION', message: 'Send application/json' });
      }
      let body: { version?: unknown; data?: unknown };
      try {
        body = JSON.parse(await readBody(req)) as typeof body;
      } catch (e) {
        if (e instanceof ThroughlineError) throw e;
        throw new ThroughlineError('VALIDATION', 'Body is not valid JSON');
      }
      const parsed = ProjectDataSchema.safeParse(body?.data);
      if (!parsed.success || typeof body.version !== 'string')
        throw new ThroughlineError('VALIDATION', 'Body must be { version, data } with valid project data');
      const incoming = parsed.data;
      try {
        const saved = await opts.adapter.transact((draft) => {
          if (versionOf(draft) !== body.version) throw new Conflict();
          if (draft.project.id !== incoming.project.id)
            throw new ThroughlineError('VALIDATION', 'Project id does not match this memory file');
          Object.assign(draft, incoming);
          return draft;
        });
        return send(res, 200, { version: versionOf(saved) });
      } catch (e) {
        if (e instanceof Conflict) return send(res, 409, { code: 'CONFLICT', message: 'Memory changed since it was read' });
        throw e;
      }
    }
    if (path === '/api/backup' && req.method === 'POST') {
      await opts.adapter.backup?.();
      return send(res, 204, null);
    }
    return send(res, 404, { code: 'NOT_FOUND', message: 'No such endpoint' });
  }

  async function asset(req: IncomingMessage, res: ServerResponse, path: string): Promise<void> {
    if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, { code: 'VALIDATION', message: 'Method not allowed' });
    let decoded: string;
    try {
      decoded = decodeURIComponent(path);
    } catch {
      return send(res, 400, { code: 'VALIDATION', message: 'Bad path' });
    }
    const file = normalize(join(root, decoded));
    if (file.startsWith(root) && file !== join(root, 'index.html')) {
      const info = await stat(file).catch(() => null);
      if (info?.isFile()) {
        res.writeHead(200, {
          'content-type': TYPES[extname(file)] ?? 'application/octet-stream',
          'cache-control': 'no-cache',
          ...security,
        });
        res.end(req.method === 'HEAD' ? undefined : await readFile(file));
        return;
      }
    }
    // Client-side routes (/app/board, /p/slug/d/id, ...) all get the page.
    res.writeHead(200, {
      'content-type': TYPES['.html'] as string,
      'cache-control': 'no-store',
      'content-security-policy': page.csp,
      ...security,
    });
    res.end(req.method === 'HEAD' ? undefined : page.html);
  }

  const server = createServer((req, res) => {
    if (!allowedHosts.has(req.headers.host ?? '')) return send(res, 403, { code: 'FORBIDDEN', message: 'Unexpected Host header' });
    const path = new URL(req.url ?? '/', 'http://localhost').pathname;
    const handler = path.startsWith('/api/') ? api : asset;
    handler(req, res, path).catch((e: unknown) => {
      if (res.headersSent) return res.destroy();
      if (e instanceof ThroughlineError)
        return send(res, e.code === 'NOT_FOUND' ? 404 : e.code === 'LIMIT' ? 413 : 400, { code: e.code, message: e.message });
      logError('ui', e);
      send(res, 500, { code: 'STORAGE', message: 'Unexpected error' });
    });
  });

  await new Promise<void>((resolveListen, reject) => {
    server.once('error', reject);
    server.listen(opts.port ?? 4317, '127.0.0.1', resolveListen);
  });
  const { port } = server.address() as AddressInfo;
  allowedHosts.add(`127.0.0.1:${port}`).add(`localhost:${port}`);

  return {
    url: `http://127.0.0.1:${port}/app/board`,
    token,
    close: () =>
      new Promise((r) => {
        server.closeAllConnections();
        server.close(() => r());
      }),
  };
}
