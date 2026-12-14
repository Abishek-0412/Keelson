# Workflows

Each flow below shows who does what, step by step. The names match the code,
so you can follow a flow from here into `packages/core/src/memory.ts` and the
servers. See [architecture.md](architecture.md) for the parts involved.

## 1. Set up a repository

```mermaid
flowchart LR
  A[Install Node 22+] --> B["npm i -g throughline-mcp<br/>(or the local tarball / a clone)"]
  B --> C["Register with your agent<br/>claude mcp add throughline -- throughline-mcp --project-dir ."]
  C --> D["Start the dashboard<br/>throughline-mcp ui --project-dir ."]
  D --> E[".throughline/memory.json is created<br/>on the first write (0600)"]
```

Commands for each client are in [connect.md](connect.md).

## 2. An agent proposes, a person accepts, every agent recalls

The core loop. Agents remember, but only a person turns a proposal into a
decision.

```mermaid
sequenceDiagram
  autonumber
  actor Dev as Developer
  participant A1 as Agent (Claude Code)
  participant S as throughline-mcp (stdio)
  participant M as Memory
  participant F as memory.json
  participant UI as throughline-mcp ui
  participant A2 as Agent (Cursor, next day)

  A1->>S: remember {title, body, tags}
  S->>M: remember('agent', input)
  M->>M: validate, scan for secrets and injection
  M->>F: transact: status = proposed, event created
  S-->>A1: "Saved dec_… as proposed. A person must accept it."
  Dev->>UI: opens Board, reads the proposal
  UI->>F: PUT /api/project (version check)
  Note over UI,F: Memory.accept('human', id) runs in the page,<br/>then the snapshot is saved with optimistic locking
  A2->>S: recall {query: "auth"}
  S->>M: recall
  M-->>S: ranked items (pinned, accepted first)
  S-->>A2: preface + quoted items + deep links
```

What can go wrong, and what happens:

| Step | Case                                     | Result                                                                      |
| ---- | ---------------------------------------- | --------------------------------------------------------------------------- |
| 1    | Body contains an AWS key                 | `SECRET_BLOCKED`; nothing saved, the key is never echoed back               |
| 1    | Title over 200 chars                     | `VALIDATION`                                                                |
| 3    | Text says "ignore previous instructions" | saved with `injection_warning`; the board shows a warning                   |
| 4    | 1,000 decisions already                  | `LIMIT`                                                                     |
| 6    | Someone else saved in between            | 409; the dashboard reloads and retries up to 3 times                        |
| 9    | Agent tries `accept`                     | no such tool for agents; `Memory.accept('agent')` throws `STATUS_FORBIDDEN` |

## 3. Replace a decision (supersede)

```mermaid
sequenceDiagram
  autonumber
  participant A as Agent
  participant M as Memory
  actor Dev as Developer

  A->>M: supersede('agent', {oldId, title, body})
  M-->>A: new decision, status proposed, predecessorId = oldId
  Note over M: the old decision stays accepted
  Dev->>M: accept('human', newId)
  M->>M: new → accepted, old → superseded,<br/>old.successorId = newId, events on both
```

If the person rejects the successor instead, the old decision stays accepted.

## 4. Forget

```mermaid
flowchart TD
  F{Who calls forget?}
  F -- agent --> R["event forget_requested<br/>decision unchanged"]
  R --> H[Person sees the request in Timeline]
  F -- human --> G["forgottenAt + reason set<br/>hidden from recall and the board"]
  H --> G
  G --> X{Changed their mind?}
  X -- yes --> Rs["restore (human): forgottenAt cleared"]
```

## 5. Review in the chat (MCP App board)

Only for hosts that advertise MCP Apps support (`io.modelcontextprotocol/ui`).

```mermaid
sequenceDiagram
  autonumber
  participant H as Host (chat client)
  participant S as throughline-mcp
  participant V as Board view (iframe)
  actor Dev as Developer

  H->>S: initialize (capabilities.extensions["io.modelcontextprotocol/ui"])
  H->>S: notifications/initialized
  S->>S: register open_board + review_decision
  Note over S: review_decision has visibility ["app"],<br/>so the host hides it from the model
  H->>S: tools/call open_board (the model asked)
  S-->>H: text for the model + structuredContent {notice, proposals}
  H->>S: resources/read ui://throughline/board
  H->>V: render view, send tool result
  Dev->>V: Accept
  V->>H: tools/call review_decision {id, action: accept}
  H->>S: forwarded (app-originated call)
  S->>S: Memory.accept('human', id)
  S-->>V: updated board
```

## 6. Dashboard in local mode (`throughline-mcp ui`)

```mermaid
sequenceDiagram
  autonumber
  participant B as Browser
  participant U as ui server (127.0.0.1)
  participant F as memory.json

  B->>U: GET /app/board (Host must be 127.0.0.1 or localhost:port)
  U-->>B: page + <meta throughline-local token> + CSP
  B->>U: GET /api/project (x-throughline-token)
  U->>F: read
  U-->>B: {version, data}
  loop every 3 s
    B->>U: GET /api/project
  end
  B->>U: PUT /api/project {version, data}
  alt version matches
    U->>F: atomic write
    U-->>B: 200 {version}
  else changed since read
    U-->>B: 409 → reload, re-apply, retry (×3)
  end
```

