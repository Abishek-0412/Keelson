import { type FormEvent, useState } from 'react';
import { errorMessage } from '../../lib/format';
import type { RuleInput, RuleType, RuleView } from '../../lib/rulewarden';
import { Dialog } from '../Dialog';
import { Button, ErrorText, Field, inputClass } from '../bits';
import { FieldInput } from './FieldInput';
import { fromForm, toForm } from './ruleForm';
import { COMMON_FIELDS, RULE_TYPES } from './ruleTypes';

interface Props {
  /** The rule being edited; null adds a new one. */
  editing: RuleView | null;
  open: boolean;
  onClose: () => void;
  onSave: (rule: RuleInput) => Promise<void>;
}

export function RuleEditor({ editing, open, onClose, onSave }: Props) {
  return (
    <Dialog open={open} onClose={onClose} title={editing ? `Edit ${editing.id}` : 'Add a rule'} wide>
      <RuleForm editing={editing} onClose={onClose} onSave={onSave} />
    </Dialog>
  );
}

function RuleForm({ editing, onClose, onSave }: Omit<Props, 'open'>) {
  const [type, setType] = useState<RuleType>(editing?.type ?? 'path');
  const [values, setValues] = useState(() => toForm(type, editing?.rule));
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (key: string, value: string | string[]) => setValues((v) => ({ ...v, [key]: value }));

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      await onSave(fromForm(type, values, editing?.enabled ?? true));
      onClose();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} noValidate>
      <ErrorText>{error}</ErrorText>
      <div className="grid gap-x-4 sm:grid-cols-2">
        <Field label="Name" hint="Lowercase letters, digits and dashes, e.g. no-axios">
          <input className={inputClass} value={values.id as string} onChange={(e) => set('id', e.target.value)} spellCheck={false} />
        </Field>
        <Field label="Kind of rule">
          <select
            className={inputClass}
            value={type}
            onChange={(e) => {
              const next = e.target.value as RuleType;
              setType(next);
              setValues((v) => ({ ...toForm(next), id: v.id ?? '', message: v.message ?? '' }));
            }}
          >
            {Object.entries(RULE_TYPES).map(([value, t]) => (
              <option key={value} value={value}>
                {t.label}
              </option>
            ))}
          </select>
        </Field>
      </div>
      {RULE_TYPES[type].fields.map((f) => (
        <FieldInput key={f.key} spec={f} values={values} onChange={set} />
      ))}
      <details className="mb-3 rounded-lg border border-border px-3 py-2 text-sm" open={!!editing}>
        <summary className="cursor-pointer font-medium">Message, severity and which files</summary>
        <div className="mt-3">
          {COMMON_FIELDS.map((f) => (
            <FieldInput key={f.key} spec={f} values={values} onChange={set} />
          ))}
        </div>
      </details>
      <div className="flex justify-end gap-2">
        <Button onClick={onClose}>Cancel</Button>
        <Button type="submit" variant="primary" disabled={busy}>
          {busy ? 'Saving…' : editing ? 'Save rule' : 'Add rule'}
        </Button>
      </div>
    </form>
  );
}
