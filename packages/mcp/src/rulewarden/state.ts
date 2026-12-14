import { execFile } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { promisify } from 'node:util';
import { type RuleView, listRules, parseConfig } from '@abishek-0412/rulewarden-config';
import { readConfig } from '@abishek-0412/rulewarden-config/node';

/** The line `rulewarden hook install` writes into the hook it creates. */
const HOOK_MARK = '# rulewarden pre-commit hook';

export interface RulesState {
  exists: boolean;
  version: string;
  rules: RuleView[];
  /** Set when rulewarden.yaml exists but cannot be read. */
  error?: string;
  hookInstalled: boolean;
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
  const [{ text, version }, hook] = await Promise.all([readConfig(dir), hookInstalled(dir)]);
  if (text === null) return { exists: false, version, rules: [], hookInstalled: hook };
  try {
    return { exists: true, version, rules: listRules(parseConfig(text)), hookInstalled: hook };
  } catch (e) {
    return { exists: true, version, rules: [], error: e instanceof Error ? e.message : String(e), hookInstalled: hook };
  }
}
