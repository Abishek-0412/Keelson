import type { IncomingMessage, ServerResponse } from 'node:http';
import { type Change, ConfigError, editConfig, parseConfig, starterConfig } from '@abishek-0412/rulewarden-config';
import { ConflictError, readConfig, writeConfig } from '@abishek-0412/rulewarden-config/node';
import { KeelsonError } from '@keelson/core';
import { jsonBody, sendJson } from '../http-util.js';
import { findRepos, repoDir } from './repos.js';
import { ENABLED_SINCE, installedVersion, olderThan } from './installed.js';
import { rulesState } from './state.js';

type Handler = (projectDir: string, req: IncomingMessage) => Promise<unknown>;

const query = (req: IncomingMessage, key: string) => new URL(req.url ?? '/', 'http://localhost').searchParams.get(key);

const CHANGE_KINDS = new Set(['toggle', 'add', 'update', 'remove', 'all-on']);

function changeFrom(body: Record<string, unknown>): Change {
  const change = body.change as { kind?: unknown } | undefined;
  if (typeof body.version !== 'string' || !change || !CHANGE_KINDS.has(String(change.kind))) {
    throw new KeelsonError('VALIDATION', 'Body must be { repo, version, change }');
  }
  return change as Change;
}

/** Refuses a file the repo's own, older rulewarden could not read, since its hook would then block every commit. */
async function assertReadable(dir: string, next: string): Promise<void> {
  const installed = await installedVersion(dir);
  if (!installed || !olderThan(installed, ENABLED_SINCE) || parseConfig(next).enabled.length === 0) return;
  throw new ConfigError(
    `This repo uses rulewarden ${installed}, which cannot read rules that are off by default. ` +
      'Update it first: run npm install --save-dev rulewarden@latest in the repo folder, then try again.',
  );
}

/** One handler per route. Each repo path is checked against the repos found in the project. */
const HANDLERS: Record<string, Handler> = {
  'GET /api/rulewarden/repos': async (projectDir) => ({ repos: await findRepos(projectDir) }),
  'GET /api/rulewarden/rules': async (projectDir, req) => rulesState(await repoDir(projectDir, query(req, 'repo'))),
  'POST /api/rulewarden/init': async (projectDir, req) => {
    const dir = await repoDir(projectDir, (await jsonBody(req)).repo);
    const { text, version } = await readConfig(dir);
    if (text === null) await writeConfig(dir, starterConfig(), version);
    return rulesState(dir);
  },
  'POST /api/rulewarden/change': async (projectDir, req) => {
    const body = await jsonBody(req);
    const dir = await repoDir(projectDir, body.repo);
    const change = changeFrom(body);
    const { text } = await readConfig(dir);
    if (text === null) throw new KeelsonError('VALIDATION', 'Set up Rulewarden in this repo first');
    const next = editConfig(text, change);
    await assertReadable(dir, next);
    await writeConfig(dir, next, body.version as string);
    return rulesState(dir);
  },
};

/** The Rulewarden page API on `keelson ui`, behind the same token and Host checks as the rest of /api. */
export function rulewardenRoutes(projectDir: string) {
  return async (route: string, req: IncomingMessage, res: ServerResponse): Promise<boolean> => {
    const handler = HANDLERS[route];
    if (!handler) return false;
    try {
      sendJson(res, 200, await handler(projectDir, req));
    } catch (e) {
      if (e instanceof ConflictError)
        sendJson(res, 409, {
          code: 'CONFLICT',
          message: 'rulewarden.yaml changed outside this page. It has been reloaded; make your change again.',
        });
      else if (e instanceof ConfigError) sendJson(res, 400, { code: 'VALIDATION', message: e.message });
      else throw e;
    }
    return true;
  };
}
