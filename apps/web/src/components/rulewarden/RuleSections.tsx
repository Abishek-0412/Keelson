import type { RuleView } from '../../lib/rulewarden';
import { Button } from '../bits';
import { BuiltinRules } from './BuiltinRules';
import { RuleRow } from './RuleRow';

interface Props {
  rules: RuleView[];
  busy: boolean;
  onToggle: (view: RuleView, on: boolean) => void;
  onAllOn: () => void;
  onAdd: () => void;
  onEdit: (view: RuleView) => void;
  onRemove: (view: RuleView) => void;
}

/** Built-in rules (switch only) and the repo's own rules (switch, edit, remove, add). */
export function RuleSections({ rules, busy, onToggle, onAllOn, onAdd, onEdit, onRemove }: Props) {
  const own = rules.filter((r) => !r.builtin);
  return (
    <>
      <BuiltinRules
        rules={rules.filter((r) => r.builtin)}
        busy={busy}
        allOn={rules.every((r) => r.enabled)}
        onToggle={onToggle}
        onAllOn={onAllOn}
      />
      <section aria-labelledby="own-title" className="mb-8">
        <div className="mb-3 flex flex-wrap items-end justify-between gap-2">
          <div>
            <h2 id="own-title" className="mb-1 font-semibold">
              Your rules
            </h2>
            <p className="text-sm text-muted">Rules for this repo only.</p>
          </div>
          <Button variant="primary" onClick={onAdd} disabled={busy}>
            Add a rule
          </Button>
        </div>
        {own.length === 0 ? (
          <p className="rounded-xl border border-dashed border-border p-6 text-center text-sm text-muted">No rules of your own yet.</p>
        ) : (
          <ul className="space-y-2">
            {own.map((v) => (
              <RuleRow
                key={v.id}
                view={v}
                busy={busy}
                onToggle={(on) => onToggle(v, on)}
                onEdit={() => onEdit(v)}
                onRemove={() => onRemove(v)}
              />
            ))}
          </ul>
        )}
      </section>
    </>
  );
}
