import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { RULEWARDEN_MCP, addRulewarden, rulewardenAdded } from '../../lib/agentTools';
import { errorMessage } from '../../lib/format';
import type { ServersClient } from '../../lib/servers';
import { Button } from '../bits';
import { CommandBox } from './CommandBox';

type Status = 'loading' | 'missing' | 'added';

/** A Codex server name for one repo, so it never clashes with the synced `rulewarden` entry. */
const codexName = (repo: string) => `rulewarden-${repo === '.' ? 'project' : repo.toLowerCase().replace(/[^a-z0-9-]+/g, '-')}`;

/** Codex may start MCP servers outside the repo; this points one at the repo by its full path. */
function CodexFallback({ repo }: { repo: string }) {
  return (
    <details className="mt-3">
      <summary className="cursor-pointer font-medium text-text">Codex does not see the rules?</summary>
      <div className="mt-2">
        <CommandBox title="Add it for this repo" text={`codex mcp add ${codexName(repo)} -- npx -y ${RULEWARDEN_MCP} --repo "$(pwd)"`}>
          Codex may start servers outside the repo, so the shared entry cannot find rulewarden.yaml. Run this in the <code>{repo}</code>{' '}
          folder once; it points Codex at this repo by its full path.
        </CommandBox>
      </div>
    </details>
  );
}

/** Puts the Rulewarden MCP server in the shared server list, so every agent gets it on the next sync. */
export function AgentTools({ api, repo }: { api: ServersClient; repo: string }) {
  const [status, setStatus] = useState<Status>('loading');
  const [error, setError] = useState('');

  useEffect(() => {
    rulewardenAdded(api).then(
      (added) => setStatus(added ? 'added' : 'missing'),
      (e) => setError(errorMessage(e)),
    );
  }, [api]);

  async function add() {
    setError('');
    try {
      await addRulewarden(api);
      setStatus('added');
    } catch (e) {
      setError(errorMessage(e));
    }
  }

  return (
    <div>
      <p className="font-medium text-text">{status === 'added' ? 'Agent tools: added ✓' : 'Agent tools: not added'}</p>
      <p className="mb-2">
        Lets Claude Code, Codex and Cursor read the rules before they edit and check their own changes. Each agent uses the rules of the
        repo it works in.
      </p>
      {error && (
        <p role="alert" className="mb-2 text-rejected">
          {error}
        </p>
      )}
      {status === 'added' ? (
        <Link to="/app/servers" className="font-medium text-accent hover:underline">
          Review and sync on MCP servers →
        </Link>
      ) : status === 'missing' ? (
        <Button variant="primary" onClick={add}>
          Add to my agents
        </Button>
      ) : (
        !error && <p>Checking…</p>
      )}
      <CodexFallback repo={repo} />
    </div>
  );
}
