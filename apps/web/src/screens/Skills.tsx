import { type FormEvent, useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router';
import { AgentCard, StatusIcon } from '../components/AgentCard';
import { SyncDialog, type SyncWording } from '../components/SyncDialog';
import { Button, ErrorText, Field, PageHeader, inputClass } from '../components/bits';
import { errorMessage } from '../lib/format';
import { AGENTS, pendingCount } from '../lib/servers';
import { type LoadedSkills, type SkillsClient, type SkillsConfig, type SkillsPlan, skillsApi } from '../lib/skills';
import { useStore } from '../lib/store';

const WORDING: SyncWording = {
  conflict: (name) => (
    <>
      This agent already has its own skill named <code>{name}</code>, so sync leaves it alone. Rename one of them to share it.
    </>
  ),
  footer: (
    <>
      Sync only adds or removes links that point into your skill folders; it never edits or deletes a skill's files. Start a new agent
      session to pick up the changes.
    </>
  ),
};

function BrowserOnly() {
  return (
    <>
      <PageHeader title="Skills" />
      <section className="max-w-2xl rounded-xl border border-border bg-surface p-4 text-sm">
        <p className="mb-2">
          This page links your skill folders into Claude Code, Codex and Cursor, so every agent uses the same skills. It changes files on
          your computer, so it only works in the local dashboard:
        </p>
        <pre className="mb-2 overflow-x-auto rounded-md bg-bg p-2 text-xs">node packages/mcp/dist/cli.js ui</pre>
        <p className="text-muted">
          The same sync runs from the terminal with <code>throughline-mcp skills</code>. See the{' '}
          <Link to="/guide#share-skills-across-agents">guide</Link>.
        </p>
      </section>
    </>
  );
}

function AddSource({ onAdd }: { onAdd: (path: string) => Promise<void> }) {
  const [path, setPath] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!path.trim()) return;
    setBusy(true);
    setError('');
    try {
      await onAdd(path.trim());
      setPath('');
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }
  return (
    <form onSubmit={submit} className="mt-3 max-w-2xl">
      <Field label="Add a skill folder" hint="The full path of a folder that holds one sub-folder per skill, each with a SKILL.md.">
        <input
          className={`${inputClass} font-mono`}
          value={path}
          onChange={(e) => setPath(e.target.value)}
          placeholder="/home/you/projects/team/.claude/skills"
          spellCheck={false}
        />
      </Field>
      <ErrorText>{error}</ErrorText>
      <Button type="submit" disabled={busy || !path.trim()}>
        {busy ? 'Adding…' : 'Add folder'}
      </Button>
    </form>
  );
}

