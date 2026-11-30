import { newId } from './ids.js';
import { type ProjectData, SCHEMA_VERSION } from './schemas.js';

export function slugify(name: string): string {
  const s = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);
  return s || 'project';
}

/** An empty project, used the first time a memory file is created. */
export function emptyProject(name: string, opts: { description?: string; repoPath?: string; now?: Date } = {}): ProjectData {
  const at = (opts.now ?? new Date()).toISOString();
  return {
    schemaVersion: SCHEMA_VERSION,
    project: {
      id: newId('prj'),
      name: name.trim().slice(0, 100) || 'Untitled project',
      slug: slugify(name),
      description: opts.description ?? '',
      ...(opts.repoPath ? { repoPath: opts.repoPath } : {}),
      createdAt: at,
      updatedAt: at,
    },
    decisions: [],
    revisions: [],
    architecture_notes: [],
    events: [],
  };
}
