import type { RuleView } from '../../lib/rulewarden';
import { Button } from '../bits';
import { RuleRow } from './RuleRow';

interface Props {
  rules: RuleView[];
  busy: boolean;
  /** Whether every rule, built in or own, is already on. */
  allOn: boolean;
  onToggle: (view: RuleView, on: boolean) => void;
  onAllOn: () => void;
}

/** Built-in rules grouped by category, in the order the server lists them. */
function byCategory(rules: RuleView[]): Array<[string, RuleView[]]> {
  const groups = new Map<string, RuleView[]>();
  for (const r of rules) groups.set(r.category ?? 'Other', [...(groups.get(r.category ?? 'Other') ?? []), r]);
  return [...groups];
}

/** Built-in rules (switch only), by category, with one button to switch every rule on. */
export function BuiltinRules({ rules, busy, allOn, onToggle, onAllOn }: Props) {
  return (
    <section aria-labelledby="builtin-title" className="mb-8">
      <div className="mb-3 flex flex-wrap items-end justify-between gap-2">
        <div>
          <h2 id="builtin-title" className="mb-1 font-semibold">
            Built-in rules
          </h2>
          <p className="max-w-2xl text-sm text-muted">
            Ready-made rules, grouped by what they protect. They can be switched on or off, but not edited or removed. Rules that depend on
            the project, such as size limits, start off.
          </p>
        </div>
        <Button onClick={onAllOn} disabled={busy || allOn}>
          {allOn ? 'All rules are on' : 'Turn all rules on'}
        </Button>
      </div>
      {byCategory(rules).map(([category, group]) => (
        <section key={category} aria-label={category} className="mb-5">
          <h3 className="mb-2 text-sm font-semibold">
            {category}{' '}
            <span className="font-normal text-muted">
              ({group.filter((r) => r.enabled).length} of {group.length} on)
            </span>
          </h3>
          <ul className="space-y-2">
            {group.map((v) => (
              <RuleRow key={v.id} view={v} busy={busy} onToggle={(on) => onToggle(v, on)} />
            ))}
          </ul>
        </section>
      ))}
    </section>
  );
}
