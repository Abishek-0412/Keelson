import { fileURLToPath } from 'node:url';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import type { Plugin } from 'vite';
import { defineConfig } from 'vitest/config';
import { headersFile } from '../../packages/core/src/node/web-security';

const coreSrc = fileURLToPath(new URL('../../packages/core/src/index.ts', import.meta.url));
const coreNodeSrc = fileURLToPath(new URL('../../packages/core/src/node/index.ts', import.meta.url));
const fixtures = fileURLToPath(new URL('../../fixtures', import.meta.url));

/** Writes dist/_headers (CSP pinned to the inline theme script's hash) for static hosts such as Cloudflare Pages. */
function securityHeaders(): Plugin {
  let outDir = '';
  return {
    name: 'throughline-security-headers',
    apply: 'build',
    configResolved(config) {
      outDir = resolve(config.root, config.build.outDir);
    },
    closeBundle() {
      writeFileSync(join(outDir, '_headers'), headersFile(readFileSync(join(outDir, 'index.html'), 'utf8')));
    },
  };
}

export default defineConfig({
  plugins: [react(), tailwindcss(), securityHeaders()],
  resolve: {
    alias: [
      { find: /^@throughline\/core$/, replacement: coreSrc },
      // Tests only: the local-mode tests run the real `throughline ui` server.
      { find: /^@throughline\/core\/node$/, replacement: coreNodeSrc },
      { find: '@fixtures', replacement: fixtures },
    ],
  },
  build: { target: 'es2023', sourcemap: true },
  test: {
    name: 'web',
    environment: 'jsdom',
    setupFiles: ['./test/setup.ts'],
    include: ['test/**/*.test.{ts,tsx}'],
  },
});
