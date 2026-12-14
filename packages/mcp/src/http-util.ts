import { readFile, stat } from 'node:fs/promises';
import type { IncomingMessage, Server, ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { extname, join, normalize, sep } from 'node:path';
import { KeelsonError } from '@keelson/core';

/** Small Node HTTP helpers shared by `keelson ui` and the local site server. */

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.json': 'application/json',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.map': 'application/json',
};

export type Headers = Record<string, string>;

export function sendJson(res: ServerResponse, status: number, body: unknown, headers: Headers = {}): void {
  res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store', ...headers });
  res.end(body === null ? '' : JSON.stringify(body));
}

/** Reads the whole body, failing with LIMIT as soon as it passes `max` bytes. */
export async function readBody(req: IncomingMessage, max: number): Promise<string> {
  if (Number(req.headers['content-length'] ?? 0) > max) throw new KeelsonError('LIMIT', 'Request body is too large');
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    size += (chunk as Buffer).length;
    if (size > max) throw new KeelsonError('LIMIT', 'Request body is too large');
    chunks.push(chunk as Buffer);
  }
  return Buffer.concat(chunks).toString('utf8');
}

/** Listens on 127.0.0.1 only and resolves with the port actually bound. */
const MAX_JSON_BODY = 512 * 1024;

/** A JSON object request body, refused with a VALIDATION error otherwise. */
export async function jsonBody(req: IncomingMessage): Promise<Record<string, unknown>> {
  if (!String(req.headers['content-type'] ?? '').startsWith('application/json')) {
    throw new KeelsonError('VALIDATION', 'Send application/json');
  }
  try {
    const body = JSON.parse(await readBody(req, MAX_JSON_BODY)) as unknown;
    if (typeof body === 'object' && body !== null && !Array.isArray(body)) return body as Record<string, unknown>;
  } catch {
    // fall through
  }
  throw new KeelsonError('VALIDATION', 'Body must be a JSON object');
}

export async function listenLocal(server: Server, port: number): Promise<number> {
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', resolve);
  });
  return (server.address() as AddressInfo).port;
}

export function closeServer(server: Server): Promise<void> {
  return new Promise((resolve) => {
    server.closeAllConnections();
    server.close(() => resolve());
  });
}

export interface StaticSite {
  /** Folder with the built site. */
  root: string;
  /** The page served for client-side routes. */
  page: string;
  /** Headers for the page (CSP and friends). */
  pageHeaders: Headers;
  /** Headers for every response. */
  headers: Headers;
  /** Cache policy for files under /assets/ (content-hashed names). */
  assetCache: string;
}

/**
 * Serves a file from the site folder, or the page for any other GET (client
 * routes). Paths are decoded and normalised, and anything resolving outside
 * the folder falls back to the page, so `..` tricks never reach the disk.
 */
export async function serveStatic(req: IncomingMessage, res: ServerResponse, path: string, site: StaticSite): Promise<void> {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    return sendJson(res, 405, { code: 'VALIDATION', message: 'Method not allowed' }, { allow: 'GET, HEAD', ...site.headers });
  }
  let decoded: string;
  try {
    decoded = decodeURIComponent(path);
  } catch {
    return sendJson(res, 400, { code: 'VALIDATION', message: 'Bad path' }, site.headers);
  }
  const root = normalize(site.root + sep);
  const file = normalize(join(root, decoded));
  if (file.startsWith(root) && file !== join(root, 'index.html')) {
    const info = await stat(file).catch(() => null);
    if (info?.isFile()) {
      const cache = decoded.startsWith('/assets/') ? site.assetCache : 'no-cache';
      res.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream', 'cache-control': cache, ...site.headers });
      res.end(req.method === 'HEAD' ? undefined : await readFile(file));
      return;
    }
  }
  res.writeHead(200, { 'content-type': TYPES['.html'] as string, 'cache-control': 'no-store', ...site.pageHeaders, ...site.headers });
  res.end(req.method === 'HEAD' ? undefined : site.page);
}

/** Maps a KeelsonError to an HTTP status. */
export function statusFor(e: KeelsonError): number {
  return e.code === 'NOT_FOUND' ? 404 : e.code === 'LIMIT' ? 413 : e.code === 'STORAGE' ? 500 : 400;
}
