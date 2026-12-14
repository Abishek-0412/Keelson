/**
 * Client for the Skills page API on `throughline ui` (see
 * packages/mcp/src/servers/skills.ts). The server validates every write.
 */
import { type AgentId, type AgentPlan, ServersApiError } from './servers';

export interface SkillsConfig {
  version: 1;
  sources: string[];
  agents: AgentId[];
}

export interface Skill {
  name: string;
  source: string;
  path: string;
  description?: string;
}

export interface SkippedSkill {
  name: string;
  source: string;
  reason: string;
}

export interface LoadedSkills {
  version: string;
  config: SkillsConfig;
  file: string;
  skills: Skill[];
  skipped: SkippedSkill[];
}

export interface SkillsPlan {
  configVersion: string;
  skills: Skill[];
  skipped: SkippedSkill[];
  agents: AgentPlan[];
}

export function skillsApi(token: string, fetchImpl: typeof fetch = (...a) => fetch(...a)) {
  async function call<T>(path: string, init: RequestInit = {}): Promise<T> {
    let res: Response;
    try {
      res = await fetchImpl(path, { ...init, headers: { 'x-throughline-token': token, 'content-type': 'application/json' } });
    } catch {
      throw new ServersApiError('Cannot reach throughline ui. Is it still running?', false);
    }
    const body = (await res.json().catch(() => ({}))) as { message?: string };
    if (!res.ok) throw new ServersApiError(body.message ?? `Request failed (${res.status})`, res.status === 409);
    return body as T;
  }
  return {
    load: () => call<LoadedSkills>('/api/skills'),
    save: async (version: string, config: SkillsConfig) =>
      (await call<{ version: string }>('/api/skills', { method: 'PUT', body: JSON.stringify({ version, config }) })).version,
    plan: () => call<SkillsPlan>('/api/skills/sync'),
    apply: async (configVersion: string, versions: Partial<Record<AgentId, string>>) =>
      (
        await call<{ results: Array<{ id: AgentId; label: string; written: number }> }>('/api/skills/sync', {
          method: 'POST',
          body: JSON.stringify({ configVersion, versions }),
        })
      ).results,
  };
}
export type SkillsClient = ReturnType<typeof skillsApi>;
