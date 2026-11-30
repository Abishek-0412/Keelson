/** Shape of the board data the server sends as structuredContent; checked, never trusted. */
export interface BoardItem {
  id: string;
  title: string;
  body: string;
  source: string;
  tags: string[];
}

const str = (v: unknown): string => (typeof v === 'string' ? v : '');

export function parseBoard(content: unknown): BoardItem[] {
  const items = (content as { proposals?: unknown } | undefined)?.proposals;
  if (!Array.isArray(items)) return [];
  return items
    .filter((i): i is Record<string, unknown> => typeof i === 'object' && i !== null && typeof i.id === 'string')
    .map((i) => ({
      id: str(i.id),
      title: str(i.title),
      body: str(i.body),
      source: str(i.source),
      tags: Array.isArray(i.tags) ? i.tags.filter((t): t is string => typeof t === 'string') : [],
    }));
}
