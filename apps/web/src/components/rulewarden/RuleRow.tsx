import { Button } from '../bits';
import type { RuleView } from '../../lib/rulewarden';
import { RULE_TYPES } from './ruleTypes';
import { Switch } from '../Switch';

const badge = 'rounded-full px-2 py-0.5 text-xs font-medium';
const SEVERITY = { error: 'bg-rejected/15 text-rejected', warning: 'bg-proposed/15 text-proposed' } as const;

interface Props {
  view: RuleView;
  busy: boolean;
  onToggle: (on: boolean) => void;
  onEdit?: () => void;
  onRemove?: () => void;
}

/** One rule: switch, name, what kind it is, and for the repo's own rules, edit and remove. */
export function RuleRow({ view, busy, onToggle, onEdit, onRemove }: Props) {
  return (
    <li className={`flex gap-4 rounded-xl border border-border bg-surface p-4 shadow-xs ${view.enabled ? '' : 'opacity-70'}`}>
      <Switch checked={view.enabled} label={`${view.title} (${view.id})`} disabled={busy} onChange={onToggle} />
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <p className="font-medium">{view.title}</p>
          <span className={`${badge} bg-surface-2 text-muted`}>{view.builtin ? 'Built-in' : RULE_TYPES[view.type].label}</span>
          <span className={`${badge} ${SEVERITY[view.severity]}`}>{view.severity === 'error' ? 'Error' : 'Warning'}</span>
          {view.rule.applies_to === 'agents' && <span className={`${badge} bg-accent/15 text-accent`}>AI agents only</span>}
        </div>
        <code className="text-xs text-muted">{view.id}</code>
        {view.description && <p className="mt-1 text-sm text-muted">{view.description}</p>}
      </div>
      {onEdit && onRemove && (
        <div className="flex shrink-0 items-start gap-2">
          <Button onClick={onEdit} disabled={busy} aria-label={`Edit ${view.id}`}>
            Edit
          </Button>
          <Button variant="ghost" onClick={onRemove} disabled={busy} aria-label={`Remove ${view.id}`}>
            Remove
          </Button>
        </div>
      )}
    </li>
  );
}
