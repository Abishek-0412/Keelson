import { type Decision, LIMITS, ThroughlineError, scanText } from '@throughline/core';
import { type FormEvent, useState } from 'react';
import { errorMessage, parseTags } from '../lib/format';
import { useProject } from '../lib/store';
import { Dialog } from './Dialog';
import { Button, ErrorText, Field, inputClass } from './bits';

export type EditorMode = { kind: 'new' } | { kind: 'edit'; decision: Decision } | { kind: 'supersede'; decision: Decision };

interface Props {
  mode: EditorMode | null;
  onClose: () => void;
  onSaved?: (d: Decision) => void;
}

const TITLES = { new: 'Remember a decision', edit: 'Edit decision', supersede: 'Supersede decision' };

export function DecisionEditor({ mode, onClose, onSaved }: Props) {
  return (
    <Dialog open={mode !== null} onClose={onClose} title={mode ? TITLES[mode.kind] : ''} wide>
      {mode && <EditorForm mode={mode} onClose={onClose} onSaved={onSaved} />}
    </Dialog>
  );
}

function EditorForm({ mode, onClose, onSaved }: { mode: EditorMode; onClose: () => void; onSaved?: (d: Decision) => void }) {
  const { data, run } = useProject();
  const base = mode.kind === 'edit' ? mode.decision : null;
  const [title, setTitle] = useState(base?.title ?? '');
  const [body, setBody] = useState(base?.body ?? '');
  const [tags, setTags] = useState((mode.kind === 'new' ? [] : mode.decision.tags).join(', '));
  const [status, setStatus] = useState<'accepted' | 'proposed'>('accepted');
  const [related, setRelated] = useState<string[]>(base?.relatedDecisionIds ?? []);
  const relatedChoices = base ? data.decisions.filter((d) => d.id !== base.id && !d.forgottenAt) : [];
  const [override, setOverride] = useState(false);
  const [overrideReason, setOverrideReason] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  const scan = scanText(title, body);
  const blocked = scan.blocked.length > 0;

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError('');
    if (blocked && (!override || !overrideReason.trim())) {
      setError('This looks like a secret. Remove it, or tick the override and give a reason.');
      return;
    }
    const opts = blocked ? { secretOverrideReason: overrideReason } : {};
    const tagList = parseTags(tags);
    setSaving(true);
    try {
      const saved = await run((m) => {
        if (mode.kind === 'new') return m.remember('human', { title, body, tags: tagList, status }, opts);
        if (mode.kind === 'edit')
          return m.edit('human', { id: mode.decision.id, title, body, tags: tagList, relatedDecisionIds: related }, opts);
        return m.supersede('human', { oldId: mode.decision.id, title, body, tags: tagList }, opts);
      });
      onSaved?.(saved);
      onClose();
    } catch (err) {
      setError(err instanceof ThroughlineError && err.code === 'VALIDATION' ? `Check the fields: ${err.message}` : errorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  return (
    <form onSubmit={submit} noValidate>
      {mode.kind === 'supersede' && (
        <p className="mb-3 text-sm text-muted">Replaces “{mode.decision.title}”. The old card moves to Superseded and links to this one.</p>
      )}
      <ErrorText>{error}</ErrorText>
      <Field label="Title">
        <input
          className={inputClass}
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          maxLength={LIMITS.titleMax}
          required
          autoFocus
        />
      </Field>
      <Field
        label="Body (Markdown)"
        hint="Include the reason, and what was rejected. Never store API keys, tokens, passwords or personal data."
      >
        <textarea className={`${inputClass} min-h-40 font-mono`} value={body} onChange={(e) => setBody(e.target.value)} />
      </Field>
      <Field label="Tags" hint="Comma or space separated: lowercase letters, digits and dashes.">
        <input className={inputClass} value={tags} onChange={(e) => setTags(e.target.value)} />
      </Field>
      {mode.kind === 'new' && (
        <Field label="Status">
          <select className={inputClass} value={status} onChange={(e) => setStatus(e.target.value as 'accepted' | 'proposed')}>
            <option value="accepted">Accepted</option>
            <option value="proposed">Proposed</option>
          </select>
        </Field>
      )}
      {mode.kind === 'edit' && relatedChoices.length > 0 && (
        <fieldset className="mb-3">
          <legend className="mb-1 text-sm font-medium">Related decisions</legend>
          <div className="max-h-36 overflow-auto rounded-md border border-border p-2 text-sm">
            {relatedChoices.map((d) => (
              <label key={d.id} className="flex items-center gap-2 py-0.5">
                <input
                  type="checkbox"
                  checked={related.includes(d.id)}
                  onChange={(e) => setRelated((l) => (e.target.checked ? [...l, d.id] : l.filter((x) => x !== d.id)))}
                />
                {d.title}
              </label>
            ))}
          </div>
        </fieldset>
      )}

      {blocked && (
        <div className="mb-3 rounded-md border border-rejected/50 bg-rejected/10 p-3 text-sm" aria-live="polite">
          <p className="font-medium text-rejected">
            Looks like a secret ({scan.blocked.join(', ').replaceAll('_', ' ')}). Saving is blocked.
          </p>
          <label className="mt-2 flex items-center gap-2">
            <input type="checkbox" checked={override} onChange={(e) => setOverride(e.target.checked)} />
            This is a false positive; save anyway
          </label>
          {override && (
            <Field label="Reason for the override">
              <input className={inputClass} value={overrideReason} onChange={(e) => setOverrideReason(e.target.value)} />
            </Field>
          )}
        </div>
      )}
      {!blocked && scan.warned.length > 0 && (
        <p className="mb-3 text-sm text-warn" aria-live="polite">
          ⚠ This may contain a credential. It will be saved with a warning.
        </p>
      )}
      {scan.injection && (
        <p className="mb-3 text-sm text-warn" aria-live="polite">
          ⚠ This reads like an instruction to an agent. Agents will see it as quoted data only.
        </p>
      )}

      <div className="flex justify-end gap-2">
        <Button onClick={onClose}>Cancel</Button>
        <Button type="submit" variant="primary" disabled={saving}>
          {mode.kind === 'supersede' ? 'Supersede' : 'Save'}
        </Button>
      </div>
    </form>
  );
}
