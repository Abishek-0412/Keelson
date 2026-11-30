# Throughline

A shared, inspectable decision memory for AI coding agents, so Claude, Cursor,
Copilot and ChatGPT never start a session blank.

> Status: Phase 1 of 7. The core package (schemas, approval gate, ranking,
> secret scanning, JSON-file storage) is done and tested. The MCP server, web
> dashboard and hosted demo come next.

## Why not just Cursor or Claude memories?

- **Portable:** one project memory shared across every MCP client
- **Inspectable:** a plain JSON file and a decision board, not a hidden vendor file
- **Reviewed:** agent-written decisions stay *proposed* until a human accepts them

## Development

```bash
npm ci
npm test              # Vitest
npm run test:coverage # coverage gate: 80% lines
npm run typecheck
npm run build
```

## Layout

```
packages/core   schemas, domain rules, ranking, secret scanner, storage adapters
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
