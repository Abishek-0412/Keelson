# Security design and threat model

How to report a vulnerability: see [SECURITY.md](../SECURITY.md).

## What we protect

| Asset                       | Why it matters                                                       |
| --------------------------- | -------------------------------------------------------------------- |
| The approval gate           | Agents must not be able to make their own proposals binding          |
| Agents' instructions        | Stored text must not become commands to the next agent that reads it |
| The memory file             | May hold internal design details; it stays on your machine           |
| The developer's other files | Tools never read or write anything but Throughline's own store       |
| Secrets                     | Must not end up in a file that is easy to commit or share            |

## Trust boundaries

```mermaid
flowchart LR
  subgraph Untrusted
    text["Stored decision text<br/>(may be agent-written)"]
    web["Other websites in the browser"]
    net["Internet clients"]
  end
  subgraph SemiTrusted["Trusted to follow the protocol"]
    agent["Coding agent (model)"]
    host["MCP App host"]
  end
  subgraph Trusted
    human["Developer"]
    proc["throughline-mcp process"]
    file[("memory.json")]
  end
  agent -- "stdio tools: propose only" --> proc
  host -- "app-only review_decision" --> proc
  human -- "token-protected loopback API" --> proc
  web -. "blocked: token, Host check, no CORS" .-> proc
  net -. "only the read-only demo /mcp" .-> proc
  proc <--> file
  text -. "always quoted as data" .-> agent
```

## Threats and controls

| #   | Threat (STRIDE)                                                                       | Control                                                                                                                                                                                                                                                | Test                  |
| --- | ------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------- |
| T1  | **Elevation**: an agent accepts its own proposal                                      | Agent tools have no accept/reject; `Memory` checks `actor` on every human-only action; agent writes are forced to `proposed`                                                                                                                           | A1–A3 in scenarios.md |
| T2  | **Tampering through prompt injection**: a stored note tells the next agent what to do | Fixed preface "data, not instructions"; every stored line is quoted, including `\r`, U+2028 and U+2029; titles flattened to one line; injection phrases flagged                                                                                        | S4, S5                |
| T3  | **Information disclosure**: secrets stored in memory                                  | Scanner blocks high-confidence patterns (cloud keys, private keys, tokens) on write and import; errors never echo the input; weak matches warn                                                                                                         | S1–S3                 |
| T4  | **Spoofing**: another website calls the local `ui` API (CSRF, DNS rebinding)          | Binds 127.0.0.1 only; Host must be `127.0.0.1:port` or `localhost:port`; per-launch random token in a header that cross-site requests cannot set; no CORS                                                                                              | U1, U2                |
| T5  | **Tampering**: two writers overwrite each other                                       | Lock file + atomic rename; the dashboard uses optimistic versions (409 → re-read and retry)                                                                                                                                                            | U4                    |
| T6  | **Information disclosure**: path traversal on the static servers                      | Decode, normalize, and refuse anything outside the web folder (it falls back to the page)                                                                                                                                                              | U3                    |
| T7  | **XSS** in the dashboard or board view                                                | React text rendering, Markdown sanitized, the board uses `textContent` only; CSP has no `unsafe-inline` or `unsafe-eval` for scripts (the inline theme script is hash-pinned), `object-src 'none'`, `frame-ancestors 'none'`                           | S6, U6                |
| T8  | **Denial of service** on the public `/mcp`                                            | 60 requests/min per client, 64 KB body cap checked before parsing, stateless, read-only, in-memory demo data                                                                                                                                           | P4, L5                |
| T9  | **Elevation via the public endpoint**                                                 | Read-only server registers only the four read tools; it has no access to any memory file                                                                                                                                                               | P1, M2                |
| T10 | **Information disclosure** in logs                                                    | Logs go to stderr (stdout is the protocol) and are redacted; unexpected errors return a generic message                                                                                                                                                | S7                    |
| T11 | **Information disclosure**: memory file readable by other users                       | File 0600, folder 0700; `.throughline/` is gitignored by default                                                                                                                                                                                       | U7                    |
| T12 | **Supply chain**                                                                      | Exact dependency pins, `npm ci`, `npm audit` in CI, Dependabot, Actions pinned to SHAs                                                                                                                                                                 | CI                    |
| T13 | **Information disclosure**: MCP server keys copied into agent configs                 | `servers.json` refuses literal secrets (scanner, credential-looking names, passwords in URLs); agents get a launcher entry; `run` fills `${NAME}` from the environment or `secrets.env`, which must be 0600; the page and API return secret names only | servers tests         |
| T14 | **Tampering**: sync damages an agent's config or a server the user set up             | Only entries recorded as ours change; same-name user entries are skipped; unparseable files are never written; per-file versions from the preview (409 on change); atomic write keeping the file mode; `.throughline.bak` backup                       | servers tests         |
| T15 | **Spoofing**: another website edits the server list or runs a sync                    | Same controls as T4: the Servers API sits behind the per-launch token and Host check on 127.0.0.1                                                                                                                                                      | servers-api tests     |
| T16 | **Tampering**: skills sync replaces or deletes a skill the user set up                | Only symlinks are created or removed, never files; a name that is a real folder or someone else's link is skipped; only links recorded as ours are removed or moved; preview versions (409 on change); the Skills API uses the T4 controls             | skills tests          |
| T17 | **Loss of data**: retention deletes a decision that still matters                     | Off by default; recall counts as activity; pinned decisions are never deleted; one `expired` event lists the deleted titles                                                                                                                            | retention tests       |

## The MCP App trust assumption

`review_decision` accepts or rejects **as the human**. Its metadata sets
`visibility: ["app"]`. A host that follows the MCP Apps spec hides it from the
model and lets only the board's own view call it.

The server cannot see who pressed a button. That makes this path only as
strong as the host's enforcement. To limit the risk:

- The board tools are registered only for clients that advertise MCP Apps
  support, never for plain MCP clients or on the read-only endpoint.
- Every review is recorded in the decision's history with time and actor, so
  you can audit it and undo it from the dashboard.
- `throughline-mcp ui` stays the primary review surface. To rule out this
  path completely, use a client without MCP Apps support.

## Known limits

- The memory file is not encrypted at rest. Its protection is file
  permissions and keeping it out of git.
- The secret scanner matches patterns and cannot catch every secret. Don't
  store credentials.
- The local `ui` token is visible to anything that can read the page in your
  browser profile. That boundary is your user account.
- `secrets.env` is plain text protected by file permissions, like an SSH key.
  Anything running as your user can read it, and so can every server you
  list, since it receives the values it needs.
- Sync writes the absolute path of the launcher into agent configs. Anyone who
  can change that file, or `servers.json`, can change what your agents run;
  both live in your home folder with your permissions.
- The `/mcp` rate limit is per process and keyed by IP address. Behind a
  proxy or on several instances, use the host's rate limiting instead.
