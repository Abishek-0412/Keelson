import { localCaller } from './servers';

export type RuleType = 'path' | 'pattern' | 'import' | 'call' | 'filename' | 'pair' | 'metric' | 'dependency' | 'commit';
export type Severity = 'error' | 'warning';

/** A rule as rulewarden.yaml stores it: common fields plus the settings of its type. */
export interface Rule {
  id: string;
  type: RuleType;
  severity: Severity;
  enabled: boolean;
  applies_to: 'everyone' | 'agents';
  message?: string;
  description?: string;
  include?: string[];
  exclude?: string[];
  [setting: string]: unknown;
}

export interface RuleView {
  id: string;
  type: RuleType;
  severity: Severity;
  builtin: boolean;
  enabled: boolean;
  title: string;
  /** Built-in rules only, e.g. Security or Tests. */
  category?: string;
  description?: string;
  rule: Rule;
}

export interface Repo {
  path: string;
  name: string;
  hasConfig: boolean;
}

export interface RulesState {
  exists: boolean;
  version: string;
  rules: RuleView[];
  error?: string;
  hookInstalled: boolean;
  /** The rulewarden version installed in the repo, when it is installed there. */
  installedVersion?: string;
  /** True when that version is too old to read rules that are off by default. */
  updateNeeded?: boolean;
}

export type RuleInput = Partial<Rule> & { id: string; type: RuleType };

export type Change =
  | { kind: 'toggle'; id: string; enabled: boolean }
  | { kind: 'add'; rule: RuleInput }
  | { kind: 'update'; id: string; rule: RuleInput }
  | { kind: 'remove'; id: string }
  | { kind: 'all-on' };

export function rulewardenApi(token: string, fetchImpl?: typeof fetch) {
  const call = localCaller(token, fetchImpl);
  const post = <T>(path: string, body: unknown) => call<T>(path, { method: 'POST', body: JSON.stringify(body) });
  return {
    repos: async () => (await call<{ repos: Repo[] }>('/api/rulewarden/repos')).repos,
    rules: (repo: string) => call<RulesState>(`/api/rulewarden/rules?repo=${encodeURIComponent(repo)}`),
    init: (repo: string) => post<RulesState>('/api/rulewarden/init', { repo }),
    change: (repo: string, version: string, change: Change) => post<RulesState>('/api/rulewarden/change', { repo, version, change }),
  };
}

export type RulewardenClient = ReturnType<typeof rulewardenApi>;
