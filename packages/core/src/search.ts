import type { Decision } from './schemas.js';

const DAY_MS = 86_400_000;

export function tokenize(query: string): string[] {
  const terms = query
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);
  return [...new Set(terms)];
}

/** Number of distinct query terms found (case-insensitive substring) in the haystack. */
export function termsHit(terms: string[], haystack: string): number {
  const h = haystack.toLowerCase();
  return terms.filter((t) => h.includes(t)).length;
}

/** 9 when updated today, down by 1 every 10 days, 0 at 90 days or older. */
export function recency(updatedAt: string, now: Date): number {
  const days = Math.max(0, Math.floor((now.getTime() - Date.parse(updatedAt)) / DAY_MS));
  return days >= 90 ? 0 : 9 - Math.floor(days / 10);
}

/** score = 1000·pinned + 100·accepted + 10·termsHit + recency (build spec: "Recall ranking"). */
export function score(d: Pick<Decision, 'pinned' | 'status' | 'updatedAt'>, hits: number, now: Date): number {
  return (d.pinned ? 1000 : 0) + (d.status === 'accepted' ? 100 : 0) + 10 * hits + recency(d.updatedAt, now);
}

const SNIPPET_CHARS = 160;

/** A short plain-text window around the first matching term. Callers escape it before rendering. */
export function snippet(body: string, terms: string[]): string {
  const flat = body.replace(/\s+/g, ' ').trim();
  if (flat.length <= SNIPPET_CHARS) return flat;
  const lower = flat.toLowerCase();
  const positions = terms.map((t) => lower.indexOf(t)).filter((i) => i >= 0);
  const hit = positions.length ? Math.min(...positions) : 0;
  const start = Math.max(0, Math.min(hit - 40, flat.length - SNIPPET_CHARS));
  const end = start + SNIPPET_CHARS;
  return `${start > 0 ? '…' : ''}${flat.slice(start, end).trim()}${end < flat.length ? '…' : ''}`;
}
