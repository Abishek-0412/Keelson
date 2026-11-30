import { defineConfig } from 'vitest/config';

/** Real-browser smoke tests. Needs `npm run build` and Chrome (CHROME_PATH, default /usr/bin/google-chrome). */
export default defineConfig({
  test: {
    name: 'e2e',
    environment: 'node',
    include: ['e2e/**/*.e2e.ts'],
    testTimeout: 30_000,
    hookTimeout: 30_000,
    fileParallelism: false,
  },
});
