import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { Markdown } from '../src/components/Markdown';
import { Highlight } from '../src/components/bits';

const PAYLOADS = [
  '<script>window.__pwned = 1</script>',
  '<img src=x onerror="window.__pwned = 1">',
  '<iframe src="https://evil.example"></iframe>',
  '<a href="javascript:window.__pwned=1">click</a>',
  '[click me](javascript:window.__pwned=1)',
  '[data](data:text/html;base64,PHNjcmlwdD5hbGVydCgxKTwvc2NyaXB0Pg==)',
  '![tracker](https://evil.example/pixel.png)',
  '<div style="position:fixed;inset:0">overlay</div>',
  '<svg onload="window.__pwned=1"></svg>',
];

describe('Markdown rendering of untrusted bodies', () => {
  it.each(PAYLOADS)('neutralises %j', (payload) => {
    const { container } = render(<Markdown text={`Intro\n\n${payload}\n\nOutro`} />);
    expect(container.querySelector('script, iframe, img, svg, object, embed, [style]')).toBeNull();
    for (const el of container.querySelectorAll('*')) {
      for (const attr of el.getAttributeNames()) expect(attr.startsWith('on')).toBe(false);
    }
    for (const a of container.querySelectorAll('a')) {
      expect(a.getAttribute('href') ?? '').not.toMatch(/^\s*(javascript|data):/i);
    }
    expect((window as unknown as { __pwned?: number }).__pwned).toBeUndefined();
    expect(container.textContent).toContain('Outro');
  });

  it('still renders ordinary Markdown', () => {
    const { container } = render(<Markdown text={'**bold** and `code`\n\n- one\n- two\n\n[docs](https://example.com)'} />);
    expect(container.querySelector('strong')?.textContent).toBe('bold');
    expect(container.querySelectorAll('li')).toHaveLength(2);
    const a = container.querySelector('a');
    expect(a?.getAttribute('href')).toBe('https://example.com');
    expect(a?.getAttribute('rel')).toContain('noopener');
  });
});

describe('search highlighting', () => {
  it('highlights terms but keeps markup as text', () => {
    const { container } = render(<Highlight text={'<b onmouseover=x>auth</b> AUTH'} terms={['auth']} />);
    expect(container.querySelector('b')).toBeNull();
    expect(container.querySelectorAll('mark')).toHaveLength(2);
    expect(container.textContent).toBe('<b onmouseover=x>auth</b> AUTH');
  });

  it('treats regex characters in queries literally', () => {
    const { container } = render(<Highlight text="a.b axb (c)" terms={['a.b', '(c)']} />);
    expect([...container.querySelectorAll('mark')].map((m) => m.textContent)).toEqual(['a.b', '(c)']);
  });
});
