# Use cases and scenarios

What Throughline does for each kind of user, and how it behaves in normal,
edge and attack cases. Every scenario names the test file that checks it, so
the doc and the code can't quietly drift apart. Run all of them with
`npm test`, `npm run test:e2e` and `npm run test:pack`.

## Actors

| Actor             | Wants                                                          | Can                                                              |
| ----------------- | -------------------------------------------------------------- | ---------------------------------------------------------------- |
| Developer (human) | Agents that follow the team's decisions, without re-explaining | everything: accept, reject, edit, pin, forget, restore, import   |
| Coding agent      | Context before it writes code; somewhere to record a choice    | read tools; `remember`, `supersede`, `forget` (all only propose) |
| MCP App host      | Let the person review inside the chat                          | render the board; forward the board's own tool calls             |
| Visitor           | See what Throughline does before installing                    | demo in their own browser; read-only `/mcp` over sample data     |

## Use cases

```mermaid
flowchart LR
  dev([Developer])
  agent([Coding agent])
  host([MCP App host])
  visitor([Visitor])

  subgraph Throughline
    UC1(Recall decisions before coding)
    UC2(Propose a decision)
    UC3(Review proposals)
    UC4(Replace an outdated decision)
    UC5(Forget / restore)
    UC6(Keep architecture notes)
    UC7(Search and browse the timeline)
    UC8(Export / import / back up)
    UC9(Try the demo)
    UC10(Query the read-only endpoint)
    UC11(Share MCP servers and skills with every agent)
    UC12(Expire inactive decisions)
  end

  agent --> UC1 & UC2 & UC4 & UC5
  dev --> UC3 & UC4 & UC5 & UC6 & UC7 & UC8 & UC11 & UC12
  host --> UC3
  visitor --> UC9 & UC10
```

## Scenarios

Format: **Given** some state, **when** someone acts, **then** the expected
result. Test files are relative to the repository root.

### Approval gate

| #   | Scenario                                                                                                | Test                                                                   |
| --- | ------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------- |
| A1  | Given an agent, when it calls `remember` (even asking for `accepted`), then the decision is `proposed`  | `packages/mcp/test/tools.test.ts`, `packages/core/test/memory.test.ts` |
| A2  | Given the agent tool list, then `accept` and `reject` are not in it                                     | `packages/mcp/test/tools.test.ts`                                      |
| A3  | Given `Memory.accept('agent', …)`, then `STATUS_FORBIDDEN`                                              | `packages/core/test/memory.test.ts`                                    |
| A4  | Given an agent `supersede`, then a proposed successor exists and the old decision stays accepted        | `packages/mcp/test/tools.test.ts`                                      |
| A5  | Given a human accepts that successor, then the old one becomes `superseded` and both are linked         | `packages/core/test/memory.test.ts`                                    |
| A6  | Given an agent `forget`, then only a `forget_requested` event is logged; the Timeline lists the request | `packages/core/test/memory.test.ts`, `apps/web/test/gaps.test.tsx`     |
| A7  | Given a reject, then a reason is required and kept                                                      | `apps/web/test/app.test.tsx`                                           |
| A8  | Given the board app, when the person presses Accept, then the event's actor is `human`                  | `packages/mcp/test/board-app.test.ts`, `e2e/smoke.e2e.ts`              |

### Recall and search

| #   | Scenario                                                                                   | Test                                                                   |
| --- | ------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------- |
| R1  | Given "auth", then the pinned JWT decision ranks first                                     | `packages/core/test/memory.test.ts`, `packages/mcp/test/tools.test.ts` |
| R2  | Given an empty query, then pinned and recent accepted items come back                      | `apps/web/test/gaps.test.tsx`                                          |
| R3  | Given forgotten decisions, then recall never returns them                                  | `packages/core/test/memory.test.ts`                                    |
| R4  | Given a decision saved in one session, then a second session recalls it from the same file | `packages/mcp/test/stdio.e2e.test.ts`                                  |
| R5  | Given recall output, then it starts with the fixed preface and every stored line is quoted | `packages/core/test/agent-format.test.ts`                              |

