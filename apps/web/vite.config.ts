import { fileURLToPath } from 'node:url';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

const coreSrc = fileURLToPath(new URL('../../packages/core/src/index.ts', import.meta.url));
const coreNodeSrc = fileURLToPath(new URL('../../packages/core/src/node/index.ts', import.meta.url));
const fixtures = fileURLToPath(new URL('../../fixtures', import.meta.url));

export default defineConfig({
  plugins: [react(), tailwindcss()],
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
