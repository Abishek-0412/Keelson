import { describe, expect, it } from 'vitest';
import { InMemoryAdapter, Memory, emptyProject } from '../src/index.js';

const DAY = 24 * 60 * 60 * 1000;
const START = new Date('2026-12-01T09:00:00.000Z');

/** A memory whose clock the test moves forward. */
function setup(retentionDays: number | null = 10) {
  let now = START;
  const store = new InMemoryAdapter(emptyProject('Retention', { now }));
  const memory = new Memory(store, { now: () => now, retentionDays: retentionDays ?? undefined });
  const human = new Memory(store, { now: () => now });
  return {
    store,
    memory,
    human,
    advance: (days: number) => {
      now = new Date(now.getTime() + days * DAY);
    },
  };
}

describe('retention', () => {
  it('keeps everything when no retention period is set', async () => {
    const { memory, advance } = setup(null);
    await memory.remember('human', { title: 'Use Postgres', body: 'x' });
    advance(400);
    expect(await memory.expireInactive()).toBe(0);
    expect(await memory.listDecisions()).toHaveLength(1);
  });

  it('deletes decisions untouched for longer than the period, with their history, and logs it', async () => {
    const { memory, store, advance } = setup();
    const old = await memory.remember('human', { title: 'Old choice', body: 'x' });
    await memory.edit('human', { id: old.id, body: 'y' });
    advance(6);
    await memory.remember('human', { title: 'Recent choice', body: 'x' });
    advance(5);

    expect(await memory.expireInactive()).toBe(1);
    const data = await store.read();
    expect(data.decisions.map((d) => d.title)).toEqual(['Recent choice']);
    expect(data.revisions.some((r) => r.decisionId === old.id)).toBe(false);
    expect(data.events.some((e) => e.decisionId === old.id)).toBe(false);
    expect(data.events.at(-1)).toMatchObject({ type: 'expired', decisionId: null, detail: '1 inactive for 10 days: Old choice' });
    expect(await memory.expireInactive()).toBe(0);
  });

  it('treats a change as activity', async () => {
    const { memory, advance } = setup();
    const d = await memory.remember('human', { title: 'Cache with Redis', body: 'x' });
    advance(9);
    await memory.edit('human', { id: d.id, body: 'still true' });
    advance(9);
    expect(await memory.expireInactive()).toBe(0);
    advance(2);
    expect(await memory.expireInactive()).toBe(1);
  });

  it('treats being recalled or searched as activity', async () => {
    const { memory, advance } = setup();
    await memory.remember('human', { title: 'Tabs not spaces', body: 'formatting' });
    await memory.remember('human', { title: 'Deploy on Fridays', body: 'never' });
    advance(8);
    await memory.recall({ query: 'tabs' });
    advance(4);
    expect(await memory.expireInactive()).toBe(1);
    expect((await memory.listDecisions()).map((d) => d.title)).toEqual(['Tabs not spaces']);
    advance(8);
    await memory.searchMemory({ query: 'tabs' });
    advance(8);
    expect(await memory.expireInactive()).toBe(0);
  });

  it('does not track recall when retention is off', async () => {
    const { human, store } = setup();
    await human.remember('human', { title: 'Tabs not spaces', body: 'x' });
    await human.recall({ query: 'tabs' });
    expect((await store.read()).decisions[0]?.lastUsedAt).toBeNull();
  });

  it('keeps pinned decisions', async () => {
    const { memory, advance } = setup();
    const d = await memory.remember('human', { title: 'Core rule', body: 'x' });
    await memory.setPinned('human', d.id, true);
    advance(100);
    expect(await memory.expireInactive()).toBe(0);
  });

  it('clears links from the decisions and notes that remain', async () => {
    const { memory, store, advance } = setup();
    const old = await memory.remember('human', { title: 'REST everywhere', body: 'x' });
    const next = await memory.supersede('human', { oldId: old.id, title: 'GraphQL for the app', body: 'y' });
    await memory.saveNote('human', { section: 'stack', title: 'API', body: 'z', linkedDecisionIds: [old.id, next.id] });
    advance(11);
    await memory.edit('human', { id: next.id, relatedDecisionIds: [old.id] });

    expect(await memory.expireInactive()).toBe(1);
    const data = await store.read();
    expect(data.decisions[0]).toMatchObject({ id: next.id, predecessorId: null, relatedDecisionIds: [] });
    expect(data.architecture_notes[0]?.linkedDecisionIds).toEqual([next.id]);
  });
});
