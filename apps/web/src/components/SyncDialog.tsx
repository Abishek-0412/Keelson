import { type ReactNode, useState } from 'react';
import { errorMessage } from '../lib/format';
import { type AgentId, type AgentPlan, type Change, type SyncPlan, pendingCount } from '../lib/servers';
import { Dialog } from './Dialog';
import { Button, ErrorText } from './bits';

const ACTION: Record<Change['action'], { mark: string; label: string; tone: string }> = {
  add: { mark: '+', label: 'Add', tone: 'text-accepted border-accepted/50' },
  update: { mark: '~', label: 'Update', tone: 'text-proposed border-proposed/50' },
  remove: { mark: '−', label: 'Remove', tone: 'text-rejected border-rejected/50' },
  conflict: { mark: '!', label: 'Skipped', tone: 'text-warn border-warn/50' },
  keep: { mark: '=', label: 'Unchanged', tone: 'text-muted border-border' },
};

/** Text that differs between syncing servers (config files) and skills (links in a folder). */
export interface SyncWording {
  conflict: (name: string) => ReactNode;
  footer: ReactNode;
}

const SERVER_WORDING: SyncWording = {
  conflict: (name) => (
    <>
      This file already has its own server named <code>{name}</code>, so sync leaves it alone. Rename ours or remove that one.
    </>
  ),
  footer: (
    <>
      Only Throughline's own entries change; your other settings and servers stay as they are. The previous file is kept next to it as{' '}
      <code>.throughline.bak</code>. Restart an agent to load its new servers.
    </>
  ),
};

function ChangeRow({ change, wording }: { change: Change; wording: SyncWording }) {
  const a = ACTION[change.action];
  const snippet = change.action === 'remove' ? change.before : change.after;
  return (
    <li className="py-1.5">
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <span className={`inline-flex min-w-20 items-center gap-1 rounded border px-1.5 text-xs font-semibold ${a.tone}`}>
          <span aria-hidden="true">{a.mark}</span>
          {a.label}
        </span>
        <code className="font-semibold">{change.name}</code>
      </div>
      {change.action === 'conflict' && <p className="mt-1 text-xs text-muted">{wording.conflict(change.name)}</p>}
      {snippet && (
        <details className="mt-1">
          <summary className="cursor-pointer text-xs text-muted">
            {change.action === 'remove' ? 'Entry being removed' : 'Entry to write'}
          </summary>
          {change.action === 'update' && change.before && (
            <pre className="mt-1 overflow-x-auto rounded bg-rejected/10 p-2 text-xs">{change.before}</pre>
          )}
          <pre className={`mt-1 overflow-x-auto rounded p-2 text-xs ${change.action === 'remove' ? 'bg-rejected/10' : 'bg-accepted/10'}`}>
            {snippet}
          </pre>
        </details>
      )}
    </li>
  );
}

function AgentSection({
  plan,
  checked,
  onToggle,
  wording,
}: {
  plan: AgentPlan;
  checked: boolean;
  onToggle: (on: boolean) => void;
  wording: SyncWording;
}) {
  const pending = pendingCount(plan);
  const shown = plan.changes.filter((c) => c.action !== 'keep');
  return (
    <section className="rounded-lg border border-border p-3" aria-label={plan.label}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <h2 className="font-semibold">{plan.label}</h2>
          <p className="truncate font-mono text-xs text-muted" title={plan.file}>
            {plan.file}
          </p>
        </div>
        {plan.status === 'ready' && pending > 0 && (
          <label className="flex min-h-11 items-center gap-2 text-sm">
            <input type="checkbox" checked={checked} onChange={(e) => onToggle(e.target.checked)} />
            Write {pending} {pending === 1 ? 'change' : 'changes'}
          </label>
        )}
      </div>
      {plan.status === 'not-installed' && <p className="mt-2 text-sm text-muted">Not found on this computer; skipped.</p>}
      {plan.status === 'unreadable' && <p className="mt-2 text-sm text-rejected">{plan.message} Nothing will be written to it.</p>}
      {plan.status === 'ready' && shown.length === 0 && <p className="mt-2 text-sm text-muted">Already in sync.</p>}
      {shown.length > 0 && (
        <ul className="mt-2 divide-y divide-border">
          {shown.map((c) => (
            <ChangeRow key={c.name} change={c} wording={wording} />
          ))}
        </ul>
      )}
    </section>
  );
}

interface Props {
  open: boolean;
  plan: Pick<SyncPlan, 'agents'> | null;
  onClose: () => void;
  onApply: (versions: Partial<Record<AgentId, string>>) => Promise<void>;
  wording?: SyncWording;
}

/** Shows exactly what sync would write to each agent's config, and writes only the agents left ticked. */
export function SyncDialog({ open, plan, onClose, onApply, wording = SERVER_WORDING }: Props) {
  return (
    <Dialog open={open} onClose={onClose} title="Review and sync" wide>
      {plan && <SyncBody plan={plan} onClose={onClose} onApply={onApply} wording={wording} />}
    </Dialog>
  );
}

function SyncBody({
  plan,
  onClose,
  onApply,
  wording,
}: {
  plan: Pick<SyncPlan, 'agents'>;
  onClose: () => void;
  onApply: Props['onApply'];
  wording: SyncWording;
}) {
  const writable = plan.agents.filter((a) => a.status === 'ready' && pendingCount(a) > 0);
  const [chosen, setChosen] = useState<Set<AgentId>>(() => new Set(writable.map((a) => a.id)));
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const total = writable.filter((a) => chosen.has(a.id)).reduce((n, a) => n + pendingCount(a), 0);

  async function apply() {
    setBusy(true);
    setError('');
    try {
      await onApply(Object.fromEntries(writable.filter((a) => chosen.has(a.id)).map((a) => [a.id, a.version])));
      onClose();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div>
      <ErrorText>{error}</ErrorText>
      <div className="max-h-[60dvh] space-y-3 overflow-y-auto">
        {plan.agents.map((a) => (
          <AgentSection
            key={a.id}
            plan={a}
            wording={wording}
            checked={chosen.has(a.id)}
            onToggle={(on) =>
              setChosen((prev) => {
                const next = new Set(prev);
                if (on) next.add(a.id);
                else next.delete(a.id);
                return next;
              })
            }
          />
        ))}
      </div>
      <p className="mt-3 text-xs text-muted">{wording.footer}</p>
      <div className="mt-4 flex justify-end gap-2">
        <Button onClick={onClose} autoFocus>
          {total ? 'Cancel' : 'Close'}
        </Button>
        {writable.length > 0 && (
          <Button variant="primary" onClick={apply} disabled={busy || total === 0}>
            {busy ? 'Writing…' : `Write ${total} ${total === 1 ? 'change' : 'changes'}`}
          </Button>
        )}
      </div>
    </div>
  );
}
