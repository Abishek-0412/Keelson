import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { InMemoryAdapter, Memory, type ProjectData, emptyProject } from '../src/index.js';

export const SEED_PATH = fileURLToPath(new URL('../../../fixtures/harbor-api.json', import.meta.url));

export const NOW = new Date('2026-11-30T12:00:00.000Z');

export function seedData(): ProjectData {
  return JSON.parse(readFileSync(SEED_PATH, 'utf8')) as ProjectData;
}

export function seededMemory(now: Date = NOW) {
  const store = new InMemoryAdapter(seedData());
  return { store, memory: new Memory(store, { now: () => now }) };
}

export function emptyMemory(now: Date = NOW) {
  const store = new InMemoryAdapter(emptyProject('Test project', { now }));
  return { store, memory: new Memory(store, { now: () => now }) };
}

/** Assembled at runtime so the repo itself never contains a literal secret. */
export const FAKE = {
  awsKey: ['AKIA', 'IOSFODNN7', 'EXAMPLE'].join(''),
  githubToken: ['ghp', '_', 'a'.repeat(36)].join(''),
  pem: ['-----BEGIN', ' RSA PRIVATE KEY-----'].join(''),
  stripe: ['sk', '_live_', '4eC39HqLyjWDarjtT1zdp7dc'].join(''),
};
