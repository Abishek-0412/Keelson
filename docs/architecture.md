# Architecture

Throughline is a decision memory that several coding agents share, with a
person approving what counts. This page covers the system design: the parts,
how they talk, the data model and the storage design. For step-by-step flows
see [workflows.md](workflows.md); for the cases and scenarios each part
handles, see [scenarios.md](scenarios.md); for the threat model, see
[security.md](security.md).

## System context

```mermaid
flowchart LR
  subgraph People
    dev([Developer])
  end
  subgraph Agents["Coding agents (MCP clients)"]
    cc[Claude Code]
    cur[Cursor]
    other[Any MCP client]
  end
  subgraph Local["Your machine"]
    mcp["throughline-mcp<br/>(stdio MCP server)"]
    ui["throughline-mcp ui<br/>127.0.0.1:4317"]
    file[(".throughline/memory.json<br/>0600, one per repo")]
  end
  subgraph Public["Public demo (static hosting, or `site` locally)"]
    site["Dashboard + landing<br/>browser storage"]
    ro["/mcp read-only<br/>Harbor API demo"]
  end

  cc & cur & other -- "stdio: recall, remember, ..." --> mcp
  mcp <--> file
  ui <--> file
  dev -- "accept / reject / edit" --> ui
  dev -. "try the demo" .-> site
  other -. "Streamable HTTP, read tools only" .-> ro
```

- An agent can only **propose**. A person accepts in the dashboard
  (`throughline-mcp ui`) or in the review board MCP App.
- One memory file per repository, chosen when the server starts with
  `--project-dir`. Tools never take a project id, so an agent cannot reach
  another project's memory.
- The public demo never sees real data. The dashboard stores data in the
  visitor's browser, and the read-only `/mcp` serves a fixed sample project.

## Packages

```mermaid
flowchart TB
  subgraph core["packages/core (no I/O except core/node)"]
    schemas["schemas.ts<br/>Zod schemas, LIMITS"]
    memory["memory.ts<br/>Memory: domain rules, approval gate"]
    search["search.ts<br/>ranking"]
    secrets["secrets.ts<br/>secret + injection scanner"]
    fmt["agent-format.ts<br/>quoted output for agents"]
    adapter["adapter.ts<br/>StorageAdapter, InMemoryAdapter"]
    nodeA["node/json-file-adapter.ts<br/>lock + atomic rename"]
    websec["node/web-security.ts<br/>CSP + headers"]
  end
  subgraph mcpPkg["packages/mcp"]
    cli["cli.ts<br/>serve | ui | site"]
    server["server.ts<br/>createServer(memory, {readOnly})"]
    board["board-app.ts + app/<br/>MCP App review board"]
    uis["ui-server.ts<br/>token API for the dashboard"]
    sites["site-server.ts<br/>static site + /mcp"]
    ep["http-endpoint.ts<br/>stateless Streamable HTTP"]
    http["http-util.ts<br/>static files, body caps"]
  end
  subgraph web["apps/web (React 19, Vite)"]
    store["lib/store.tsx<br/>StoreProvider"]
    backends["lib/backends.ts<br/>browser | local"]
    idb["lib/db.ts<br/>IndexedDB adapter"]
    local["lib/local.ts<br/>HttpAdapter (409 retry)"]
    screens["screens/*<br/>lazy-loaded routes"]
  end

  memory --> schemas & search & secrets & adapter
  server --> memory & fmt
  board --> memory
  cli --> server & uis & sites
  sites --> ep --> server
  uis & sites --> http & websec
  cli --> nodeA
  screens --> store --> backends --> idb & local
  backends --> memory
  local -- "GET/PUT /api/project" --> uis
```

Design principles:

- **Single responsibility.** `Memory` holds every domain rule. Servers
  translate transport to `Memory` calls, and storage adapters only load and
  save snapshots.
- **Dependency inversion.** `Memory` depends on the `StorageAdapter`
  interface. The JSON file, IndexedDB, in-memory and HTTP adapters all plug in
  unchanged, so the dashboard runs the same domain code in the browser.
- **Open/closed.** The read-only demo and the app board are added by
  registering tool sets (`registerReadTools`, `registerWriteTools`,
  `registerBoardTools`), not by branching inside tools.
- **One policy, many servers.** The CSP and security headers come from
  `core/node/web-security.ts` for `ui`, `site` and the built `_headers` file.

## Data model

