import { screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { parseGuide, slugify } from '../src/lib/guide';
import { renderApp } from './render';

import SOURCE from '../../../docs/how-to-run.md?raw';

describe('guide parser', () => {
  it('splits title, intro and sections, ignoring ## inside code fences', () => {
    const g = parseGuide('# T\n\nIntro\n\n## One\n\n```md\n## not a heading\n```\n\n## Two `x`\nB\n\n## One\n');
    expect(g.title).toBe('T');
    expect(g.intro).toBe('Intro');
    expect(g.sections.map((s) => [s.id, s.title])).toEqual([
      ['one', 'One'],
      ['two-x', 'Two `x`'],
      ['one-2', 'One'],
    ]);
    expect(g.sections[0]?.body).toContain('## not a heading');
  });

  it('slugs headings', () => {
    expect(slugify('Connect your agents')).toBe('connect-your-agents');
    expect(slugify('Stop, back up, reset')).toBe('stop-back-up-reset');
  });

  it('parses the real guide into the sections the page promises', () => {
    const ids = parseGuide(SOURCE).sections.map((s) => s.id);
    // share-mcp-servers-across-agents and share-skills-across-agents are linked from their pages.
    for (const id of [
      'requirements',
      'install',
      'run-it',
      'connect-your-agents',
      'share-mcp-servers-across-agents',
      'share-skills-across-agents',
      'how-it-works',
      'troubleshooting',
    ])
      expect(ids).toContain(id);
    expect(new Set(ids).size).toBe(ids.length);
  });
});

describe('guide page', () => {
  it('renders every section with a table of contents, copyable commands and named tables', async () => {
    renderApp('/guide');
    expect(await screen.findByRole('heading', { level: 1, name: 'How to run Keelson' })).toBeInTheDocument();
    const toc = screen.getByRole('navigation', { name: 'On this page' });
    const sections = parseGuide(SOURCE).sections;
    for (const s of sections) {
      expect(within(toc).getByRole('link', { name: s.title })).toHaveAttribute('href', `#${s.id}`);
      expect(screen.getByRole('heading', { level: 2, name: s.title }).closest('section')).toHaveAttribute('id', s.id);
    }
    expect(screen.getByRole('heading', { level: 3, name: 'Claude Code' })).toHaveAttribute('id', 'claude-code');
    expect(screen.getByText(/claude mcp add keelson -- keelson-mcp --project-dir \./)).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: 'Copy' }).length).toBeGreaterThan(10);
    expect(screen.getByRole('region', { name: 'Table: Tool, Used by, What it does' })).toHaveAttribute('tabindex', '0');
    expect(document.title).toBe('How to run · Keelson');
    // Hundreds of role queries over the longest page: allow for a slow, busy CI machine.
  }, 20_000);

  it('is linked from the landing page and the dashboard navigation', async () => {
    const { user } = renderApp('/');
    await user.click(await screen.findByRole('link', { name: 'How to run' }));
    expect(await screen.findByRole('heading', { level: 1, name: 'How to run Keelson' })).toBeInTheDocument();
    renderApp('/app/board');
    expect((await screen.findAllByRole('link', { name: 'Guide' }))[0]).toHaveAttribute('href', '/guide');
  });
});
