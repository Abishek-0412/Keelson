import { Link } from 'react-router';
import { CopyButton, PageHeader } from '../components/bits';
import { GITHUB_URL } from './Landing';

/** Cursor and VS Code expand this to the open folder; it is their variable, not a JS template. */
// biome-ignore lint/suspicious/noTemplateCurlyInString: literal editor variable
const WORKSPACE = '${workspaceFolder}';

export const SNIPPETS = {
  claude: 'claude mcp add throughline -- npx -y throughline-mcp --project-dir .',
  cursor: JSON.stringify(
    { mcpServers: { throughline: { command: 'npx', args: ['-y', 'throughline-mcp', '--project-dir', WORKSPACE] } } },
    null,
    2,
  ),
  vscode: JSON.stringify(
    { servers: { throughline: { type: 'stdio', command: 'npx', args: ['-y', 'throughline-mcp', '--project-dir', WORKSPACE] } } },
    null,
    2,
  ),
  ui: 'npx -y throughline-mcp ui --project-dir .',
  http: 'http://127.0.0.1:8788/mcp',
  clone: [
    `git clone ${GITHUB_URL} ~/throughline`,
    'cd ~/throughline && npm ci && npm run build',
    '',
    '# then, in your project folder:',
    'claude mcp add throughline -- node ~/throughline/packages/mcp/dist/cli.js --project-dir .',
    'node ~/throughline/packages/mcp/dist/cli.js ui --project-dir .',
  ].join('\n'),
};

function Snippet({ title, where, code }: { title: string; where: string; code: string }) {
  return (
    <section className="mb-5 rounded-xl border border-border bg-surface p-4">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="font-semibold">{title}</h2>
          <p className="text-xs text-muted">{where}</p>
        </div>
        <CopyButton text={code} label={`Copy`} />
      </div>
      <pre className="overflow-x-auto rounded-md bg-bg p-3 text-xs">
        <code>{code}</code>
      </pre>
    </section>
  );
}

export function Connect() {
  return (
    <>
      <PageHeader title="Connect an agent" />
      <p className="mb-2 max-w-2xl text-sm">
        The local MCP server stores memory in <code>.throughline/memory.json</code> inside your repo. It needs no account and no network.
      </p>
      <p className="mb-5 max-w-2xl text-sm text-muted">
        The npm package is published with the v0.1.0 release. Until then, use the <a href="#from-a-clone">clone setup</a> at the end of this
        page; it runs the same server. For every client, how it works and troubleshooting, see the{' '}
        <Link to="/guide">full how-to-run guide</Link>.
      </p>

      <Snippet title="Claude Code" where="Run in your project folder" code={SNIPPETS.claude} />
      <Snippet title="Cursor" where=".cursor/mcp.json" code={SNIPPETS.cursor} />
      <Snippet title="VS Code (Copilot)" where=".vscode/mcp.json" code={SNIPPETS.vscode} />
      <Snippet title="Approve cards locally" where="Opens this dashboard on 127.0.0.1 over the same memory file" code={SNIPPETS.ui} />
      <Snippet
        title="Read-only demo endpoint"
        where="Streamable HTTP over the Harbor API demo, no writes. Start it with `throughline-mcp site`."
        code={SNIPPETS.http}
      />
      <div id="from-a-clone">
        <Snippet title="From a clone (works today)" where="Needs Node.js 22 or newer" code={SNIPPETS.clone} />
      </div>

      <section className="mb-5">
        <h2 className="mb-2 font-semibold">Check it works</h2>
        <ol className="list-decimal space-y-1 pl-5 text-sm">
          <li>Start your client; the server starts with it.</li>
          <li>Ask it to list Throughline tools: remember, recall, search_memory, list_decisions, get_architecture, supersede, forget.</li>
          <li>Ask it to remember a decision, then open the dashboard and accept the new card on the board.</li>
          <li>In a new chat, ask “What did we decide about …?” and check the answer cites the decision id.</li>
        </ol>
      </section>

      <section className="rounded-xl border border-border bg-surface p-4 text-sm">
        <h2 className="mb-2 font-semibold">Data scope</h2>
        <p className="mb-2">
          <strong>Tools can see:</strong> this project's decisions and architecture notes, and nothing else.
        </p>
        <p className="mb-2">
          <strong>Tools never read or return:</strong> secrets, <code>.env</code> files, environment variables, private keys, email,
          compensation, or any file outside the memory file.
        </p>
        <p className="mb-2">
          <strong>Approval gate:</strong> anything an agent writes is Proposed until a person accepts it.
        </p>
        <p>
          <strong>Recall safety:</strong> recalled text is returned as quoted data with a note that it is not an instruction.
        </p>
      </section>
    </>
  );
}
