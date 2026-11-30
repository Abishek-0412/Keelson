import { type ReactNode, useEffect, useId, useRef } from 'react';

interface Props {
  open: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
  wide?: boolean;
}

/**
 * Native modal <dialog> opened with showModal(): the browser supplies the
 * inert page, focus containment, Esc handling and focus return.
 * Children mount only while open, so forms start fresh each time.
 */
export function Dialog({ open, onClose, title, children, wide }: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);

  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      onClose={onClose}
      className={`m-auto w-[calc(100%-2rem)] ${wide ? 'max-w-2xl' : 'max-w-md'} rounded-xl border border-border bg-surface p-0 text-text shadow-xl`}
    >
      {open && (
        <div className="p-5">
          <h1 id={titleId} className="mb-4 text-lg font-semibold">
            {title}
          </h1>
          {children}
        </div>
      )}
    </dialog>
  );
}
