/** Splits a Markdown guide into its title, intro and `##` sections, for the Guide page and its table of contents. */

export interface GuideSection {
  id: string;
  title: string;
  body: string;
}

export interface Guide {
  title: string;
  intro: string;
  sections: GuideSection[];
}

/** "Connect your agents" → "connect-your-agents"; ids stay unique within one guide. */
export function slugify(text: string): string {
  return text
    .toLowerCase()
    .replace(/[`*_]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
}

export function parseGuide(markdown: string): Guide {
  const lines = markdown.replace(/\r\n/g, '\n').split('\n');
  let title = '';
  const intro: string[] = [];
  const sections: Array<{ title: string; lines: string[] }> = [];
  let inFence = false;

  for (const line of lines) {
    if (/^(```|~~~)/.test(line)) inFence = !inFence;
    const h1 = !inFence && !title && /^# (.+)$/.exec(line);
    const h2 = !inFence && /^## (.+)$/.exec(line);
    if (h1) title = h1[1]?.trim() ?? '';
    else if (h2) sections.push({ title: h2[1]?.trim() ?? '', lines: [] });
    else (sections.at(-1)?.lines ?? intro).push(line);
  }

  const used = new Map<string, number>();
  return {
    title,
    intro: intro.join('\n').trim(),
    sections: sections.map((s) => {
      const base = slugify(s.title) || 'section';
      const n = used.get(base) ?? 0;
      used.set(base, n + 1);
      return { id: n ? `${base}-${n + 1}` : base, title: s.title, body: s.lines.join('\n').trim() };
    }),
  };
}
