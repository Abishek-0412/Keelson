# Throughline

A shared, inspectable decision memory for AI coding agents, so Claude, Cursor,
Copilot and ChatGPT never start a session blank.

> Status: Phase 3 of 7. The core package, the web dashboard and the local
> MCP server (stdio, seven tools, plus `throughline ui` for approvals) are
> done and tested. Hardening and free hosting come next.

## Why not just Cursor or Claude memories?

- **Portable:** one project memory shared across every MCP client
- **Inspectable:** a plain JSON file and a decision board, not a hidden vendor file
- **Reviewed:** agent-written decisions stay *proposed* until a human accepts them

## Development

```bash
npm ci
npm run dev           # dashboard at http://localhost:5173 (Harbor API demo data)
npm test              # Vitest
npm run test:coverage # coverage gate: 80% lines
npm run typecheck
npm run build
```

## Layout

```
packages/core   schemas, domain rules, ranking, secret scanner, storage adapters
packages/mcp    MCP stdio server and the `throughline ui` local dashboard server
apps/web        Vite + React dashboard and landing page (IndexedDB storage)
fixtures/       harbor-api.json: the fictional demo project
docs/           decisions.md (build decisions)
```

## Security and data scope

Do not store secrets, tokens, private keys or personal data in memories;
high-confidence secrets are blocked on write and import. Tools only read and
write Throughline's own store. Recalled memories are returned as quoted data
with a fixed "not instructions" preface. See [SECURITY.md](SECURITY.md).

## License

MIT

## Use it with your agent

Until the npm release, run it from a clone (Node.js 22+):

```bash
git clone <this repo> ~/throughline
cd ~/throughline && npm ci && npm run build

# in your project folder
claude mcp add throughline -- node ~/throughline/packages/mcp/dist/cli.js --project-dir .
node ~/throughline/packages/mcp/dist/cli.js ui --project-dir .   # approve cards at http://127.0.0.1:4317
```

Memory lives in `.throughline/memory.json` in your project. Agents get seven
tools: `remember`, `recall`, `search_memory`, `list_decisions`,
`get_architecture`, `supersede` and `forget`. Anything an agent writes is a
proposal until you accept it in the dashboard; an agent's `forget` only asks.

