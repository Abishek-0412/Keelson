import type { RuleView } from '../../lib/rulewarden';
import { ConfirmDialog } from '../dialogs';

/** Asks before deleting one of the repo's own rules, and points to switching it off instead. */
export function RemoveRuleDialog({
  rule,
  onClose,
  onRemove,
}: {
  rule: RuleView | null;
  onClose: () => void;
  onRemove: (id: string) => Promise<void>;
}) {
  return (
    <ConfirmDialog
      open={rule !== null}
      title={`Remove ${rule?.id ?? ''}?`}
      confirmLabel="Remove rule"
      danger
      onClose={onClose}
      onConfirm={async () => {
        if (rule) await onRemove(rule.id);
        onClose();
      }}
    >
      The rule is deleted from rulewarden.yaml. To keep it but stop checking it, switch it off instead.
    </ConfirmDialog>
  );
}
