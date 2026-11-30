#!/usr/bin/env node
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { ProjectData } from '@throughline/core';
import { logError, logInfo } from './log.js';
import { openProject } from './project.js';
import { VERSION, createServer } from './server.js';
import { startSiteServer } from './site-server.js';
import { startUiServer } from './ui-server.js';

const USAGE = `throughline-mcp ${VERSION}

Usage:
  throughline-mcp [--project-dir <dir>]                  Run the MCP server on stdio
  throughline-mcp ui [--project-dir <dir>] [--port <n>]  Open the dashboard on 127.0.0.1 (default port 4317)
  throughline-mcp site [--port <n>]                      Run the public demo site and read-only /mcp locally (default port 8788)

Memory lives in <dir>/.throughline/memory.json (default dir: the current folder).`;

/** Finds a bundled file: next to dist/ when packed, or in the repo when run from a clone. */
function findFile(packed: string, inRepo: string): string | null {
  for (const rel of [packed, inRepo]) {
    const path = fileURLToPath(new URL(rel, import.meta.url));
    if (existsSync(path)) return path;
  }
  return null;
}

const webDir = () => findFile('../web/index.html', '../../../apps/web/dist/index.html')?.replace(/index\.html$/, '') ?? null;

function parsePort(value: string): number {
  const port = Number(value);
  if (!Number.isInteger(port) || port < 0 || port > 65535) throw new Error('--port must be a number from 0 to 65535');
  return port;
}

/** Turns "address in use" into an actionable message. */
const portHint = (port: number) => (e: NodeJS.ErrnoException) => {
  throw e.code === 'EADDRINUSE' ? new Error(`Port ${port} is in use. Pick another with --port <n>.`) : e;
};

async function main(): Promise<void> {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      'project-dir': { type: 'string', default: process.env.THROUGHLINE_PROJECT_DIR ?? process.cwd() },
      port: { type: 'string' },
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
    const dir = webDir();
    if (!dir) throw new Error('Dashboard build not found. Run `npm run build` in the Throughline repo first.');
    const port = parsePort(values.port ?? '4317');
    const ui = await startUiServer({ adapter: project.adapter, webDir: dir, port }).catch(portHint(port));
    process.stdout.write(`Throughline dashboard: ${ui.url}\nMemory file: ${project.file}\nPress Ctrl+C to stop.\n`);
    process.once('SIGINT', () => void ui.close().then(() => process.exit(0)));
    return;
  }

  if (command === 'site') {
    const dir = webDir();
    const seedFile = findFile('../demo/harbor-api.json', '../../../fixtures/harbor-api.json');
    if (!dir || !seedFile) throw new Error('Site build or demo data not found. Run `npm run build` in the Throughline repo first.');
    const port = parsePort(values.port ?? '8788');
    const seed = ProjectData.parse(JSON.parse(await readFile(seedFile, 'utf8')));
    const site = await startSiteServer({ webDir: dir, seed, port }).catch(portHint(port));
    process.stdout.write(`Throughline site: ${site.url}\nRead-only MCP endpoint: ${site.url}mcp\nPress Ctrl+C to stop.\n`);
    process.once('SIGINT', () => void site.close().then(() => process.exit(0)));
    return;
  }

  process.stderr.write(`Unknown command "${command}".\n\n${USAGE}\n`);
  process.exitCode = 2;
}

main().catch((e: unknown) => {
  logError('fatal', e);
  process.exitCode = 1;
});