```mermaid
erDiagram
  PROJECT ||--o{ DECISION : has
  PROJECT ||--o{ ARCH_NOTE : has
  PROJECT ||--o{ EVENT : logs
  DECISION ||--o{ REVISION : "edit history"
  DECISION ||--o{ EVENT : "about"
  DECISION |o--o| DECISION : "predecessorId / successorId"
  DECISION }o--o{ DECISION : "relatedDecisionIds"
  ARCH_NOTE }o--o{ DECISION : "linkedDecisionIds"

  PROJECT {
    string id "prj_..."
    string name
    string slug
    string repoPath
  }
  DECISION {
    string id "dec_..."
    string title "<= 200 chars"
    string body "Markdown, <= 8 KB"
    string status "proposed | accepted | superseded | rejected"
    string source "agent | human"
    string[] tags "<= 10 x 32 chars"
    bool pinned
    string forgottenAt "set when forgotten"
    string lastUsedAt "last recall, only with retention on"
    string rejectedReason
    string[] flags "secret_warning, injection_warning"
  }
  EVENT {
    string type "created, edited, accepted, rejected, ..., expired"
    string actor "agent | human"
    string at
  }
  REVISION {
    string previousTitle
    string previousBody
    string previousStatus
  }
  ARCH_NOTE {
    string section "stack | convention | constraint | other"
    string title
    string body
  }
```

The whole project is one JSON snapshot, `ProjectData`, with
`schemaVersion: 1`. It holds the project, decisions, revisions, events and
architecture notes. The limits come from `LIMITS` in `core/src/schemas.ts`:
title 200, body 8 KB, 10 tags of 32 characters, recall up to 20, import
2 MB, and 1,000 decisions per project.

## Decision lifecycle

```mermaid
stateDiagram-v2
  [*] --> proposed: remember / supersede (agent or human)
  proposed --> accepted: accept (human only)
  proposed --> rejected: reject + reason (human only)
  accepted --> superseded: its successor is accepted
  rejected --> [*]
  superseded --> [*]
  note right of accepted
    Orthogonal to status (human only):
    edit (stores a revision), pin / unpin,
    forget sets forgottenAt + reason, restore clears it.
    An agent's forget only logs forget_requested.
  end note
```

- The agent's `forget` only records a `forget_requested` event. A person decides.
- The agent's `supersede` creates a **proposed** successor. The old decision
  retires only when a person accepts the successor.
- Every change appends an event, and every edit stores a revision, so the
  history shows who did what.
- Retention (off unless `--retention-days` or `THROUGHLINE_RETENTION_DAYS`
  is set) permanently deletes unpinned decisions that nobody changed or
  recalled for that many days, whatever their status, and logs one `expired`
  event. See workflow 12 in [workflows.md](workflows.md).

## Storage design

| Adapter           | Where                      | Used by                  | Concurrency                                                    |
| ----------------- | -------------------------- | ------------------------ | -------------------------------------------------------------- |
| `JsonFileAdapter` | `.throughline/memory.json` | stdio server, `ui`       | lock file + write to temp + atomic rename; 0600 file, 0700 dir |
| `HttpAdapter`     | `ui` API                   | dashboard in local mode  | optimistic: version = sha256 of snapshot, 409 → retry ×3       |
| IndexedDB         | browser                    | hosted demo, offline use | one transaction per write                                      |
| `InMemoryAdapter` | process memory             | tests, read-only `/mcp`  | single process                                                 |

Every write is `transact(mutate)`: read the snapshot, apply the domain change,
validate the result against the schema, and save it all or nothing.

## Ranking

`recall` and `search_memory` score each decision with:

```
score = 1000·pinned + 100·accepted + 10·termsHit + recency(0–9)
```

Forgotten decisions never come back. Rejected and superseded ones come back
only when you ask for those statuses.

## Runtime surfaces

| Command                              | Binds          | Serves                                                | Auth                                         |
| ------------------------------------ | -------------- | ----------------------------------------------------- | -------------------------------------------- |
| `throughline-mcp` (serve)            | stdio          | 7 tools; +2 board tools for MCP Apps hosts            | the local process that started it            |
| `throughline-mcp ui`                 | 127.0.0.1:4317 | dashboard + `/api/project`, `/api/backup`             | per-launch token + loopback Host check       |
| `throughline-mcp site`               | 127.0.0.1:8788 | built site with production headers + read-only `/mcp` | none (public data); rate limit, Origin check |
| static hosting (`dist/`, `_headers`) | CDN            | the same site; `/mcp` needs a function host           | none                                         |

## Build outputs

- `apps/web/dist`: the dashboard. Routes are lazy-loaded, so the initial JS is
  about 459 KB (141 KB gzipped) and the Markdown renderer loads separately.
  `_headers` is generated from the shared CSP builder.
- `packages/mcp/dist`: the server. `dist/app/index.html` is the board view as
  one self-contained file.
- `throughline-mcp-0.1.0.tgz` (`npm pack`): bundles `@throughline/core`, the
  dashboard (`web/`) and the demo data (`demo/`). `npm run test:pack`
  installs it in an empty folder and drives it.
