import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    projects: [
      {
        test: {
          name: 'core',
          environment: 'node',
          include: ['packages/*/test/**/*.test.ts'],
        },
      },
      './apps/web/vite.config.ts',
    ],
    coverage: {
      provider: 'v8',
      include: ['packages/core/src/**', 'apps/web/src/**'],
      exclude: ['apps/web/src/main.tsx'],
      thresholds: { lines: 80, functions: 80, branches: 75, statements: 80 },
    },
  },
});
