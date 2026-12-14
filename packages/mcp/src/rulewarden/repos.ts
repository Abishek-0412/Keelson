import { readdir, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { CONFIG_FILE } from '@abishek-0412/rulewarden-config';
import { KeelsonError } from '@keelson/core';

export interface RepoInfo {
  /** Relative to the project folder; `.` is the project folder itself. */
  path: string;
  name: string;
  hasConfig: boolean;
}

const MAX_REPOS = 100;
const exists = (path: string) =>
  stat(path).then(
    () => true,
    () => false,
  );

/** The project folder if it is a git repo, and the git repos directly inside it (a workspace of repos). */
export async function findRepos(projectDir: string): Promise<RepoInfo[]> {
  const children = await readdir(projectDir, { withFileTypes: true }).catch(() => []);
  const candidates = [
    { path: '.', dir: projectDir },
    ...children
      .filter((d) => d.isDirectory() && !d.name.startsWith('.') && d.name !== 'node_modules')
      .map((d) => ({ path: d.name, dir: join(projectDir, d.name) })),
  ];
  const found = await Promise.all(
    candidates.map(async ({ path, dir }) =>
      (await exists(join(dir, '.git')))
        ? { path, name: path === '.' ? 'This project' : path, hasConfig: await exists(join(dir, CONFIG_FILE)) }
        : null,
    ),
  );
  return found.filter((r): r is RepoInfo => r !== null).slice(0, MAX_REPOS);
}

/** The folder of a repo the page asked for; only repos that findRepos lists are allowed. */
export async function repoDir(projectDir: string, path: unknown): Promise<string> {
  const repos = await findRepos(projectDir);
  if (typeof path !== 'string' || !repos.some((r) => r.path === path)) throw new KeelsonError('VALIDATION', 'Unknown repo');
  return join(projectDir, path);
}
