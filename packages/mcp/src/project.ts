import { basename, join, resolve } from 'node:path';
import { Memory, type MemoryOptions, emptyProject } from '@throughline/core';
import { JsonFileAdapter } from '@throughline/core/node';

export interface LocalProject {
  dir: string;
  file: string;
  adapter: JsonFileAdapter;
  memory: Memory;
}

/** One memory file per repo: `<project-dir>/.throughline/memory.json` (gap G6). */
export function openProject(projectDir: string, opts: MemoryOptions = {}): LocalProject {
  const dir = resolve(projectDir);
  const file = join(dir, '.throughline', 'memory.json');
  const adapter = new JsonFileAdapter({ file, init: () => emptyProject(basename(dir), { repoPath: dir }) });
  return { dir, file, adapter, memory: new Memory(adapter, opts) };
}
