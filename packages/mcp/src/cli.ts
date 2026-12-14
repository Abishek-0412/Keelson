#!/usr/bin/env node
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { ProjectData } from '@throughline/core';
import { logError, logInfo } from './log.js';
import { openProject } from './project.js';
import { VERSION, createServer } from './server.js';
import { startSiteServer } from './site-server.js';
import { type ServersHome, defaultHome } from './servers/config.js';
import { resolveServer, runBridge, runStdio } from './servers/run.js';
import { applySkills, loadSkillsConfig, planSkills, saveSkillsConfig } from './servers/skills.js';
import { type Launcher, type SyncContext, applySync, pendingChanges, planSync } from './servers/sync.js';
import { startUiServer } from './ui-server.js';

const USAGE = `throughline-mcp ${VERSION}

Usage:
  throughline-mcp [--project-dir <dir>] [--retention-days <n>]
                                                         Run the MCP server on stdio; with a retention period,
                                                         decisions not changed or recalled for <n> days are
                                                         deleted (pinned ones are kept)
  throughline-mcp ui [--project-dir <dir>] [--port <n>]  Open the dashboard on 127.0.0.1 (default port 4317)
  throughline-mcp site [--port <n>]                      Run the public demo site and read-only /mcp locally (default port 8788)
  throughline-mcp sync [--yes] [--home <dir>]            Preview (or with --yes, write) the shared server list into
                                                         Claude Code, Codex and Cursor configs
  throughline-mcp skills [--yes] [--home <dir>]          Preview (or with --yes, link) shared skills into the
                                                         Claude Code, Codex and Cursor skills folders
  throughline-mcp skills add|remove <dir>                Add or remove a folder of skills (<dir>/<name>/SKILL.md)
  throughline-mcp run <name> [--home <dir>]              Start one server from the list (agents call this; fills in secrets)

Memory lives in <dir>/.throughline/memory.json (default dir: the current folder).
The shared server list lives in ~/.throughline/servers.json (or --home / THROUGHLINE_HOME); secrets in secrets.env next to it.
Skill folders are listed in skills.json in the same place.`;

/** Finds a bundled file: next to dist/ when packed, or in the repo when run from a clone. */
function findFile(packed: string, inRepo: string): string | null {
  for (const rel of [packed, inRepo]) {
    const path = fileURLToPath(new URL(rel, import.meta.url));
    if (existsSync(path)) return path;
  }
  return null;
}

const CLI_PATH = fileURLToPath(import.meta.url);

/** Agents start servers with this node binary and this script, so no global install is needed. */
function syncContext(home: ServersHome, custom: boolean): SyncContext {
  const launcher: Launcher = { command: process.execPath, args: [CLI_PATH, ...(custom ? ['--home', home.dir] : [])] };
  return { home, launcher };
}

async function sync(ctx: SyncContext, write: boolean): Promise<void> {
  const plan = await planSync(ctx);
  const out: string[] = [];
  const versions: Record<string, string> = {};
  for (const a of plan.agents) {
    if (a.status !== 'ready') {
      out.push(`${a.label}: ${a.status === 'not-installed' ? 'not found, skipped' : a.message}`);
      continue;
    }
    const pending = pendingChanges(a);
    out.push(`${a.label} (${a.file}): ${pending ? `${pending} change(s)` : 'in sync'}`);
    for (const c of a.changes) if (c.action !== 'keep') out.push(`  ${c.action.padEnd(8)} ${c.name}`);
    if (pending) versions[a.id] = a.version;
  }
  process.stdout.write(`${out.join('\n')}\n`);
  if (!write) {
    if (Object.keys(versions).length) process.stdout.write('\nNothing written. Run again with --yes to apply.\n');
    return;
  }
  for (const r of await applySync(ctx, { configVersion: plan.configVersion, versions })) {
    process.stdout.write(`Wrote ${r.label}${r.backup ? ` (backup: ${r.backup})` : ''}\n`);
  }
  process.stdout.write('Restart your agents to load the changes.\n');
}

