import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { type IncomingMessage, type ServerResponse, createServer } from 'node:http';
import { join } from 'node:path';
import { LIMITS, type ProjectData, ProjectData as ProjectDataSchema, type StorageAdapter, KeelsonError } from '@keelson/core';
import { SECURITY_HEADERS, contentSecurityPolicy } from '@keelson/core/node';
import { type StaticSite, closeServer, listenLocal, readBody, sendJson, serveStatic, statusFor } from './http-util.js';
import { logError } from './log.js';
import { rulewardenRoutes } from './rulewarden/http.js';
import { serversRoutes } from './servers/http.js';
import type { SyncContext } from './servers/sync.js';

export interface UiServerOptions {
  adapter: StorageAdapter;
  /** Folder with the built dashboard (index.html + assets). */
  webDir: string;
  /** 0 picks a free port. */
  port?: number;
  /** Fixed token for tests; normally random per launch. */
  token?: string;
  /** Enables the Servers page API (one MCP server list synced to every agent). */
  servers?: SyncContext;
  /** Set by the desktop app: the page then shows only what the app needs. */
  desktop?: boolean;
  /** The project this memory file belongs to; the Connect page fills it into agent settings. */
  projectDir?: string;
}

export interface UiServer {
  url: string;
  token: string;
  close(): Promise<void>;
}

const MAX_BODY = LIMITS.importMaxBytes + 64 * 1024;

/** Content hash of a snapshot; the client sends it back so a stale write is refused. */
export const versionOf = (d: ProjectData) => createHash('sha256').update(JSON.stringify(d)).digest('base64url');

class Conflict extends Error {}

function sameToken(given: string | string[] | undefined, token: string): boolean {
  if (typeof given !== 'string') return false;
  const a = Buffer.from(given);
  const b = Buffer.from(token);
  return a.length === b.length && timingSafeEqual(a, b);
}

/** PUT /api/project: replace the snapshot if nobody wrote since `version` was read. */
async function writeSnapshot(adapter: StorageAdapter, raw: string): Promise<{ status: number; body: unknown }> {
  let body: { version?: unknown; data?: unknown };
  try {
    body = JSON.parse(raw) as typeof body;
  } catch {
    throw new KeelsonError('VALIDATION', 'Body is not valid JSON');
  }
  const parsed = ProjectDataSchema.safeParse(body?.data);
  if (!parsed.success || typeof body.version !== 'string') {
    throw new KeelsonError('VALIDATION', 'Body must be { version, data } with valid project data');
  }
  const incoming = parsed.data;
  try {
    const saved = await adapter.transact((draft) => {
      if (versionOf(draft) !== body.version) throw new Conflict();
      if (draft.project.id !== incoming.project.id) throw new KeelsonError('VALIDATION', 'Project id does not match this memory file');
      Object.assign(draft, incoming);
      return draft;
    });
    return { status: 200, body: { version: versionOf(saved) } };
  } catch (e) {
    if (e instanceof Conflict) return { status: 409, body: { code: 'CONFLICT', message: 'Memory changed since it was read' } };
    throw e;
  }
}

/**
 * Serves the dashboard on 127.0.0.1 over the same memory file the MCP server
 * uses (gap G2). The API needs a per-launch token that only the served page
 * knows, and the Host header must be the loopback address, which blocks
 * other sites and DNS-rebinding pages from reaching it.
 */
export async function startUiServer(opts: UiServerOptions): Promise<UiServer> {
  const token = opts.token ?? randomBytes(24).toString('base64url');
  const html = await readFile(join(opts.webDir, 'index.html'), 'utf8');
  const site: StaticSite = {
    root: opts.webDir,
    page: html.replace(
      '</head>',
      `<meta name="keelson-local" content="${token}">${opts.desktop ? '<meta name="keelson-shell" content="desktop">' : ''}</head>`,
    ),
    pageHeaders: { 'content-security-policy': contentSecurityPolicy(html) },
    headers: { ...SECURITY_HEADERS },
    assetCache: 'no-cache',
  };
  const allowedHosts = new Set<string>();
  const servers = opts.servers ? serversRoutes(opts.servers) : null;
  const rulewarden = opts.projectDir ? rulewardenRoutes(opts.projectDir) : null;

  async function api(req: IncomingMessage, res: ServerResponse, path: string): Promise<void> {
    if (!sameToken(req.headers['x-keelson-token'], token))
      return sendJson(res, 403, { code: 'FORBIDDEN', message: 'Missing or wrong token' });
    const route = `${req.method} ${path}`;
    if (route === 'GET /api/project') {
      const data = await opts.adapter.read();
      return sendJson(res, 200, { version: versionOf(data), data });
    }
    if (route === 'PUT /api/project') {
      if (!String(req.headers['content-type'] ?? '').startsWith('application/json')) {
        return sendJson(res, 415, { code: 'VALIDATION', message: 'Send application/json' });
      }
      const { status, body } = await writeSnapshot(opts.adapter, await readBody(req, MAX_BODY));
      return sendJson(res, status, body);
    }
    if (route === 'POST /api/backup') {
      await opts.adapter.backup?.();
      return sendJson(res, 204, null);
    }
    if (route === 'GET /api/connect' && opts.servers && opts.projectDir) {
      // How an agent starts this project's memory server: the same program sync writes for shared servers.
      const { command, args, env } = opts.servers.launcher;
      return sendJson(res, 200, {
        command,
        args: [args[0], '--project-dir', opts.projectDir],
        env: env ?? {},
        projectDir: opts.projectDir,
      });
    }
    if (servers && (await servers(route, req, res))) return;
    if (rulewarden && (await rulewarden(route, req, res))) return;
    return sendJson(res, 404, { code: 'NOT_FOUND', message: 'No such endpoint' });
  }

  const server = createServer((req, res) => {
    if (!allowedHosts.has(req.headers.host ?? '')) return sendJson(res, 403, { code: 'FORBIDDEN', message: 'Unexpected Host header' });
    const path = new URL(req.url ?? '/', 'http://localhost').pathname;
    const handled = path.startsWith('/api/') ? api(req, res, path) : serveStatic(req, res, path, site);
    handled.catch((e: unknown) => {
      if (res.headersSent) return res.destroy();
      if (e instanceof KeelsonError && e.code !== 'STORAGE') return sendJson(res, statusFor(e), { code: e.code, message: e.message });
      logError('ui', e);
      sendJson(res, 500, { code: 'STORAGE', message: 'Unexpected error' });
    });
  });

  const port = await listenLocal(server, opts.port ?? 4317);
  allowedHosts.add(`127.0.0.1:${port}`).add(`localhost:${port}`);
  return { url: `http://127.0.0.1:${port}/app/board`, token, close: () => closeServer(server) };
}
