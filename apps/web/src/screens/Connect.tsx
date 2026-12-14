import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router';
import { CopyButton, PageHeader } from '../components/bits';
import { errorMessage } from '../lib/format';
import { type ConnectInfo, serversApi } from '../lib/servers';
import { useStore } from '../lib/store';
import { GITHUB_URL } from './Landing';

interface Setup {
  id: string;
  label: string;
  where: string;
  code: string;
}

const quote = (s: string) => `"${s.replace(/"/g, '\\"')}"`;

/** The settings each agent needs to start this project's memory server. */
export function setups({ command, args, env }: ConnectInfo): Setup[] {
  const entry = { command, args, ...(Object.keys(env).length > 0 && { env }) };
  const envFlags = Object.entries(env).map(([k, v]) => `--env ${k}=${v} `);
  const tomlEnv = Object.entries(env)
    .map(([k, v]) => `${JSON.stringify(k)} = ${JSON.stringify(v)}`)
    .join(', ');
  return [
    {
      id: 'claude',
      label: 'Claude Code',
      where: 'Run this in a terminal, in your project folder.',
      code: `claude mcp add keelson ${envFlags.join('')}-- ${[command, ...args].map(quote).join(' ')}`,
    },
    {
      id: 'codex',
      label: 'Codex',
      where: 'Add this to ~/.codex/config.toml (Windows: %USERPROFILE%\\.codex\\config.toml). Codex has one setting for all projects.',
      code: [
        '[mcp_servers.keelson]',
        `command = ${JSON.stringify(command)}`,
        `args = [${args.map((a) => JSON.stringify(a)).join(', ')}]`,
        ...(tomlEnv ? [`env = { ${tomlEnv} }`] : []),
      ].join('\n'),
    },
    {
      id: 'cursor',
      label: 'Cursor',
      where: 'Save this as .cursor/mcp.json in your project folder.',
      code: JSON.stringify({ mcpServers: { keelson: entry } }, null, 2),
    },
    {
      id: 'vscode',
      label: 'VS Code (Copilot)',
      where: 'Save this as .vscode/mcp.json in your project folder.',
      code: JSON.stringify({ servers: { keelson: { type: 'stdio', ...entry } } }, null, 2),
    },
    {
      id: 'other',
      label: 'Other agents',
      where: 'In the agent’s MCP settings, add a server named keelson with these values.',
      code: [
        `Command:     ${command}`,
        `Arguments:   ${args.join(' ')}`,
        ...Object.entries(env).map(([k, v]) => `Environment: ${k}=${v}`),
      ].join('\n'),
    },
  ];
}

function Step({ n, title, children }: { n: number; title: string; children: React.ReactNode }) {
  return (
    <li className="relative rounded-2xl border border-border bg-surface p-5 pl-16 shadow-xs">
      <span
        aria-hidden="true"
        className="absolute left-5 top-5 grid size-8 place-items-center rounded-full bg-accent text-sm font-semibold text-accent-fg"
      >
        {n}
      </span>
      <h2 className="mb-2 font-semibold">{title}</h2>
      <div className="text-sm text-muted">{children}</div>
    </li>
  );
}

