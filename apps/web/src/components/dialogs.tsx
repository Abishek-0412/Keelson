import { type ArchitectureNote, type Section, SECTIONS, LIMITS } from '@throughline/core';
import { type FormEvent, type ReactNode, useState } from 'react';
import { errorMessage } from '../lib/format';
import { useProject } from '../lib/store';
import { Dialog } from './Dialog';
import { Button, ErrorText, Field, inputClass } from './bits';

/** Asks for a required reason (reject, forget). */
export function ReasonDialog({
  open,
  title,
  description,
  confirmLabel,
  onClose,
  onConfirm,
}: {
  open: boolean;
  title: string;
  description: string;
  confirmLabel: string;
  onClose: () => void;
  onConfirm: (reason: string) => Promise<void>;
}) {
  return (
    <Dialog open={open} onClose={onClose} title={title}>
      <ReasonForm description={description} confirmLabel={confirmLabel} onClose={onClose} onConfirm={onConfirm} />
    </Dialog>
  );
}

function ReasonForm({
  description,
  confirmLabel,
  onClose,
  onConfirm,
}: {
  description: string;
  confirmLabel: string;
  onClose: () => void;
  onConfirm: (reason: string) => Promise<void>;
}) {
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');
  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!reason.trim()) {
      setError('A reason is required.');
      return;
    }
    try {
      await onConfirm(reason.trim());
      onClose();
    } catch (err) {
      setError(errorMessage(err));
    }
  }
  return (
    <form onSubmit={submit} noValidate>
      <p className="mb-3 text-sm text-muted">{description}</p>
      <ErrorText>{error}</ErrorText>
      <Field label="Reason">
        <textarea
          className={`${inputClass} min-h-24`}
          value={reason}
          maxLength={LIMITS.reasonMax}
          onChange={(e) => setReason(e.target.value)}
          autoFocus
        />
      </Field>
      <div className="flex justify-end gap-2">
        <Button onClick={onClose}>Cancel</Button>
        <Button type="submit" variant="danger">
          {confirmLabel}
        </Button>
      </div>
    </form>
  );
}

/** Confirmation with the safe action focused. `typeToConfirm` adds a typed check for destructive steps. */
export function ConfirmDialog({
  open,
  title,
  children,
  confirmLabel,
  danger,
  typeToConfirm,
  onClose,
  onConfirm,
}: {
  open: boolean;
  title: string;
  children: ReactNode;
  confirmLabel: string;
  danger?: boolean;
  typeToConfirm?: string;
  onClose: () => void;
  onConfirm: () => Promise<void> | void;
}) {
  return (
    <Dialog open={open} onClose={onClose} title={title}>
      <ConfirmBody confirmLabel={confirmLabel} danger={danger} typeToConfirm={typeToConfirm} onClose={onClose} onConfirm={onConfirm}>
        {children}
      </ConfirmBody>
    </Dialog>
  );
}

function ConfirmBody({
  children,
  confirmLabel,
  danger,
  typeToConfirm,
  onClose,
  onConfirm,
}: {
  children: ReactNode;
  confirmLabel: string;
  danger?: boolean | undefined;
  typeToConfirm?: string | undefined;
  onClose: () => void;
  onConfirm: () => Promise<void> | void;
}) {
  const [typed, setTyped] = useState('');
  const [error, setError] = useState('');
  const ok = !typeToConfirm || typed === typeToConfirm;
  return (
    <div>
      <div className="mb-4 text-sm">{children}</div>
      <ErrorText>{error}</ErrorText>
      {typeToConfirm && (
        <Field label={`Type “${typeToConfirm}” to confirm`}>
          <input className={inputClass} value={typed} onChange={(e) => setTyped(e.target.value)} />
        </Field>
      )}
      <div className="flex justify-end gap-2">
        <Button onClick={onClose} autoFocus>
          Cancel
        </Button>
        <Button
          variant={danger ? 'danger' : 'primary'}
          disabled={!ok}
          onClick={async () => {
            try {
              await onConfirm();
              onClose();
            } catch (err) {
              setError(errorMessage(err));
            }
          }}
        >
          {confirmLabel}
        </Button>
      </div>
    </div>
  );
}

export const SECTION_LABEL: Record<Section, string> = {
  stack: 'Stack',
  convention: 'Conventions',
  constraint: 'Constraints',
  other: 'Other',
};

export function NoteEditor({ note, open, onClose }: { note: ArchitectureNote | null; open: boolean; onClose: () => void }) {
  return (
    <Dialog open={open} onClose={onClose} title={note ? 'Edit note' : 'New architecture note'} wide>
      <NoteForm note={note} onClose={onClose} />
    </Dialog>
  );
}

function NoteForm({ note, onClose }: { note: ArchitectureNote | null; onClose: () => void }) {
  const { data, run } = useProject();
  const [section, setSection] = useState<Section>(note?.section ?? 'stack');
  const [title, setTitle] = useState(note?.title ?? '');
  const [body, setBody] = useState(note?.body ?? '');
  const [linked, setLinked] = useState<string[]>(note?.linkedDecisionIds ?? []);
  const [error, setError] = useState('');
  const choices = data.decisions.filter((d) => !d.forgottenAt);

  async function submit(e: FormEvent) {
    e.preventDefault();
    try {
      await run((m) => m.saveNote('human', { ...(note ? { id: note.id } : {}), section, title, body, linkedDecisionIds: linked }));
      onClose();
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  return (
    <form onSubmit={submit} noValidate>
      <ErrorText>{error}</ErrorText>
      <Field label="Section">
        <select className={inputClass} value={section} onChange={(e) => setSection(e.target.value as Section)}>
          {SECTIONS.map((s) => (
            <option key={s} value={s}>
              {SECTION_LABEL[s]}
            </option>
          ))}
        </select>
      </Field>
      <Field label="Title">
        <input className={inputClass} value={title} onChange={(e) => setTitle(e.target.value)} autoFocus />
      </Field>
      <Field label="Body (Markdown)">
        <textarea className={`${inputClass} min-h-32 font-mono`} value={body} onChange={(e) => setBody(e.target.value)} />
      </Field>
      <fieldset className="mb-3">
        <legend className="mb-1 text-sm font-medium">Linked decisions</legend>
        <div className="max-h-40 overflow-auto rounded-md border border-border p-2 text-sm">
          {choices.length === 0 && <p className="text-muted">No decisions yet.</p>}
          {choices.map((d) => (
            <label key={d.id} className="flex items-center gap-2 py-0.5">
              <input
                type="checkbox"
                checked={linked.includes(d.id)}
                onChange={(e) => setLinked((l) => (e.target.checked ? [...l, d.id] : l.filter((x) => x !== d.id)))}
              />
              {d.title}
            </label>
          ))}
        </div>
      </fieldset>
      <div className="flex justify-end gap-2">
        <Button onClick={onClose}>Cancel</Button>
        <Button type="submit" variant="primary">
          Save note
        </Button>
      </div>
    </form>
  );
}
