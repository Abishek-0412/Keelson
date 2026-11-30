import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { SECURITY_HEADERS, contentSecurityPolicy, headersFile, inlineScriptHashes } from '../src/node/index.js';

const PAGE = '<html><head><script>a()</script><script type="module" src="/x.js"></script><script>b()</script></head></html>';
const sha = (s: string) => `'sha256-${createHash('sha256').update(s).digest('base64')}'`;

describe('web security policy', () => {
  it('hashes only inline scripts', () => {
    expect(inlineScriptHashes(PAGE)).toEqual([sha('a()'), sha('b()')]);
  });

  it('builds a CSP with no unsafe-inline or eval for scripts and no framing', () => {
    const csp = contentSecurityPolicy(PAGE);
    expect(csp).toContain(`script-src 'self' ${sha('a()')} ${sha('b()')}`);
    expect(csp).not.toMatch(/script-src[^;]*unsafe/);
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).toContain("object-src 'none'");
  });

  it('writes a _headers file with the CSP, the shared headers and immutable assets', () => {
    const file = headersFile(PAGE);
    expect(file.startsWith('/*\n  Content-Security-Policy: ')).toBe(true);
    for (const [k, v] of Object.entries(SECURITY_HEADERS)) expect(file).toContain(`  ${k}: ${v}\n`);
    expect(file).toContain('/assets/*\n  Cache-Control: public, max-age=31536000, immutable');
  });
});