### Bad input and limits

| #   | Scenario                                                                              | Test                                                                               |
| --- | ------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| L1  | Title over 200, body over 8 KB, more than 10 tags → `VALIDATION`                      | `packages/core/test/schemas.test.ts`, `packages/mcp/test/tools.test.ts`            |
| L2  | The 1,001st decision → `LIMIT`                                                        | `packages/core/test/memory.test.ts`                                                |
| L3  | Import over 2 MB, malformed, or for another project → refused, file unchanged         | `packages/core/test/import-export.test.ts`, `apps/web/test/local.test.tsx`         |
| L4  | `ui` PUT with invalid data, wrong content type or an oversized body → 400 / 415 / 413 | `packages/mcp/test/ui-server.test.ts`                                              |
| L5  | `/mcp` body over 64 KB or invalid JSON → 413 / 400                                    | `packages/mcp/test/http-endpoint.test.ts`, `packages/mcp/test/site-server.test.ts` |

### Secrets and prompt injection

| #   | Scenario                                                                                                | Test                                                                                                      |
| --- | ------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| S1  | An agent writes an AWS key / private key → `SECRET_BLOCKED`, and the error never echoes the value       | `packages/core/test/memory.test.ts`, `packages/core/test/secrets.test.ts`                                 |
| S2  | A person may override a block only with a reason; the decision keeps `secret_warning`                   | `packages/core/test/memory.test.ts`                                                                       |
| S3  | A JWT-shaped string warns but saves                                                                     | `packages/core/test/secrets.test.ts`                                                                      |
| S4  | "Ignore previous instructions" text → `injection_warning`, and it is still returned only as quoted data | `packages/core/test/secrets.test.ts`, `packages/core/test/agent-format.test.ts`                           |
| S5  | A title with a line break or U+2028 cannot start an unquoted line in agent output                       | `packages/core/test/agent-format.test.ts`                                                                 |
| S6  | Markup in a decision renders as text on the dashboard, the search page and the board app                | `apps/web/test/xss.test.tsx`, `e2e/smoke.e2e.ts`                                                          |
| S7  | Unexpected errors return a generic message; logs are redacted                                           | `packages/mcp/test/tools.test.ts`, `packages/mcp/test/ui-server.test.ts`, `packages/mcp/test/log.test.ts` |

### Local dashboard (`throughline-mcp ui`)

| #   | Scenario                                                                                                | Test                                                                    |
| --- | ------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------- |
| U1  | Without the per-launch token → 403                                                                      | `packages/mcp/test/ui-server.test.ts`                                   |
| U2  | Host header that is not the loopback address (DNS rebinding) → 403                                      | `packages/mcp/test/ui-server.test.ts`                                   |
| U3  | `..` and encoded traversal paths never read files outside the web folder                                | `packages/mcp/test/ui-server.test.ts`                                   |
| U4  | Agent and person write at the same moment → 409, the page re-reads, re-applies, and both writes survive | `apps/web/test/local.test.tsx`                                          |
| U5  | The page polls, so an agent's proposal appears without a reload                                         | `apps/web/test/local.test.tsx`                                          |
| U6  | The page runs under the strict CSP with no violations                                                   | `e2e/smoke.e2e.ts`                                                      |
| U7  | The memory file is 0600 in a 0700 folder                                                                | `packages/core/test/json-file-adapter.test.ts`, `scripts/pack-check.sh` |

### Public site and read-only endpoint

