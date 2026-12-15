import { execFile } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { promisify } from 'node:util';
import { type RuleView, listRules, parseConfig } from '@abishek-0412/rulewarden-config';
import { readConfig } from '@abishek-0412/rulewarden-config/node';
import { ENABLED_SINCE, installedVersion, olderThan } from './installed.js';

/** The line `rulewarden hook install` writes into the hook it creates. */
const HOOK_MARK = '# rulewarden pre-commit hook';

export interface RulesState {
  exists: boolean;
  version: string;
  rules: RuleView[];
  /** Set when rulewarden.yaml exists but cannot be read. */
  error?: string;
  hookInstalled: boolean;
  /** The rulewarden version installed in the repo, when it is installed there. */
  installedVersion?: string;
  /** True when that version is too old to read rules that are off by default. */
  updateNeeded?: boolean;
}

/** Whether the repo's pre-commit hook (honouring core.hooksPath) is Rulewarden's. */
async function hookInstalled(dir: string): Promise<boolean> {
  try {
    const { stdout } = await promisify(execFile)('git', ['rev-parse', '--git-path', 'hooks'], { cwd: dir, encoding: 'utf8' });
    return (await readFile(join(resolve(dir, stdout.trim()), 'pre-commit'), 'utf8')).includes(HOOK_MARK);
  } catch {
    return false;
  }
}

/** Everything the Rulewarden page shows for one repo. */
export async function rulesState(dir: string): Promise<RulesState> {
  const [{ text, version }, hook, installed] = await Promise.all([readConfig(dir), hookInstalled(dir), installedVersion(dir)]);
  const base = {
    version,
    hookInstalled: hook,
    ...(installed && { installedVersion: installed, updateNeeded: olderThan(installed, ENABLED_SINCE) }),
  };
  if (text === null) return { ...base, exists: false, rules: [] };
  try {
    return { ...base, exists: true, rules: listRules(parseConfig(text)) };
  } catch (e) {
    return { ...base, exists: true, rules: [], error: e instanceof Error ? e.message : String(e) };
  }
}
