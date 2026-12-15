import type { Actor, Flag, Status } from '@keelson/core';
import { type ReactElement, type ReactNode, cloneElement, useId, useState } from 'react';
import { PageSteps } from './help/PageSteps';

const STATUS_STYLE: Record<Status, string> = {
  proposed: 'bg-proposed/15 text-proposed border-proposed/40',
  accepted: 'bg-accepted/15 text-accepted border-accepted/40',
  superseded: 'bg-superseded/15 text-superseded border-superseded/40',
  rejected: 'bg-rejected/15 text-rejected border-rejected/40',
};

export const STATUS_LABEL: Record<Status, string> = {
  proposed: 'Proposed',
  accepted: 'Accepted',
  superseded: 'Superseded',
  rejected: 'Rejected',
};

export function StatusBadge({ status }: { status: Status }) {
  return (
    <span className={`inline-flex items-center rounded-full border px-2 py-0.5 text-xs font-medium ${STATUS_STYLE[status]}`}>
      {STATUS_LABEL[status]}
    </span>
  );
}

export function TagList({ tags }: { tags: string[] }) {
  if (tags.length === 0) return null;
  return (
    <ul className="flex flex-wrap gap-1" aria-label="Tags">
      {tags.map((t) => (
        <li key={t} className="rounded bg-surface-2 px-1.5 py-0.5 text-xs text-muted">
          #{t}
        </li>
      ))}
    </ul>
  );
}

export function SourceLabel({ source }: { source: Actor }) {
  return <span className="text-xs text-muted">{source === 'agent' ? 'Agent' : 'Human'}</span>;
}

const FLAG_TEXT: Record<Flag, string> = {
  secret_warning: 'May contain a secret',
  injection_warning: 'Reads like an instruction to an agent',
};

export function FlagList({ flags }: { flags: Flag[] }) {
  if (flags.length === 0) return null;
  return (
    <ul className="flex flex-wrap gap-1">
      {flags.map((f) => (
        <li key={f} className="rounded border border-warn/50 bg-warn/10 px-1.5 py-0.5 text-xs text-warn">
          ⚠ {FLAG_TEXT[f]}
        </li>
      ))}
    </ul>
  );
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Highlights query terms as <mark>. Text stays text: React escapes it. */
export function Highlight({ text, terms }: { text: string; terms: string[] }) {
  if (terms.length === 0) return <>{text}</>;
  const parts = text.split(new RegExp(`(${terms.map(escapeRe).join('|')})`, 'gi'));
  return (
    <>
      {/* biome-ignore lint/suspicious/noArrayIndexKey: parts come from one split of a fixed string; position is the identity */}
      {parts.map((p, i) => (i % 2 === 1 ? <mark key={i}>{p}</mark> : p))}
    </>
  );
}

export function Button({
  children,
  variant = 'default',
  ...rest
}: React.ButtonHTMLAttributes<HTMLButtonElement> & { variant?: 'default' | 'primary' | 'danger' | 'ghost' }) {
  const styles = {
    default: 'border border-border bg-surface shadow-xs hover:border-accent/40 hover:bg-surface-2',
    primary: 'border border-accent bg-accent text-accent-fg shadow-sm hover:brightness-110',
    danger: 'border border-rejected bg-rejected text-white shadow-sm hover:brightness-110',
    ghost: 'border border-transparent hover:bg-surface-2',
  }[variant];
  return (
    <button
      type="button"
      {...rest}
      className={`inline-flex items-center justify-center gap-1.5 rounded-lg px-3.5 py-1.5 text-sm font-medium transition-[background-color,border-color,filter] disabled:opacity-50 ${styles} ${rest.className ?? ''}`}
    >
      {children}
    </button>
  );
}

export function CopyButton({ text, label = 'Copy' }: { text: string; label?: string }) {
  const [done, setDone] = useState(false);
  return (
    <Button
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text);
          setDone(true);
          setTimeout(() => setDone(false), 1500);
        } catch {
          setDone(false);
        }
      }}
    >
      {done ? 'Copied' : label}
    </Button>
  );
}

/** A labelled control. The hint is linked with aria-describedby so it is not part of the control's name. */
export function Field({
  label,
  hint,
  children,
}: {
  label: string;
  hint?: ReactNode;
  children: ReactElement<{ id?: string; 'aria-describedby'?: string }>;
}) {
  const id = useId();
  const hintId = `${id}-hint`;
  return (
    <div className="mb-3 text-sm">
      <label htmlFor={id} className="mb-1 block font-medium">
        {label}
      </label>
      {cloneElement(children, { id, ...(hint ? { 'aria-describedby': hintId } : {}) })}
      {hint && (
        <p id={hintId} className="mt-1 text-xs text-muted">
          {hint}
        </p>
      )}
    </div>
  );
}

export const inputClass =
  'w-full rounded-lg border border-border bg-surface px-3 py-1.5 text-sm text-text shadow-xs transition-colors placeholder:text-muted focus:border-accent';

export function ErrorText({ children }: { children: ReactNode }) {
  if (!children) return null;
  return (
    <p role="alert" className="mb-3 rounded-md border border-rejected/50 bg-rejected/10 px-3 py-2 text-sm text-rejected">
      {children}
    </p>
  );
}

/** The page title and its actions, then the page's setup steps when it has a guide. */
export function PageHeader({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <>
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
        {children && <div className="flex flex-wrap gap-2">{children}</div>}
      </div>
      <PageSteps />
    </>
  );
}
