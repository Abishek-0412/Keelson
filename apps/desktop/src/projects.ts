import { isAbsolute, resolve } from 'node:path';

export const MAX_RECENT = 10;

/** The recent-projects file: a JSON list of absolute folders, newest first. Anything else reads as empty. */
export function parseRecent(text: string | null): string[] {
  let list: unknown;
  try {
    list = JSON.parse(text ?? '[]');
  } catch {
    return [];
  }
  if (!Array.isArray(list)) return [];
  const dirs = list.filter((d): d is string => typeof d === 'string' && isAbsolute(d));
  return [...new Set(dirs)].slice(0, MAX_RECENT);
}

export const addRecent = (list: string[], dir: string): string[] => [dir, ...list.filter((d) => d !== dir)].slice(0, MAX_RECENT);

/**
 * The project folder given on the command line (`keelson ~/code/app`), if any.
 * `argv[0]` is the executable; flags are skipped, and so is `appPath` (an unpackaged run is `electron <app> <folder>`).
 */
export function projectArg(argv: string[], cwd: string, appPath?: string): string | undefined {
  const dirs = argv
    .slice(1)
    .filter((a) => !a.startsWith('-'))
    .map((a) => resolve(cwd, a));
  return dirs.find((d) => appPath === undefined || d !== resolve(appPath));
}