function SkillsPage({ api }: { api: SkillsClient }) {
  const { notify } = useStore();
  const [loaded, setLoaded] = useState<LoadedSkills | null>(null);
  const [plan, setPlan] = useState<SkillsPlan | null>(null);
  const [error, setError] = useState('');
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

  /** Saves a changed config; on a conflict it reloads so the next edit starts from the file. */
  const change = useCallback(
    async (mutate: (c: SkillsConfig) => void) => {
      if (!loaded) return;
      const next = structuredClone(loaded.config);
      mutate(next);
      try {
        await api.save(loaded.version, next);
      } catch (e) {
        if ((e as { conflict?: boolean }).conflict) {
          await refresh();
          throw new Error('skills.json changed outside this page. It has been reloaded; make your change again.');
        }
        throw e;
      }
      await refresh();
    },
    [api, loaded, refresh],
  );
  const inline = (mutate: (c: SkillsConfig) => void) => change(mutate).catch((e) => notify(errorMessage(e), 'error'));

  const pending = useMemo(() => plan?.agents.reduce((n, a) => n + (a.status === 'ready' ? pendingCount(a) : 0), 0) ?? 0, [plan]);

  if (!loaded || !plan) {
    return (
      <>
        <PageHeader title="Skills" />
        {error ? (
          <ErrorText>{error}</ErrorText>
        ) : (
          <p role="status" className="text-muted">
            Loading skills…
          </p>
        )}
      </>
    );
  }

  const { config, skills, skipped } = loaded;
  return (
    <>
      <PageHeader title="Skills">
        <Button variant="primary" onClick={() => setSyncOpen(true)}>
          {pending ? `Review and sync (${pending})` : 'Review sync'}
        </Button>
      </PageHeader>
      <p className="-mt-3 mb-5 max-w-3xl text-sm text-muted">
        Keep each skill in one place and link it into every agent. Editing a skill in its folder updates it for all agents at once. Folders
        are listed in <code>{loaded.file}</code>.
      </p>
      <ErrorText>{error}</ErrorText>

      <h2 className="sr-only">Agents</h2>
      <ul className="mb-2 grid gap-3 sm:grid-cols-3">
        {plan.agents.map((a) => (
          <AgentCard key={a.id} plan={a} />
        ))}
      </ul>
      <fieldset className="mb-6 flex flex-wrap items-center gap-x-4 text-sm">
        <legend className="sr-only">Agents that get the shared skills</legend>
        <span className="text-muted">Share with:</span>
        {AGENTS.map((a) => (
          <label key={a.id} className="flex min-h-11 items-center gap-2">
            <input
              type="checkbox"
              checked={config.agents.includes(a.id)}
              onChange={(e) =>
                inline((c) => {
                  c.agents = AGENTS.map((x) => x.id).filter((x) => (x === a.id ? e.target.checked : c.agents.includes(x)));
                })
              }
            />
            {a.label}
          </label>
        ))}
      </fieldset>

      <h2 className="mb-2 font-semibold">
        Skill folders <span className="font-normal text-muted">({config.sources.length})</span>
      </h2>
      {config.sources.length === 0 ? (
        <p className="text-sm text-muted">No folders yet. Add one below, for example a project's .claude/skills folder.</p>
      ) : (
        <ul className="space-y-2">
          {config.sources.map((source) => (
            <li key={source} className="flex items-center justify-between gap-2 rounded-xl border border-border bg-surface px-3 py-2">
              <code className="min-w-0 truncate text-sm" title={source}>
                {source}
              </code>
              <Button
                variant="ghost"
                aria-label={`Remove ${source}`}
                onClick={() =>
                  change((c) => {
                    c.sources = c.sources.filter((s) => s !== source);
                  })
                    .then(() => notify('Folder removed. Sync to take its skills out of your agents.'))
                    .catch((e) => notify(errorMessage(e), 'error'))
                }
              >
                Remove
              </Button>
            </li>
          ))}
        </ul>
      )}
      <AddSource
        onAdd={async (path) => {
          await change((c) => {
            c.sources.push(path);
          });
          notify('Folder added. Review and sync to link its skills into your agents.');
        }}
      />

      <h2 className="mt-6 mb-2 font-semibold">
        Skills <span className="font-normal text-muted">({skills.length})</span>
      </h2>
      {skills.length > 0 && (
        <ul className="grid gap-2 sm:grid-cols-2">
          {skills.map((s) => (
            <li key={s.name} className="min-w-0 rounded-xl border border-border bg-surface p-3">
              <code className="font-semibold">{s.name}</code>
              <p className={`mt-0.5 line-clamp-2 text-sm ${s.description ? 'text-muted' : 'text-warn'}`}>
                {s.description ?? 'No description in SKILL.md; agents may not know when to use it.'}
              </p>
              <p className="mt-1 truncate font-mono text-xs text-muted" title={s.source}>
                {s.source}
              </p>
            </li>
          ))}
        </ul>
      )}
      {skipped.length > 0 && (
        <section className="mt-4" aria-label="Not shared">
          <h3 className="mb-1 text-sm font-semibold">Not shared ({skipped.length})</h3>
          <ul className="space-y-1">
            {skipped.map((s) => (
              <li key={`${s.source}/${s.name}`} className="flex items-start gap-1.5 text-sm">
                <StatusIcon tone="error" />
                <span>
                  <code>{s.name || s.source}</code>: {s.reason}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}

      <SyncDialog
        open={syncOpen}
        plan={plan}
        wording={WORDING}
        onClose={() => setSyncOpen(false)}
        onApply={async (versions) => {
          try {
            const results = await api.apply(plan.configVersion, versions);
            const written = results.filter((r) => r.written > 0).map((r) => r.label);
            notify(written.length ? `Synced skills to ${written.join(', ')}. Start a new session to use them.` : 'Nothing to change');
          } catch (e) {
            if ((e as { conflict?: boolean }).conflict) {
              await refresh();
              throw new Error('A folder changed after this preview. The preview has been refreshed; review it and try again.');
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

export function Skills() {
  const { local } = useStore();
  const api = useMemo(() => (local ? skillsApi(local.token, local.fetch) : null), [local]);
  return api ? <SkillsPage api={api} /> : <BrowserOnly />;
}
