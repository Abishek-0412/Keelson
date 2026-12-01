import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router';
import { ConfirmDialog } from '../components/dialogs';
import { type EditTarget, ServerEditor } from '../components/ServerEditor';
import { SyncDialog } from '../components/SyncDialog';
import { Button, ErrorText, PageHeader } from '../components/bits';
import { errorMessage } from '../lib/format';
import {
  AGENTS,
  type AgentId,
  type AgentPlan,
  type Loaded,
  type ServerSpec,
  type ServersClient,
  type ServersConfig,
  type SyncPlan,
  conflictCount,
  pendingCount,
  placeholders,
  serversApi,
  signsInItself,
  summary,
} from '../lib/servers';
import { useStore } from '../lib/store';

type Tone = 'ok' | 'pending' | 'off' | 'error';

/** Status is always icon + words, never colour alone. */
function StatusIcon({ tone }: { tone: Tone }) {
  const path = {
    ok: 'M3.5 8.5l3 3 6-7',
    pending: 'M8 4.5v4l2.5 1.5',
    off: 'M4 8h8',
    error: 'M8 4v5M8 11.5v.5',
  }[tone];
  const color = { ok: 'text-accepted', pending: 'text-proposed', off: 'text-muted', error: 'text-rejected' }[tone];
  return (
    <svg viewBox="0 0 16 16" className={`size-4 shrink-0 ${color}`} aria-hidden="true">
      <circle cx="8" cy="8" r="7" fill="none" stroke="currentColor" strokeWidth="1.25" opacity={tone === 'off' ? 0.6 : 0.35} />
      <path d={path} fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function agentStatus(p: AgentPlan): { tone: Tone; text: string } {
  if (p.status === 'not-installed') return { tone: 'off', text: 'Not found on this computer' };
  if (p.status === 'unreadable') return { tone: 'error', text: "Can't read its config" };
  const pending = pendingCount(p);
  const skipped = conflictCount(p);
  const parts = [pending ? `${pending} ${pending === 1 ? 'change' : 'changes'} to write` : 'In sync'];
  if (skipped) parts.push(`${skipped} skipped`);
  return { tone: pending ? 'pending' : skipped ? 'error' : 'ok', text: parts.join(' · ') };
}

function AgentCard({ plan }: { plan: AgentPlan }) {
  const s = agentStatus(plan);
  return (
    <li className="min-w-0 rounded-xl border border-border bg-surface p-3" data-testid={`agent-${plan.id}`}>
      <p className="font-semibold">{plan.label}</p>
      <p className="mt-1 flex items-center gap-1.5 text-sm">
        <StatusIcon tone={s.tone} />
        {s.text}
      </p>
      <p className="mt-1 truncate font-mono text-xs text-muted" title={plan.file}>
        {plan.file}
      </p>
    </li>
  );
}

function ServerCard({
  name,
  spec,
  secrets,
  onToggleAgent,
  onToggleEnabled,
  onEdit,
  onRemove,
}: {
  name: string;
  spec: ServerSpec;
  secrets: string[];
  onToggleAgent: (id: AgentId, on: boolean) => void;
  onToggleEnabled: (on: boolean) => void;
  onEdit: () => void;
  onRemove: () => void;
}) {
  const missing = placeholders(spec).filter((n) => !secrets.includes(n));
  const titleId = `server-${name}`;
  return (
    <li className={`rounded-xl border border-border bg-surface p-4 ${spec.enabled ? '' : 'opacity-70'}`} aria-labelledby={titleId}>
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <h3 id={titleId} className="flex flex-wrap items-center gap-2">
            <code className="text-base font-semibold">{name}</code>
            <span className="rounded border border-border px-1.5 text-xs text-muted">
              {spec.transport === 'stdio' ? 'Local command' : 'Remote URL'}
            </span>
            {!spec.enabled && <span className="rounded border border-border px-1.5 text-xs text-muted">Off</span>}
          </h3>
          {spec.description && <p className="mt-0.5 text-sm text-muted">{spec.description}</p>}
        </div>
        <div className="flex shrink-0 gap-1">
          <Button variant="ghost" onClick={onEdit} aria-label={`Edit ${name}`}>
            Edit
          </Button>
          <Button variant="ghost" onClick={onRemove} aria-label={`Remove ${name}`}>
            Remove
          </Button>
        </div>
      </div>

      <p className="mt-2 overflow-x-auto rounded-md bg-bg px-2.5 py-1.5 font-mono text-xs whitespace-nowrap">{summary(spec)}</p>
      {signsInItself(spec) && <p className="mt-1 text-xs text-muted">Each agent connects directly and signs in the first time.</p>}

      <fieldset className="mt-2 flex flex-wrap items-center gap-x-4 text-sm">
        <legend className="sr-only">Agents and status for {name}</legend>
        {AGENTS.map((a) => (
          <label key={a.id} className="flex min-h-11 items-center gap-2">
            <input type="checkbox" checked={spec.agents.includes(a.id)} onChange={(e) => onToggleAgent(a.id, e.target.checked)} />
            {a.label}
          </label>
        ))}
        <label className="ml-auto flex min-h-11 items-center gap-2">
          <input type="checkbox" checked={spec.enabled} onChange={(e) => onToggleEnabled(e.target.checked)} />
          On
        </label>
      </fieldset>

      {missing.length > 0 && (
        <p className="mt-1 flex items-start gap-1.5 rounded-md border border-warn/50 bg-warn/10 px-2.5 py-1.5 text-xs">
          <StatusIcon tone="pending" />
          <span>
            {missing.map((m, i) => (
              <span key={m}>
                {i > 0 && ', '}
                <code>{m}</code>
              </span>
            ))}{' '}
            {missing.length === 1 ? 'is' : 'are'} not in secrets.env. Add {missing.length === 1 ? 'it' : 'them'} there, or set{' '}
            {missing.length === 1 ? 'it' : 'them'} in each agent's environment.
          </span>
        </p>
      )}
    </li>
  );
}

function BrowserOnly() {
  return (
    <>
      <PageHeader title="MCP servers" />
      <section className="max-w-2xl rounded-xl border border-border bg-surface p-4 text-sm">
        <p className="mb-2">
          This page keeps one list of MCP servers (PostgreSQL, CloudWatch, Linear and the rest) and writes it into Claude Code, Codex and
          Cursor for you. It edits files on your computer, so it only works in the local dashboard:
        </p>
        <pre className="mb-2 overflow-x-auto rounded-md bg-bg p-2 text-xs">node packages/mcp/dist/cli.js ui</pre>
        <p className="text-muted">
          The same sync runs from the terminal with <code>throughline-mcp sync</code>. See the{' '}
          <Link to="/guide#share-mcp-servers-across-agents">guide</Link>.
        </p>
      </section>
    </>
  );
}

const clone = (c: ServersConfig): ServersConfig => structuredClone(c);

function ServersPage({ api }: { api: ServersClient }) {
  const { notify } = useStore();
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [plan, setPlan] = useState<SyncPlan | null>(null);
  const [error, setError] = useState('');
  const [editing, setEditing] = useState<EditTarget | null>(null);
  const [removing, setRemoving] = useState<string | null>(null);
  const [syncOpen, setSyncOpen] = useState(false);

  const refresh = useCallback(async () => {
    try {
      const [l, p] = await Promise.all([api.load(), api.plan()]);
      setLoaded(l);
      setPlan(p);
      setError('');
    } catch (e) {
      setError(errorMessage(e));
    }
  }, [api]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  /** Saves a changed list; on a conflict it reloads so the next edit starts from the file. */
  const change = useCallback(
    async (mutate: (c: ServersConfig) => void) => {
      if (!loaded) return;
      const next = clone(loaded.config);
      mutate(next);
      try {
        await api.save(loaded.version, next);
      } catch (e) {
        if ((e as { conflict?: boolean }).conflict) {
          await refresh();
          throw new Error('servers.json changed outside this page. It has been reloaded; make your change again.');
        }
        throw e;
      }
      await refresh();
    },
    [api, loaded, refresh],
  );

  const inline = (mutate: (c: ServersConfig) => void) => change(mutate).catch((e) => notify(errorMessage(e), 'error'));

  const names = useMemo(() => Object.keys(loaded?.config.servers ?? {}).sort(), [loaded]);
  const pending = plan?.agents.reduce((n, a) => n + (a.status === 'ready' ? pendingCount(a) : 0), 0) ?? 0;

  if (!loaded || !plan) {
    return (
      <>
        <PageHeader title="MCP servers" />
        {error ? (
          <ErrorText>{error}</ErrorText>
        ) : (
          <p role="status" className="text-muted">
            Loading servers…
          </p>
        )}
      </>
    );
  }

  return (
    <>
      <PageHeader title="MCP servers">
        <Button onClick={() => setEditing({ name: null, spec: null })}>Add server</Button>
        <Button variant="primary" onClick={() => setSyncOpen(true)}>
          {pending ? `Review and sync (${pending})` : 'Review sync'}
        </Button>
      </PageHeader>
      <p className="-mt-3 mb-5 max-w-3xl text-sm text-muted">
        One list for every agent on this computer. Edit it here, then sync to write it into each agent's config. Saved in{' '}
        <code>{loaded.file}</code>.
      </p>
      <ErrorText>{error}</ErrorText>
      {loaded.secretsError && <ErrorText>{loaded.secretsError}</ErrorText>}

      <h2 className="sr-only">Agents</h2>
      <ul className="mb-6 grid gap-3 sm:grid-cols-3">
        {plan.agents.map((a) => (
          <AgentCard key={a.id} plan={a} />
        ))}
      </ul>

      <h2 className="mb-2 font-semibold">
        Servers <span className="font-normal text-muted">({names.length})</span>
      </h2>
      {names.length === 0 ? (
        <div className="rounded-xl border border-dashed border-border p-6 text-center">
          <p className="font-medium">No servers yet</p>
          <p className="mx-auto mt-1 max-w-md text-sm text-muted">
            Add PostgreSQL, CloudWatch, New Relic, Linear, Notion or any other MCP server once, and every agent gets it.
          </p>
          <Button variant="primary" className="mt-3" onClick={() => setEditing({ name: null, spec: null })}>
            Add your first server
          </Button>
        </div>
      ) : (
        <ul className="space-y-3">
          {names.map((name) => {
            const spec = loaded.config.servers[name] as ServerSpec;
            return (
              <ServerCard
                key={name}
                name={name}
                spec={spec}
                secrets={loaded.secrets}
                onEdit={() => setEditing({ name, spec })}
                onRemove={() => setRemoving(name)}
                onToggleEnabled={(on) =>
                  inline((c) => {
                    (c.servers[name] as ServerSpec).enabled = on;
                  })
                }
                onToggleAgent={(id, on) =>
                  inline((c) => {
                    const s = c.servers[name] as ServerSpec;
                    s.agents = on
                      ? AGENTS.map((a) => a.id).filter((x) => x === id || s.agents.includes(x))
                      : s.agents.filter((x) => x !== id);
                  })
                }
              />
            );
          })}
        </ul>
      )}

      <ServerEditor
        target={editing}
        presets={loaded.presets}
        takenNames={names}
        onClose={() => setEditing(null)}
        onSave={async (name, spec, previous) => {
          await change((c) => {
            if (previous && previous !== name) delete c.servers[previous];
            c.servers[name] = spec;
          });
          notify(previous ? `Saved ${name}` : `Added ${name}. Review and sync to send it to your agents.`);
        }}
      />
      <ConfirmDialog
        open={removing !== null}
        title={`Remove ${removing}?`}
        confirmLabel="Remove"
        danger
        onClose={() => setRemoving(null)}
        onConfirm={async () => {
          const name = removing as string;
          await change((c) => {
            delete c.servers[name];
          });
          notify(`Removed ${name}. Sync to take it out of your agents.`);
        }}
      >
        <p>It leaves this list now. Agents keep it until the next sync, which removes it from their configs.</p>
      </ConfirmDialog>
      <SyncDialog
        open={syncOpen}
        plan={plan}
        onClose={() => setSyncOpen(false)}
        onApply={async (versions) => {
          try {
            const results = await api.apply(plan.configVersion, versions);
            const written = results.filter((r) => r.written > 0).map((r) => r.label);
            notify(
              written.length
                ? `Synced ${written.join(', ')}. Restart ${written.length === 1 ? 'it' : 'them'} to load the changes.`
                : 'Nothing to write',
            );
          } catch (e) {
            if ((e as { conflict?: boolean }).conflict) {
              await refresh();
              throw new Error('A file changed after this preview. The preview has been refreshed; review it and try again.');
            }
            throw e;
          } finally {
            await refresh();
          }
        }}
      />
    </>
  );
}

export function Servers() {
  const { local } = useStore();
  const api = useMemo(() => (local ? serversApi(local.token, local.fetch) : null), [local]);
  return api ? <ServersPage api={api} /> : <BrowserOnly />;
}
