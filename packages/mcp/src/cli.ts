#!/usr/bin/env node
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { logError, logInfo } from './log.js';
import { openProject } from './project.js';
import { VERSION, createServer } from './server.js';
import { startUiServer } from './ui-server.js';

const USAGE = `throughline-mcp ${VERSION}

Usage:
  throughline-mcp [--project-dir <dir>]              Run the MCP server on stdio
  throughline-mcp ui [--project-dir <dir>] [--port <n>]   Open the dashboard on 127.0.0.1

Memory lives in <dir>/.throughline/memory.json (default dir: the current folder).`;

/** The built dashboard: bundled next to dist/ when packed, or the repo's apps/web/dist in a clone. */
function findWebDir(): string | null {
  const candidates = [new URL('../web/', import.meta.url), new URL('../../../apps/web/dist/', import.meta.url)];
  for (const c of candidates) {
    const dir = fileURLToPath(c);
    if (existsSync(`${dir}index.html`)) return dir;
  }
  return null;
}

async function main(): Promise<void> {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      'project-dir': { type: 'string', default: process.env.THROUGHLINE_PROJECT_DIR ?? process.cwd() },
      port: { type: 'string', default: '4317' },
      help: { type: 'boolean', short: 'h' },
      version: { type: 'boolean', short: 'v' },
    },
  });
  if (values.help) return void process.stdout.write(`${USAGE}\n`);
  if (values.version) return void process.stdout.write(`${VERSION}\n`);

  const project = openProject(values['project-dir']);
  const command = positionals[0] ?? 'serve';

  if (command === 'serve') {
    const server = createServer(project.memory);
    await server.connect(new StdioServerTransport());
    logInfo(`MCP server ready; memory file ${project.file}`);
    return;
  }

  if (command === 'ui') {
    const webDir = findWebDir();
    if (!webDir) throw new Error('Dashboard build not found. Run `npm run build` in the Throughline repo first.');
    const port = Number(values.port);
    if (!Number.isInteger(port) || port < 0 || port > 65535) throw new Error('--port must be a number from 0 to 65535');
    const ui = await startUiServer({ adapter: project.adapter, webDir, port }).catch((e: NodeJS.ErrnoException) => {
      throw e.code === 'EADDRINUSE' ? new Error(`Port ${port} is in use. Pick another with --port <n>.`) : e;
    });
    process.stdout.write(`Throughline dashboard: ${ui.url}\nMemory file: ${project.file}\nPress Ctrl+C to stop.\n`);
    process.once('SIGINT', () => void ui.close().then(() => process.exit(0)));
    return;
  }

  process.stderr.write(`Unknown command "${command}".\n\n${USAGE}\n`);
  process.exitCode = 2;
}

main().catch((e: unknown) => {
  logError('fatal', e);
  process.exitCode = 1;
});