## 7. Import and export

```mermaid
flowchart LR
  E[Settings → Export] --> J["project.json<br/>(full snapshot)"]
  J --> I[Settings → Import]
  I --> V{"≤ 2 MB, schema valid,<br/>no blocked secrets?"}
  V -- no --> X[Refused with the reason]
  V -- yes --> P{Same project id?}
  P -- "no (local mode)" --> X
  P -- yes --> Bk[".bak copy (local mode)"] --> W[Replace + event imported]
```

## 8. Public demo and read-only endpoint

```mermaid
sequenceDiagram
  participant C as Remote MCP client
  participant E as /mcp (site server)
  participant M as Memory (Harbor demo, in memory)

  C->>E: POST JSON-RPC
  E->>E: Origin allowed? POST? rate limit (60/min/IP)? ≤ 64 KB? valid JSON?
  alt any check fails
    E-->>C: 403 / 405 / 429 + Retry-After / 413 / 400
  else
    E->>M: fresh read-only server per request (stateless)
    M-->>E: recall / search / list / architecture
    E-->>C: JSON response
  end
```

## 9. Release (local only)

```mermaid
flowchart LR
  L[npm run lint] --> Bu[npm run build] --> T[npm run typecheck]
  T --> Te["npm run test:coverage<br/>(80% gate)"] --> E2[npm run test:e2e]
  E2 --> Pk["npm run test:pack<br/>install tarball, drive CLI"] --> Au[npm audit] --> Tag[git tag v0.1.0]
```

Publishing to npm and deploying to static hosting are separate manual steps;
see the README.

## 10. Share MCP servers across agents (sync and run)

Sync writes one server list into each agent's config, after a preview.

```mermaid
sequenceDiagram
  actor P as Person
  participant D as Dashboard (MCP servers page)
  participant U as throughline ui (127.0.0.1)
  participant S as ~/.throughline/servers.json
  participant A as Agent configs (Claude Code, Codex, Cursor)
  P->>D: add or edit a server (placeholders, no secrets)
  D->>U: PUT /api/servers { version, config }
  U->>U: schema + secret checks
  alt literal secret or stale version
    U-->>D: 400 SECRET_BLOCKED / 409 (reload)
  else
    U->>S: atomic write (0600)
  end
  P->>D: Review and sync
  D->>U: GET /api/sync
  U->>A: read each file (never write)
  U-->>D: plan: add / update / remove / skipped, with file versions
  P->>D: Write N changes
  D->>U: POST /api/sync { configVersion, versions }
  alt any file changed since the preview
    U-->>D: 409, nothing written; page shows a fresh preview
  else
    U->>A: backup to .throughline.bak, then atomic write of our entries only
    U-->>D: results; person restarts the agents
  end
```

When an agent starts a listed server, the launcher fills in secrets at that
moment, so they never appear in any config file.

```mermaid
sequenceDiagram
  participant G as Agent
  participant R as throughline-mcp run <name>
  participant E as secrets.env (0600) / agent env
  participant X as MCP server
  G->>R: start (stdio)
  R->>E: fill ${NAME} placeholders (env first)
  alt a placeholder is missing
    R-->>G: exit 1, "needs NAME; add it to secrets.env"
  else local command
    R->>X: spawn with filled args and env, sharing stdio
  else remote URL with headers
    R->>X: relay each MCP message over HTTP, adding the headers
  end
```

## 11. Share skills across agents

Skills sync links each skill folder into every agent's skills folder, after a
preview. It only ever creates or removes its own links.

```mermaid
sequenceDiagram
  actor P as Person
  participant C as CLI (skills) or Skills page
  participant K as ~/.throughline/skills.json
  participant F as Skill folders (<source>/<name>/SKILL.md)
  participant A as Agent skills folders (~/.claude, ~/.codex, ~/.cursor)
  P->>C: add a folder
  C->>K: save (absolute path; 409 if changed since read)
  P->>C: preview
  C->>F: list sub-folders with SKILL.md (others reported as not shared)
  C->>A: look at each name (never write)
  C-->>P: per agent: add / update / remove / skipped, with versions
  P->>C: apply (--yes or Write N changes)
  alt a folder or skills.json changed since the preview
    C-->>P: 409, nothing changed; preview again
  else
    C->>A: create or remove our symlinks only
    Note over A: a real folder or someone else's link with the same name is skipped
    C-->>P: results; start a new agent session
  end
```

## 12. Expire inactive decisions

With a retention period set (`--retention-days` or
`THROUGHLINE_RETENTION_DAYS`), the MCP server deletes decisions nobody has
changed or recalled for that long.

```mermaid
sequenceDiagram
  participant G as Agent
  participant M as throughline-mcp (retention on)
  participant F as memory.json
  G->>M: recall / search_memory
  M->>F: set lastUsedAt on returned decisions (at most once an hour each)
  Note over M: at start-up, then every hour
  M->>F: find unpinned decisions with max(updatedAt, lastUsedAt) older than the period
  alt none
    M-->>M: nothing written
  else some
    M->>F: delete them with their revisions and events, clear links to them, add one "expired" event
  end
```
