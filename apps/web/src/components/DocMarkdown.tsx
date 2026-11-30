import { type ReactNode, isValidElement } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { slugify } from '../lib/guide';
import { CopyButton } from './bits';

/** Plain text of rendered Markdown children (for heading ids and copy buttons). */
function textOf(node: ReactNode): string {
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(textOf).join('');
  if (isValidElement<{ children?: ReactNode }>(node)) return textOf(node.props.children);
  return '';
}

interface HastNode {
  type: string;
  tagName?: string;
  value?: string;
  children?: HastNode[];
}

const hastText = (n: HastNode): string => n.value ?? (n.children ?? []).map(hastText).join('');

/** The column headers of a Markdown table, used to name its scroll region. */
function headerCells(table: HastNode | undefined): string[] {
  const find = (n: HastNode | undefined, tag: string): HastNode | undefined =>
    n?.tagName === tag ? n : (n?.children ?? []).map((c) => find(c, tag)).find(Boolean);
  const row = find(find(table, 'thead'), 'tr');
  return (row?.children ?? []).filter((c) => c.tagName === 'th').map(hastText);
}

/**
 * Markdown for Throughline's own docs (shipped with the build, not user
 * input). It keeps the same safety settings as decision bodies (no raw HTML,
 * no images) and adds what a guide needs: anchors on `###` headings, a copy
 * button on code blocks, and keyboard-scrollable tables.
 */
export function DocMarkdown({ text }: { text: string }) {
  return (
    <div className="md">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        skipHtml
        disallowedElements={['img']}
        unwrapDisallowed
        components={{
          h3: ({ children }) => (
            <h3 id={slugify(textOf(children))} tabIndex={-1} className="pt-2 text-base">
              {children}
            </h3>
          ),
          pre: ({ children }) => {
            const code = textOf(children).replace(/\n$/, '');
            return (
              <div className="relative">
                <pre className="pr-20">{children}</pre>
                <div className="absolute top-1.5 right-1.5">
                  <CopyButton text={code} label="Copy" />
                </div>
              </div>
            );
          },
          table: ({ node, children }) => {
            const caption = `Table: ${headerCells(node).join(', ')}`;
            return (
              // A focusable, named region so keyboard users can scroll a wide table on small screens.
              // biome-ignore lint/a11y/noNoninteractiveTabindex: scrollable region must be reachable by keyboard
              <section className="table-scroll" aria-label={caption} tabIndex={0}>
                <table>{children}</table>
              </section>
            );
          },
          a: ({ href, children }) =>
            href?.startsWith('#') ? (
              <a href={href}>{children}</a>
            ) : (
              <a href={href} rel="noopener noreferrer nofollow" target="_blank">
                {children}
              </a>
            ),
        }}
      >
        {text}
      </ReactMarkdown>
    </div>
  );
}
