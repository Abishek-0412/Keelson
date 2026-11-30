# Connect your agent

Throughline runs as a local MCP server on stdio. Each repository gets its own
memory file at `<repo>/.throughline/memory.json`.

## Install

Pick one (Node.js 22 or newer):

```bash
# from a release tarball (what `npm pack` produces; nothing is downloaded)
npm i -g ./throughline-mcp-0.1.0.tgz

# or from a clone
git clone <this repo> ~/throughline && cd ~/throughline && npm ci && npm run build
alias throughline-mcp="node ~/throughline/packages/mcp/dist/cli.js"
```

## Register the server

Run these from your project folder.

**Claude Code**

```bash
claude mcp add throughline -- throughline-mcp --project-dir .
```

**Cursor** (`.cursor/mcp.json` in the project)

```json
{
  "mcpServers": {
    "throughline": { "command": "throughline-mcp", "args": ["--project-dir", "${workspaceFolder}"] }
  }
}
```

**VS Code / GitHub Copilot** (`.vscode/mcp.json`)

```json
{
  "servers": {
    "throughline": { "type": "stdio", "command": "throughline-mcp", "args": ["--project-dir", "${workspaceFolder}"] }
  }
}
```

**Any other stdio client:** command `throughline-mcp`, arguments
`--project-dir <absolute path to the repo>`. You can also set
`THROUGHLINE_PROJECT_DIR` instead of passing the argument.

## Review proposals

```bash
throughline-mcp ui --project-dir .      # http://127.0.0.1:4317/app/board
```

The page reads and writes the same file the agent uses and refreshes every
3 seconds. Clients that support MCP Apps also get an `open_board` tool that
shows the review board in the chat.

## Try the read-only demo endpoint

```bash
throughline-mcp site                    # http://127.0.0.1:8788/ and /mcp
```

Point a Streamable HTTP client at `http://127.0.0.1:8788/mcp`. It serves the
fictional Harbor API project with the four read tools only.

## Tools

| Tool               | Who sees it                | What it does                                                        |
| ------------------ | -------------------------- | ------------------------------------------------------------------- |
| `recall`           | agent                      | Best matches for a query, pinned and accepted first, as quoted data |
| `search_memory`    | agent                      | Like recall, with status filters                                    |
| `list_decisions`   | agent                      | Compact list without bodies                                         |
| `get_architecture` | agent                      | Notes grouped by stack, convention, constraint, other               |
| `remember`         | agent                      | Proposes a decision                                                 |
| `supersede`        | agent                      | Proposes a replacement for an accepted decision                     |
| `forget`           | agent                      | Asks a person to forget a decision                                  |
| `open_board`       | agent, MCP Apps hosts only | Shows the review board in the chat                                  |
| `review_decision`  | the board view only        | Accept or reject, as the person who pressed the button              |

## Troubleshooting

| Symptom                               | Fix                                                                            |
| ------------------------------------- | ------------------------------------------------------------------------------ |
| `Port 4317 is in use`                 | `throughline-mcp ui --port 4318`                                               |
| `Dashboard build not found`           | From a clone, run `npm run build` first                                        |
| Agent says the decision is "proposed" | Expected. Accept it in the dashboard                                           |
| `SECRET_BLOCKED`                      | Remove the credential from the text; store a pointer to where it lives instead |
| Nothing recalled                      | Check `--project-dir` points at the repo that has `.throughline/memory.json`   |
