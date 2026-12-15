import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

/** The first Rulewarden that reads `enabled` (built-in rules that are off by default). */
export const ENABLED_SINCE = '0.2.0';

/** The rulewarden version installed in the repo, which is what its git hook runs; undefined when not installed there. */
export async function installedVersion(dir: string): Promise<string | undefined> {
  try {
    const { version } = JSON.parse(await readFile(join(dir, 'node_modules', 'rulewarden', 'package.json'), 'utf8'));
    return typeof version === 'string' ? version : undefined;
  } catch {
    return undefined;
  }
}

/** Whether `version` is older than `min`, comparing major.minor.patch. */
export function olderThan(version: string, min: string): boolean {
  const [a, b] = [version, min].map((v) => v.split(/[.-]/).slice(0, 3).map(Number));
  for (let i = 0; i < 3; i++) if ((a?.[i] ?? 0) !== (b?.[i] ?? 0)) return (a?.[i] ?? 0) < (b?.[i] ?? 0);
  return false;
}