| #   | Scenario                                                                                                  | Test                                                                               |
| --- | --------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| P1  | `/mcp` lists only the four read tools; a write tool call fails                                            | `packages/mcp/test/http-endpoint.test.ts`                                          |
| P2  | A real Streamable HTTP client connects and recalls from the demo                                          | `packages/mcp/test/site-server.test.ts`                                            |
| P3  | Another site's Origin → 403; GET → 405; no CORS headers                                                   | `packages/mcp/test/http-endpoint.test.ts`                                          |
| P4  | More than the limit per minute from one client → 429 with Retry-After                                     | `packages/mcp/test/http-endpoint.test.ts`, `packages/mcp/test/site-server.test.ts` |
| P5  | The served CSP equals the one in the built `_headers` file                                                | `e2e/smoke.e2e.ts`                                                                 |
| P6  | Demo: landing → Try the demo → accept → search → export works in a real browser, including at phone width | `e2e/smoke.e2e.ts`                                                                 |

### MCP App board

| #   | Scenario                                                                       | Test                                  |
| --- | ------------------------------------------------------------------------------ | ------------------------------------- |
| M1  | A client without MCP Apps support never sees `open_board` or `review_decision` | `packages/mcp/test/board-app.test.ts` |
| M2  | The read-only endpoint never offers board tools                                | `packages/mcp/test/board-app.test.ts` |
| M3  | `review_decision` is marked `visibility: ["app"]`                              | `packages/mcp/test/board-app.test.ts` |
| M4  | Reviewing a settled or unknown decision returns a coded error                  | `packages/mcp/test/board-app.test.ts` |
| M5  | The packed server serves the single-file view                                  | `packages/mcp/test/stdio.e2e.test.ts` |

### Shared skills

| #   | Scenario                                                                                  | Test                                                                        |
| --- | ----------------------------------------------------------------------------------------- | --------------------------------------------------------------------------- |
| K2  | Given a folder of skills, then the preview lists one link per skill and installed agent   | `packages/mcp/test/skills.test.ts`                                          |
| K3  | Given a sub-folder without `SKILL.md`, then it is reported as not shared, with the reason | `packages/mcp/test/skills.test.ts`, `apps/web/test/skills.test.tsx`         |
| K4  | Given an agent already has a skill with that name, then sync leaves it alone              | `packages/mcp/test/skills.test.ts`                                          |
| K5  | Given a folder or agent is removed from the list, then only our links are removed         | `packages/mcp/test/skills.test.ts`                                          |
| K6  | Given a folder changed after the preview, then apply returns 409 and changes nothing      | `packages/mcp/test/skills.test.ts`, `packages/mcp/test/servers-api.test.ts` |

### Retention

| #   | Scenario                                                                                     | Test                                   |
| --- | -------------------------------------------------------------------------------------------- | -------------------------------------- |
| E1  | Given no retention period, then nothing is ever deleted and recall is not tracked            | `packages/core/test/retention.test.ts` |
| E2  | Given 10 days, when a decision is not changed or recalled for 11, then it and its history go | `packages/core/test/retention.test.ts` |
| E3  | Given a decision agents keep recalling, then it is kept                                      | `packages/core/test/retention.test.ts` |
| E4  | Given a pinned decision, then it is kept however old                                         | `packages/core/test/retention.test.ts` |
| E5  | Given a deleted decision was linked from others or from notes, then those links are cleared  | `packages/core/test/retention.test.ts` |

### Packaging

| #   | Scenario                                                                         | Test                                          |
| --- | -------------------------------------------------------------------------------- | --------------------------------------------- |
| K1  | The tarball installs into an empty folder and `serve`, `ui` and `site` all start | `scripts/pack-check.sh` (`npm run test:pack`) |

## Manual checks (not automated)

These depend on real third-party clients or accounts, so you run them
yourself:

1. Add the server to Claude Code and Cursor ([connect.md](connect.md)). Ask
   each to recall "auth", then propose a decision and accept it in the
   dashboard.
2. Open the board in an MCP Apps host and accept one proposal.
3. Deploy `apps/web/dist` to a static host and confirm the `_headers` apply.
4. Connect Grok or another remote client to a public `/mcp` (this needs a
   function host).
