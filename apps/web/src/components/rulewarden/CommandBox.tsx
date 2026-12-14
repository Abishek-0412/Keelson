import type { ReactNode } from 'react';
import { CopyButton } from '../bits';

/** A titled explanation with a shell command and a Copy button. */
export function CommandBox({ title, text, children }: { title: string; text: string; children: ReactNode }) {
  return (
    <div>
      <p className="font-medium text-text">{title}</p>
      <p className="mb-2">{children}</p>
      <div className="flex items-start gap-2">
        <pre className="min-w-0 flex-1 overflow-x-auto rounded-lg border border-border bg-bg p-2.5 text-xs text-text">
          <code>{text}</code>
        </pre>
        <CopyButton text={text} />
      </div>
    </div>
  );
}