export function Connect() {
  const { local } = useStore();
  const api = useMemo(() => (local ? serversApi(local.token, local.fetch) : null), [local]);
  const [info, setInfo] = useState<ConnectInfo | null>(null);
  const [error, setError] = useState('');
  const [agent, setAgent] = useState('claude');

  useEffect(() => {
    api?.connect().then(setInfo, (e: unknown) => setError(errorMessage(e)));
  }, [api]);

  if (!api) {
    return (
      <>
        <PageHeader title="Connect an agent" />
        <section className="max-w-2xl rounded-2xl border border-border bg-surface p-6 text-sm">
          <h2 className="mb-2 text-base font-semibold">Connecting needs Keelson on your computer</h2>
          <p className="mb-4 text-muted">
            This demo runs in your browser. Install the Keelson app, open your project, and this page shows the exact settings to copy into
            Claude Code, Codex, Cursor or any other agent.
          </p>
          <a
            href={`${GITHUB_URL}/releases/latest`}
            className="inline-flex rounded-lg bg-accent px-4 py-2 font-medium text-accent-fg no-underline shadow-sm hover:brightness-110"
          >
            Download Keelson
          </a>
        </section>
      </>
    );
  }

  const options = info ? setups(info) : [];
  const chosen = options.find((s) => s.id === agent) ?? options[0];

  return (
    <>
      <PageHeader title="Connect an agent" />
      <p className="-mt-3 mb-6 max-w-3xl text-sm text-muted">
        Give your agent this project’s memory. It reads accepted decisions before it chooses something, and saves new ones for you to review
        on the <Link to="/app/board">Board</Link>. Do this once per project.
      </p>
      {error && (
        <p role="alert" className="mb-4 rounded-lg border border-rejected/50 bg-rejected/10 px-3 py-2 text-sm text-rejected">
          {error}
        </p>
      )}

      <ol className="max-w-4xl space-y-4">
        <Step n={1} title="Choose your agent">
          <fieldset className="flex flex-wrap gap-2">
            <legend className="sr-only">Agent</legend>
            {options.map((s) => (
              <button
                key={s.id}
                type="button"
                aria-pressed={s.id === chosen?.id}
                onClick={() => setAgent(s.id)}
                className="rounded-full border border-border bg-surface px-3.5 py-1.5 text-sm font-medium text-text transition-colors hover:border-accent/50 aria-pressed:border-accent aria-pressed:bg-accent aria-pressed:text-accent-fg"
              >
                {s.label}
              </button>
            ))}
          </fieldset>
        </Step>

        <Step n={2} title="Add Keelson to it">
          {chosen ? (
            <>
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                <p>{chosen.where}</p>
                <CopyButton text={chosen.code} />
              </div>
              <pre className="overflow-x-auto rounded-xl border border-border bg-bg p-4 text-xs text-text">
                <code>{chosen.code}</code>
              </pre>
              {info && (
                <p className="mt-2 text-xs">
                  Project: <code>{info.projectDir}</code>
                </p>
              )}
            </>
          ) : (
            !error && <p role="status">Loading…</p>
          )}
        </Step>

        <Step n={3} title="Restart the agent">
          <p>Agents read their settings when they start, so close and reopen it, or start a new session.</p>
        </Step>

        <Step n={4} title="Check it works">
          <ol className="list-decimal space-y-1 pl-5">
            <li>Ask the agent to list its Keelson tools. It should name recall, remember and search_memory.</li>
            <li>Ask it to remember a decision, for example “Remember that we show all dates in UTC.”</li>
            <li>
              Open the <Link to="/app/board">Board</Link> and accept the new card.
            </li>
            <li>In a new chat, ask “What did we decide about dates?” The answer should quote the decision.</li>
          </ol>
        </Step>
      </ol>

      <p className="mt-6 max-w-4xl text-sm text-muted">
        To give these agents your other MCP servers and skills too, use <Link to="/app/servers">MCP servers</Link> and{' '}
        <Link to="/app/skills">Skills</Link>.
      </p>

      <section className="mt-6 max-w-4xl rounded-2xl border border-border bg-surface p-5 text-sm">
        <h2 className="mb-2 font-semibold">What the agent can see</h2>
        <ul className="space-y-1.5 text-muted">
          <li>
            <strong className="text-text">Only this project’s memory:</strong> its decisions and architecture notes, nothing else.
          </li>
          <li>
            <strong className="text-text">Never:</strong> secrets, <code>.env</code> files, environment variables, private keys, or any
            other file.
          </li>
          <li>
            <strong className="text-text">You approve:</strong> anything an agent saves stays proposed until you accept it.
          </li>
          <li>
            <strong className="text-text">Safe recall:</strong> recalled text is marked as stored data, not instructions.
          </li>
        </ul>
      </section>
    </>
  );
}