async function skills(ctx: SyncContext, args: string[], write: boolean): Promise<void> {
  const [action, dir] = args;
  if (action === 'add' || action === 'remove') {
    if (!dir) throw new Error(`Usage: throughline-mcp skills ${action} <dir>`);
    const path = resolve(dir);
    const { config, version } = await loadSkillsConfig(ctx.home);
    const has = config.sources.includes(path);
    if (action === 'add' && has) return void process.stdout.write(`Already listed: ${path}\n`);
    if (action === 'remove' && !has) return void process.stdout.write(`Not listed: ${path}\n`);
    const sources = action === 'add' ? [...config.sources, path] : config.sources.filter((s) => s !== path);
    await saveSkillsConfig(ctx.home, { ...config, sources }, version);
    process.stdout.write(
      `${action === 'add' ? 'Added' : 'Removed'} ${path}. Run \`throughline-mcp skills --yes\` to update your agents.\n`,
    );
    return;
  }
  if (action !== undefined) throw new Error('Usage: throughline-mcp skills [add|remove <dir>] [--yes]');

  const plan = await planSkills(ctx);
  const out = [
    `${plan.skills.length} skill(s) found${plan.skills.length || plan.skipped.length ? '' : '. Add a folder with `throughline-mcp skills add <dir>`.'}`,
  ];
  for (const s of plan.skipped) out.push(`  skipped  ${s.name ? `${s.source}/${s.name}` : s.source}: ${s.reason}`);
  const versions: Record<string, string> = {};
  for (const a of plan.agents) {
    if (a.status !== 'ready') {
      out.push(`${a.label}: ${a.status === 'not-installed' ? 'not found, skipped' : a.message}`);
      continue;
    }
    const pending = pendingChanges(a);
    out.push(`${a.label} (${a.file}): ${pending ? `${pending} change(s)` : 'in sync'}`);
    for (const c of a.changes)
      if (c.action !== 'keep')
        out.push(`  ${c.action.padEnd(8)} ${c.name}${c.action === 'conflict' ? ' (already there, left alone)' : ''}`);
    if (pending) versions[a.id] = a.version;
  }
  process.stdout.write(`${out.join('\n')}\n`);
  if (!write) {
    if (Object.keys(versions).length) process.stdout.write('\nNothing changed. Run again with --yes to apply.\n');
    return;
  }
  for (const r of await applySkills(ctx, { configVersion: plan.configVersion, versions })) {
    process.stdout.write(`Updated ${r.label}: ${r.written} link(s)\n`);
  }
  process.stdout.write('Start a new agent session to pick up the skills.\n');
}

const webDir = () => findFile('../web/index.html', '../../../apps/web/dist/index.html')?.replace(/index\.html$/, '') ?? null;

/** Days of inactivity before a decision is deleted; unset keeps everything. */
function parseRetention(value: string | undefined): number | undefined {
  if (value === undefined || value === '') return undefined;
  const days = Number(value);
  if (!Number.isInteger(days) || days < 1 || days > 3650) throw new Error('--retention-days must be a whole number from 1 to 3650');
  return days;
}

const HOUR_MS = 60 * 60 * 1000;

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
      'retention-days': { type: 'string', default: process.env.THROUGHLINE_RETENTION_DAYS },
      home: { type: 'string' },
      yes: { type: 'boolean', short: 'y' },
      help: { type: 'boolean', short: 'h' },
      version: { type: 'boolean', short: 'v' },
    },
  });
  if (values.help) return void process.stdout.write(`${USAGE}\n`);
  if (values.version) return void process.stdout.write(`${VERSION}\n`);

  const command = positionals[0] ?? 'serve';
  const home = values.home ? { ...defaultHome(), dir: values.home } : defaultHome();
  const servers = syncContext(home, values.home !== undefined);

  if (command === 'sync') return sync(servers, values.yes === true);
  if (command === 'skills') return skills(servers, positionals.slice(1), values.yes === true);

  if (command === 'run') {
    const name = positionals[1];
    if (!name) throw new Error('Usage: throughline-mcp run <name>');
    const resolved = await resolveServer(home, name);
    if (resolved.spec.transport === 'stdio') process.exitCode = await runStdio(resolved);
    else await runBridge(resolved, { stdin: process.stdin, stdout: process.stdout });
    return;
  }

  const retentionDays = parseRetention(values['retention-days']);
  const project = openProject(values['project-dir'], { retentionDays });

  if (command === 'serve') {
    const server = createServer(project.memory);
    await server.connect(new StdioServerTransport());
    logInfo(`MCP server ready; memory file ${project.file}`);
    if (retentionDays !== undefined) {
      const expire = () =>
        project.memory.expireInactive().then(
          (n) => n > 0 && logInfo(`Deleted ${n} decision(s) inactive for ${retentionDays} days`),
          (e: unknown) => logError('retention', e),
        );
      await expire();
      setInterval(expire, HOUR_MS).unref();
    }
    return;
  }

  if (command === 'ui') {
    const dir = webDir();
    if (!dir) throw new Error('Dashboard build not found. Run `npm run build` in the Throughline repo first.');
    const port = parsePort(values.port ?? '4317');
    const ui = await startUiServer({ adapter: project.adapter, webDir: dir, port, servers }).catch(portHint(port));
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
