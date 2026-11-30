import { createHash } from 'node:crypto';

/*
 * One security policy for every place that serves the dashboard: the
 * `throughline ui` server, the local site server and the `_headers` file
 * written at build time for static hosting.
 */

/** `'sha256-…'` sources for each inline <script> in the page (the theme script that prevents a flash). */
export function inlineScriptHashes(html: string): string[] {
  return [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(
    (m) =>
      `'sha256-${createHash('sha256')
        .update(m[1] ?? '')
        .digest('base64')}'`,
  );
}

export function contentSecurityPolicy(html: string): string {
  return [
    "default-src 'self'",
    ['script-src', "'self'", ...inlineScriptHashes(html)].join(' '),
    // React sets style attributes (e.g. popover positioning); no inline <style> blocks are served.
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data:",
    "connect-src 'self'",
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join('; ');
}

export const SECURITY_HEADERS: Readonly<Record<string, string>> = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Resource-Policy': 'same-origin',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
};

/** Cloudflare Pages / Netlify `_headers` file for the built site. */
export function headersFile(html: string): string {
  const all = { 'Content-Security-Policy': contentSecurityPolicy(html), ...SECURITY_HEADERS };
  return [
    '/*',
    ...Object.entries(all).map(([k, v]) => `  ${k}: ${v}`),
    '/assets/*',
    '  Cache-Control: public, max-age=31536000, immutable',
    '',
  ].join('\n');
}
