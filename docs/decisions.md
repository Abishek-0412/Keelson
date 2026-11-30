# Throughline build decisions (v0.1)

These close the gaps in the original brief. They become the repo's first
Throughline cards once the MCP server ships (Phase 3).

| #   | Decision                                                                                                                                      |
| --- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| G1  | The product is Throughline. Grok connects to the hosted read-only `/mcp` (verify in Phase 5).                                                 |
| G2  | `throughline ui` serves the dashboard on 127.0.0.1 over the same JSON file; it is the main approval surface. The MCP App is a second surface. |
| G3  | `accept` and `reject` exist only as app-only tools; the model never sees them.                                                                |
| G4  | High-confidence secrets are blocked; a human may override with a reason. Agents never can. Weak matches warn.                                 |
| G5  | Agent `supersede` proposes a successor; the old card retires only when a human accepts it. Agent `forget` files a request.                    |
| G6  | One memory file per repo, bound at launch with `--project-dir`; tools never take a project id.                                                |
| S3  | Decisions carry `relatedDecisionIds`.                                                                                                         |
| S4  | Recall returns a deep link `/p/{slug}/d/{id}`.                                                                                                |
| S5  | Pinning is a flag on the decision; no pins table.                                                                                             |
| S6  | Events: created, edited, accepted, rejected, superseded, forgotten, forget_requested, restored, pinned, unpinned, imported.                   |
| S7  | Rejections keep a reason; humans can restore forgotten cards.                                                                                 |
| S8  | `schemaVersion`, lock file, atomic rename, `.bak` on import.                                                                                  |
| S9  | Title 200 chars, body 8 KB, 10 tags of 32 chars, recall cap 20, import 2 MB, 1,000 decisions per project.                                     |

Ranking: `score = 1000·pinned + 100·accepted + 10·termsHit + recency(0–9)`.

Storage adapter: the brief listed fine-grained methods (`getProject`,
`listDecisions`, …). v0.1 uses a smaller snapshot interface,
`read()` + `transact(mutate)`, because one project is capped at 1,000
decisions and every backend (JSON file, IndexedDB, D1) can implement it in a
few lines with all-or-nothing writes.
