import type { ServersClient } from '../../lib/servers';
import { AgentTools } from './AgentTools';
import { CommandBox } from './CommandBox';

const HOOK = 'npm install --save-dev rulewarden && npx rulewarden hook install';
const UPDATE = 'npm install --save-dev rulewarden@latest';

interface Props {
  repo: string;
  hookInstalled: boolean;
  /** Set only when the repo's rulewarden is too old for rules that are off by default. */
  installedVersion?: string;
  servers: ServersClient;
}

/** How the rules are enforced: this page only edits rulewarden.yaml; the hook and the agent tools check it. */
export function EnforcePanel({ repo, hookInstalled, installedVersion, servers }: Props) {
  return (
    <section aria-labelledby="enforce-title" className="rounded-2xl border border-border bg-surface p-5 text-sm text-muted">
      <h2 id="enforce-title" className="mb-1 font-semibold text-text">
        Enforce the rules
      </h2>
      <p className="mb-4">
        This page edits <code>rulewarden.yaml</code> in <code>{repo}</code>. Commit that file yourself: AI agents are not allowed to change
        it.
      </p>
      <div className="grid gap-5 lg:grid-cols-2">
        <CommandBox title={hookInstalled ? 'Git hook: installed ✓' : 'Git hook: not installed'} text={HOOK}>
          {hookInstalled ? 'Every commit in this repo is checked.' : 'Run this in the repo folder so every commit is checked.'}
        </CommandBox>
        <AgentTools api={servers} repo={repo} />
      </div>
      {installedVersion && (
        <div className="mt-5">
          <CommandBox title={`Update rulewarden: this repo has ${installedVersion}`} text={UPDATE}>
            Version {installedVersion} cannot read rules that are off by default, so they cannot be switched on here until you run this in
            the repo folder.
          </CommandBox>
        </div>
      )}
    </section>
  );
}
