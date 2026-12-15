<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/brand/keelson-monochrome.png">
    <img src="assets/brand/keelson-lockup.png" alt="Keelson" width="420">
  </picture>
</p>

# Keelson

A shared, inspectable decision memory for AI coding agents, so Claude, Cursor,
Copilot and ChatGPT never start a session blank.

> Status: desktop app for Ubuntu and Windows on the
> [releases page](https://github.com/Abishek-0412/Keelson/releases/latest),
> with automatic updates. It also shares MCP servers and skills across
> agents, sets up [Rulewarden](https://www.npmjs.com/package/rulewarden)
> rules checked on every commit, and shows each page's setup steps, with
> screenshots behind the **i** button.

```mermaid
flowchart LR
  agents["Claude Code / Cursor / Copilot"] -- "recall, remember (proposes)" --> mcp["keelson-mcp"]
  mcp <--> file[(".keelson/memory.json")]
  you([You]) -- "accept / reject" --> ui["keelson-mcp ui<br/>127.0.0.1:4317"]
  ui <--> file
```

## Documentation

| Doc                                                      | What's in it                                                                      |
| -------------------------------------------------------- | --------------------------------------------------------------------------------- |
| [docs/overview.html](docs/overview.html)                 | One-page visual overview of the project (open in a browser)                       |
| [docs/desktop.md](docs/desktop.md)                       | Install the desktop app on Ubuntu or Windows, and build its installers            |
| [docs/how-to-run.md](docs/how-to-run.md)                 | Install, run, connect agents, share MCP servers and skills, how it works          |
| [docs/connect-cli-agents.md](docs/connect-cli-agents.md) | Copy-paste setup for Claude Code, Codex and Cursor CLI, shared servers and skills |
| [docs/connect-any-agent.md](docs/connect-any-agent.md)   | Common steps to connect any MCP agent, including shared servers and skills        |
| [docs/connect.md](docs/connect.md)                       | Install, register with each client, tools, troubleshooting                        |
| [docs/architecture.md](docs/architecture.md)             | System and package diagrams, data model, lifecycle, storage design                |
| [docs/workflows.md](docs/workflows.md)                   | Sequence diagrams for every flow, with failure cases                              |
| [docs/scenarios.md](docs/scenarios.md)                   | Use cases and Given/When/Then scenarios, each mapped to its test                  |
| [docs/security.md](docs/security.md)                     | Threat model, controls, the MCP App trust assumption, known limits                |
| [docs/decisions.md](docs/decisions.md)                   | Build decisions that closed the gaps in the original brief                        |

## Why not just Cursor or Claude memories?

- **Portable:** one project memory shared across every MCP client
- **Inspectable:** a plain JSON file and a decision board, not a hidden vendor file
- **Reviewed:** agent-written decisions stay _proposed_ until a human accepts them
- **Fresh (optional):** set a retention period and decisions nobody changes or recalls are deleted; pinned ones stay
- **One setup for every agent:** share MCP servers (secrets kept out of agent configs) and skill folders with Claude Code, Codex and Cursor

## Development

```bash
npm ci
npm run dev           # dashboard at http://localhost:5173 (Harbor API demo data)
npm test              # Vitest
npm run test:coverage # coverage gate: 80% lines
npm run typecheck
npm run build
npm run test:e2e      # real Chrome: demo, phone layout, ui under CSP, MCP App board
npm run test:pack     # npm pack, install the tarball in a temp folder, drive the CLI
npm run ui -- --project-dir .   # local dashboard over this repo's memory file
npm run desktop -- ~/code/app   # desktop app: the dashboard in its own window
npm run desktop:linux           # desktop installers (AppImage, .deb); desktop:win on Windows
npm run site          # public site + read-only /mcp at http://127.0.0.1:8788
```

## Layout

```
packages/core   schemas, domain rules, ranking, secret scanner, storage adapters
packages/mcp    MCP server (stdio), `ui` and `site` servers, read-only /mcp, review board MCP App (app/),
                shared MCP servers and skills for every agent (src/servers/)
apps/web        Vite + React dashboard and landing page (IndexedDB storage)
apps/desktop    Electron app: runs the dashboard server in-process and shows it in a window
fixtures/       harbor-api.json: the fictional demo project
docs/           architecture, workflows, scenarios, security, connect, decisions
scripts/        pack-check.sh (installs and drives the packed CLI)
```

## Security and data scope

Do not store secrets, tokens, private keys or personal data in memories;
high-confidence secrets are blocked on write and import. Tools only read and
write Keelson's own store. Recalled memories are returned as quoted data
with a fixed "not instructions" preface. See [SECURITY.md](SECURITY.md).

## License

MIT

## Use it with your agent

```bash
npm i -g ./keelson-mcp-0.1.0.tgz            # from `npm pack -w keelson-mcp`, or use a clone
claude mcp add keelson -- keelson-mcp --project-dir .
keelson-mcp ui --project-dir .               # approve proposals at http://127.0.0.1:4317
```

Cursor, VS Code and other clients: see [docs/connect.md](docs/connect.md).
