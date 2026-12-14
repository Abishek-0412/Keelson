import { describe, expect, it } from 'vitest';
import { MAX_RECENT, addRecent, parseRecent, projectArg } from '../src/projects.js';

describe('recent projects', () => {
  it('reads only absolute folders, without repeats, and ignores a broken file', () => {
    expect(parseRecent('["/a", "rel", 3, "/b", "/a"]')).toEqual(['/a', '/b']);
    expect(parseRecent('not json')).toEqual([]);
    expect(parseRecent('{"a":1}')).toEqual([]);
    expect(parseRecent(null)).toEqual([]);
  });

  it('puts the opened folder first and keeps at most ten', () => {
    expect(addRecent(['/a', '/b'], '/b')).toEqual(['/b', '/a']);
    const many = Array.from({ length: MAX_RECENT }, (_, i) => `/p${i}`);
    expect(addRecent(many, '/new')).toHaveLength(MAX_RECENT);
    expect(addRecent(many, '/new')[0]).toBe('/new');
  });
});

describe('project folder on the command line', () => {
  it('takes the first folder after the executable, skipping flags and the app folder, relative to where it was started', () => {
    expect(projectArg(['/opt/keelson', '--no-sandbox', 'code/app'], '/home/me')).toBe('/home/me/code/app');
    expect(projectArg(['electron', '--inspect=0', '/repo/apps/desktop/', '/srv/repo'], '/x', '/repo/apps/desktop')).toBe('/srv/repo');
    expect(projectArg(['electron', '.'], '/repo/apps/desktop', '/repo/apps/desktop')).toBeUndefined();
    expect(projectArg(['/opt/keelson'], '/x')).toBeUndefined();
  });
});
