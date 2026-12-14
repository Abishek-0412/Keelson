import type { IncomingMessage, ServerResponse } from 'node:http';
import { sep } from 'node:path';
import { KeelsonError } from '@keelson/core';
import { readBody, sendJson } from '../http-util.js';
import { AGENT_IDS, ConflictError, PRESETS, configFile, loadConfig, loadSecrets, saveConfig, saveSecrets } from './config.js';
import { applySkills, discoverSkills, loadSkillsConfig, planSkills, saveSkillsConfig, skillsFile } from './skills.js';
import { type SyncContext, applySync, planSync } from './sync.js';

const MAX_BODY = 512 * 1024;

async function jsonBody(req: IncomingMessage): Promise<Record<string, unknown>> {
  if (!String(req.headers['content-type'] ?? '').startsWith('application/json')) {
    throw new KeelsonError('VALIDATION', 'Send application/json');
  }
  try {
    const body = JSON.parse(await readBody(req, MAX_BODY)) as unknown;
    if (typeof body === 'object' && body !== null && !Array.isArray(body)) return body as Record<string, unknown>;
  } catch {
    // fall through
  }
  throw new KeelsonError('VALIDATION', 'Body must be a JSON object');
}

/** `{ configVersion, versions: { agent: version } }` from a sync request body. */
function syncRequest(body: Record<string, unknown>): { configVersion: string; versions: Record<string, string> } {
  const versions = body.versions as Record<string, unknown> | undefined;
  const valid =
    typeof body.configVersion === 'string' &&
    typeof versions === 'object' &&
    versions !== null &&
    Object.entries(versions).every(([k, v]) => (AGENT_IDS as readonly string[]).includes(k) && typeof v === 'string');
  if (!valid) throw new KeelsonError('VALIDATION', 'Body must be { configVersion, versions: { agent: version } }');
  return { configVersion: body.configVersion as string, versions: versions as Record<string, string> };
}

/** Names (never values) defined in secrets.env, or why it could not be read. */
async function secretNames(ctx: SyncContext): Promise<{ names: string[]; error?: string }> {
  try {
    return { names: [...(await loadSecrets(ctx.home)).keys()].sort() };
  } catch (e) {
    return { names: [], error: e instanceof Error ? e.message : 'Cannot read secrets.env' };
  }
}

/** `~/.claude.json` reads better than the full path, and does not show the account name on screen. */
const tidy = (home: string) => (file: string) => (file.startsWith(home + sep) ? `~${file.slice(home.length)}` : file);

/**
 * The Servers page API on `keelson ui` (behind the same token and Host
 * checks as the rest of /api). Returns false for paths it does not own.
 */
export function serversRoutes(ctx: SyncContext) {
  const short = tidy(ctx.home.userHome);
  return async (route: string, req: IncomingMessage, res: ServerResponse): Promise<boolean> => {
    try {
      if (route === 'GET /api/servers') {
        const [{ config, version }, secrets] = await Promise.all([loadConfig(ctx.home), secretNames(ctx)]);
        sendJson(res, 200, {
          version,
          config,
          file: short(configFile(ctx.home)),
          secrets: secrets.names,
          ...(secrets.error ? { secretsError: secrets.error } : {}),
          presets: PRESETS,
        });
        return true;
      }
      if (route === 'PUT /api/servers') {
        const body = await jsonBody(req);
        if (typeof body.version !== 'string') throw new KeelsonError('VALIDATION', 'Body must be { version, config }');
        sendJson(res, 200, { version: await saveConfig(ctx.home, body.config, body.version) });
        return true;
      }
      if (route === 'PUT /api/secrets') {
        // Write-only: values go into secrets.env and are never sent back.
        const body = await jsonBody(req);
        if (typeof body.values !== 'object' || body.values === null || Array.isArray(body.values)) {
          throw new KeelsonError('VALIDATION', 'Body must be { values: { NAME: value } }');
        }
        sendJson(res, 200, { names: await saveSecrets(ctx.home, body.values as Record<string, string>) });
        return true;
      }
      if (route === 'GET /api/sync') {
        const plan = await planSync(ctx);
        sendJson(res, 200, { ...plan, agents: plan.agents.map((a) => ({ ...a, file: short(a.file) })) });
        return true;
      }
      if (route === 'POST /api/sync') {
        const results = await applySync(ctx, syncRequest(await jsonBody(req)));
        sendJson(res, 200, { results: results.map((r) => ({ ...r, backup: r.backup && short(r.backup) })) });
        return true;
      }
      if (route === 'GET /api/skills') {
        const { config, version } = await loadSkillsConfig(ctx.home);
        sendJson(res, 200, { version, config, file: short(skillsFile(ctx.home)), ...(await discoverSkills(config)) });
        return true;
      }
      if (route === 'PUT /api/skills') {
        const body = await jsonBody(req);
        if (typeof body.version !== 'string') throw new KeelsonError('VALIDATION', 'Body must be { version, config }');
        sendJson(res, 200, { version: await saveSkillsConfig(ctx.home, body.config, body.version) });
        return true;
      }
      if (route === 'GET /api/skills/sync') {
        const plan = await planSkills(ctx);
        sendJson(res, 200, { ...plan, agents: plan.agents.map((a) => ({ ...a, file: short(a.file) })) });
        return true;
      }
      if (route === 'POST /api/skills/sync') {
        const body = await jsonBody(req);
        const { configVersion, versions } = syncRequest(body);
        sendJson(res, 200, { results: await applySkills(ctx, { configVersion, versions }) });
        return true;
      }
      return false;
    } catch (e) {
      if (!(e instanceof ConflictError)) throw e;
      sendJson(res, 409, { code: 'CONFLICT', message: e.message });
      return true;
    }
  };
}
