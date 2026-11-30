import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import { viteSingleFile } from 'vite-plugin-singlefile';

// One self-contained HTML file: MCP hosts load the view from a ui:// resource, with no other URLs to fetch.
export default defineConfig({
  root: fileURLToPath(new URL('.', import.meta.url)),
  plugins: [viteSingleFile()],
  build: { outDir: '../dist/app', emptyOutDir: true, rollupOptions: { input: 'index.html' } },
});
