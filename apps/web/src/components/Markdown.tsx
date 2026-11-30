import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';

/**
 * Memory bodies are untrusted text. react-markdown builds React elements
 * (never innerHTML); `skipHtml` drops raw HTML, the default URL transform
 * strips javascript: and data: links, and images are not loaded at all.
 */
export function Markdown({ text }: { text: string }) {
  return (
    <div className="md">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        skipHtml
        disallowedElements={['img']}
        unwrapDisallowed
        components={{
          a: ({ href, children }) => (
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
