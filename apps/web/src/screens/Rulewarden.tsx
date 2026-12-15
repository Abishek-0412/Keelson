import { useMemo, useState } from 'react';
import { ErrorText, PageHeader } from '../components/bits';
import { EnforcePanel } from '../components/rulewarden/EnforcePanel';
import { RemoveRuleDialog } from '../components/rulewarden/RemoveRuleDialog';
import { RepoPicker } from '../components/rulewarden/RepoPicker';
import { RuleEditor } from '../components/rulewarden/RuleEditor';
import { RuleSections } from '../components/rulewarden/RuleSections';
import { SetupCard } from '../components/rulewarden/SetupCard';
import { NeedsAppCard, OpenFolderCard } from '../components/rulewarden/StartCards';
import { errorMessage } from '../lib/format';
import { type Change, type RuleView, type RulewardenClient, rulewardenApi } from '../lib/rulewarden';
import { type ServersClient, serversApi } from '../lib/servers';
import { useStore } from '../lib/store';
import { useRulewarden } from '../lib/useRulewarden';

function Notice({ children }: { children: React.ReactNode }) {
  return (
    <>
      <PageHeader title="Rulewarden" />
      {children}
    </>
  );
}

type Editing = { open: false } | { open: true; view: RuleView | null };

function RulewardenPage({ api, servers }: { api: RulewardenClient; servers: ServersClient }) {
  const { notify } = useStore();
  const rw = useRulewarden(api);
  const [editing, setEditing] = useState<Editing>({ open: false });
  const [removing, setRemoving] = useState<RuleView | null>(null);

  /** Saves a change and confirms it; the editor shows its own errors, so this rethrows. */
  const save = async (c: Change, done: string) => {
    await rw.change(c);
    notify(done);
  };
  const report = (p: Promise<unknown>) => p.catch((e) => notify(errorMessage(e), 'error'));

  if (rw.repos?.length === 0)
    return (
      <Notice>
        <OpenFolderCard />
      </Notice>
    );
  const { state } = rw;

  return (
    <>
      <PageHeader title="Rulewarden" />
      <p className="mb-6 max-w-2xl text-sm text-muted">
        Rules that are checked on every commit, for people and AI agents. Switch them on or off, and add rules of your own.
      </p>
      <ErrorText>{rw.error}</ErrorText>
      {rw.repos && <RepoPicker repos={rw.repos} value={rw.repo} onChange={rw.setRepo} />}
      {state && !state.exists && (
        <SetupCard repo={rw.repo} busy={rw.busy} onSetup={() => report(rw.setup().then(() => notify('Created rulewarden.yaml')))} />
      )}
      {state?.error && (
        <ErrorText>{`rulewarden.yaml cannot be read, so it cannot be edited here until it is fixed: ${state.error}`}</ErrorText>
      )}
      {state?.exists && !state.error && (
        <RuleSections
          rules={state.rules}
          busy={rw.busy}
          onToggle={(v, on) => report(rw.change({ kind: 'toggle', id: v.id, enabled: on }))}
          onAllOn={() => report(save({ kind: 'all-on' }, 'Every rule is on'))}
          onAdd={() => setEditing({ open: true, view: null })}
          onEdit={(view) => setEditing({ open: true, view })}
          onRemove={setRemoving}
        />
      )}
      {state?.exists && (
        <EnforcePanel
          repo={rw.repo}
          hookInstalled={state.hookInstalled}
          installedVersion={state.updateNeeded ? state.installedVersion : undefined}
          servers={servers}
        />
      )}
      {editing.open && (
        <RuleEditor
          open
          editing={editing.view}
          onClose={() => setEditing({ open: false })}
          onSave={(rule) =>
            editing.view
              ? save({ kind: 'update', id: editing.view.id, rule }, `Saved ${rule.id}`)
              : save({ kind: 'add', rule }, `Added ${rule.id}`)
          }
        />
      )}
      <RemoveRuleDialog
        rule={removing}
        onClose={() => setRemoving(null)}
        onRemove={(id) => save({ kind: 'remove', id }, `Removed ${id}`)}
      />
    </>
  );
}

export function Rulewarden() {
  const { local } = useStore();
  const apis = useMemo(
    () => (local ? { api: rulewardenApi(local.token, local.fetch), servers: serversApi(local.token, local.fetch) } : null),
    [local],
  );
  return apis ? (
    <RulewardenPage {...apis} />
  ) : (
    <Notice>
      <NeedsAppCard />
    </Notice>
  );
}
