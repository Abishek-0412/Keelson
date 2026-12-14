import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

const src = (p: string) => fileURLToPath(new URL(p, import.meta.url));

export default defineConfig({
  test: {
    projects: [
      {
        // Packages import the core from source, so tests never run against a stale build.
        resolve: {
          alias: [
            { find: /^@keelson\/core\/node$/, replacement: src('./packages/core/src/node/index.ts') },
            { find: /^@keelson\/core$/, replacement: src('./packages/core/src/index.ts') },
          ],
        },
        test: {
          name: 'node',
          environment: 'node',
          include: ['packages/*/test/**/*.test.ts', 'apps/desktop/test/**/*.test.ts'],
        },
      },
      './apps/web/vite.config.ts',
    ],
    coverage: {
      provider: 'v8',
      include: ['packages/core/src/**', 'packages/mcp/src/**', 'apps/web/src/**'],
      exclude: ['apps/web/src/main.tsx', 'packages/mcp/src/cli.ts'],
      thresholds: { lines: 80, functions: 80, branches: 75, statements: 80 },
    },
  },
});
