import { describe, expect, it } from 'vitest';
import { recency, score, snippet, termsHit, tokenize } from '../src/index.js';
import { NOW } from './helpers.js';

const daysAgo = (n: number) => new Date(NOW.getTime() - n * 86_400_000).toISOString();

describe('tokenize and termsHit', () => {
  it('lowercases, splits on punctuation and de-duplicates', () => {
    expect(tokenize('Auth, AUTH and JWT-tokens')).toEqual(['auth', 'and', 'jwt', 'tokens']);
    expect(tokenize('   ')).toEqual([]);
  });

  it('counts distinct terms found, case-insensitively', () => {
    expect(termsHit(['jwt', 'session', 'redis'], 'Use JWT, not server Sessions')).toBe(2);
  });
});

describe('recency', () => {
  it.each([
    [0, 9],
    [9, 9],
    [10, 8],
    [89, 1],
    [90, 0],
    [400, 0],
  ])('%i days old scores %i', (days, expected) => {
    expect(recency(daysAgo(days), NOW)).toBe(expected);
  });

  it('treats future timestamps as today', () => {
    expect(recency(daysAgo(-3), NOW)).toBe(9);
  });
});

describe('score', () => {
  const today = daysAgo(0);

  it('follows 1000·pinned + 100·accepted + 10·termsHit + recency', () => {
    expect(score({ pinned: true, status: 'accepted', updatedAt: today }, 2, NOW)).toBe(1000 + 100 + 20 + 9);
    expect(score({ pinned: false, status: 'proposed', updatedAt: daysAgo(100) }, 1, NOW)).toBe(10);
  });

  it('ranks pinned above accepted above more term hits', () => {
    const pinnedProposed = score({ pinned: true, status: 'proposed', updatedAt: daysAgo(200) }, 0, NOW);
    const accepted = score({ pinned: false, status: 'accepted', updatedAt: today }, 5, NOW);
    const proposedManyHits = score({ pinned: false, status: 'proposed', updatedAt: today }, 9, NOW);
    expect(pinnedProposed).toBeGreaterThan(accepted);
    expect(accepted).toBeGreaterThan(proposedManyHits);
  });
});

describe('snippet', () => {
  it('returns short bodies whole, with whitespace collapsed', () => {
    expect(snippet('a\n\n b', [])).toBe('a b');
  });

  it('windows long bodies around the first hit with ellipses', () => {
    const body = `${'filler '.repeat(60)}the JWT decision ${'tail '.repeat(60)}`;
    const s = snippet(body, ['jwt']);
    expect(s).toContain('JWT');
    expect(s.startsWith('…')).toBe(true);
    expect(s.endsWith('…')).toBe(true);
    expect(s.length).toBeLessThanOrEqual(162);
  });

  it('starts at the beginning when no term matches', () => {
    const body = 'start '.repeat(50);
    expect(snippet(body, ['zzz']).startsWith('start')).toBe(true);
  });
});
