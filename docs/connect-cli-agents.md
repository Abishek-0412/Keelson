# Connect Claude Code, Codex and Cursor CLI

Copy-paste steps for connecting the three agent CLIs to Throughline on one
computer. Every path comes from one settings file, `connect.env`, so the
commands below work unchanged.

Each step is safe to run again: it replaces only Throughline's own entry and
leaves your other settings and servers alone.

| Step | What it does                                         | Once per   |
| ---- | ---------------------------------------------------- | ---------- |
| 1–2  | Create and load `connect.env`                        | computer   |
| 3–5  | Connect Claude Code, Codex and Cursor CLI to memory  | repository |
| 6    | Tell the agents to use it (`AGENTS.md`, `CLAUDE.md`) | repository |
| 7–8  | Open the dashboard and check everything              | session    |
| 9    | Share Postgres, CloudWatch, Linear and the rest      | computer   |

## 0. Check the requirements

```bash
node --version             # 22 or later
claude --version
codex --version
agent --version            # Cursor CLI (also installed as cursor-agent)
```

Throughline must be built once (and again after you change its code):

```bash
cd ~/Projects/throughline && npm ci && npm run build
```

## 1. Create your settings file

```bash
cd ~/Projects/throughline
cp -n connect.env.example connect.env
${EDITOR:-nano} connect.env
```

Set `PROJECT_DIR` to your repository and `PROJECT_NAME` to a short name for
it. `connect.env` is git-ignored. It holds paths only; never put secrets in it.

| Setting           | Example                      | Meaning                                  |
| ----------------- | ---------------------------- | ---------------------------------------- |
| `THROUGHLINE_DIR` | `$HOME/Projects/throughline` | Where Throughline is cloned and built    |
| `PROJECT_DIR`     | `$HOME/Projects/myapp`       | The repository whose memory agents share |
| `PROJECT_NAME`    | `myapp`                      | Codex server name: `throughline-myapp`   |
| `NODE_BIN`        | `$(command -v node)`         | Absolute path of Node                    |
| `UI_PORT`         | `4317`                       | Dashboard port                           |

## 2. Load the settings (every new terminal)

```bash
cd ~/Projects/throughline
set -a; . ./connect.env; set +a
for p in "$NODE_BIN" "$TL_CLI" "$PROJECT_DIR"; do [ -e "$p" ] && echo "ok       $p" || echo "MISSING  $p"; done
```

All three lines must say `ok`. If `TL_CLI` is missing, run the build from
step 0. If `PROJECT_DIR` is missing, fix the path in `connect.env`.

## 3. Claude Code

Adds the server for this repository only (Claude Code's `local` scope).

```bash
cd "$PROJECT_DIR"
claude mcp remove throughline -s local >/dev/null 2>&1 || true
claude mcp add throughline -s local -- "$NODE_BIN" "$TL_CLI" --project-dir "$PROJECT_DIR"
claude mcp get throughline
```

## 4. Codex

Codex keeps one global config, so the server name includes the repository.

```bash
codex mcp remove "throughline-$PROJECT_NAME" >/dev/null 2>&1 || true
codex mcp add "throughline-$PROJECT_NAME" -- "$NODE_BIN" "$TL_CLI" --project-dir "$PROJECT_DIR"
codex mcp get "throughline-$PROJECT_NAME"
```

## 5. Cursor CLI

Adds `throughline` to the repository's `.cursor/mcp.json`. The file is
merged, not replaced, so other servers in it stay.

```bash
mkdir -p "$PROJECT_DIR/.cursor"
"$NODE_BIN" -e '
const fs = require("node:fs");
const [file, node, cli, dir] = process.argv.slice(1);
const doc = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, "utf8")) : {};
doc.mcpServers = { ...doc.mcpServers, throughline: { command: node, args: [cli, "--project-dir", dir] } };
fs.writeFileSync(file, JSON.stringify(doc, null, 2) + "\n");
console.log("updated " + file);
' "$PROJECT_DIR/.cursor/mcp.json" "$NODE_BIN" "$TL_CLI" "$PROJECT_DIR"
cd "$PROJECT_DIR" && agent mcp enable throughline
```

`.cursor/mcp.json` now contains absolute paths from your computer. Add it to
the repository's `.gitignore` if teammates use different paths.

## 6. Tell the agents to use it

Codex and Cursor read `AGENTS.md`; Claude Code reads `CLAUDE.md`. This adds
the same two lines to both, once.

```bash
cd "$PROJECT_DIR"
for f in AGENTS.md CLAUDE.md; do
  grep -qs "Throughline \`recall\`" "$f" || cat >> "$f" <<'EOF'

## Shared decision memory (Throughline)

Before changing code, call the Throughline `recall` tool with the topic you are
working on. When you make a lasting decision, save it with `remember`.
EOF
  echo "ok $f"
done
```

## 7. Open the dashboard

Agents' saves arrive as **proposed**; you accept or reject them here. Agents
cannot approve their own proposals. Leave it running while you work.

```bash
"$NODE_BIN" "$TL_CLI" ui --project-dir "$PROJECT_DIR" --port "$UI_PORT"
```

Then open `http://127.0.0.1:$UI_PORT/app/board` (the command prints the link).

## 8. Check every connection

In a second terminal (load the settings first, step 2):

```bash
cd "$PROJECT_DIR"
claude mcp list | grep throughline
codex mcp list | grep "throughline-$PROJECT_NAME"
agent mcp list | grep throughline
```

Then try the whole loop:

1. In Claude Code: _"Remember that we use PostgreSQL 16 for the main database."_
2. On the dashboard: **Accept** the new proposal.
3. In Codex or Cursor CLI: _"What did we decide about the database?"_ It should
   answer from Throughline's `recall`.

Start a new session of each CLI after connecting; a running session does not
load new servers.

## 9. Share other MCP servers with every agent

Postgres, CloudWatch, New Relic, Linear, Notion and the rest are set up once
for the whole computer, not per repository.

**Secrets go in their own private file:**

```bash
mkdir -p ~/.throughline && touch ~/.throughline/secrets.env && chmod 600 ~/.throughline/secrets.env
${EDITOR:-nano} ~/.throughline/secrets.env
```

```text
POSTGRES_URL=postgres://readonly:password@localhost:5432/app
NEW_RELIC_API_KEY=NRAK-...
AWS_PROFILE=default
AWS_REGION=us-east-1
```

Use this file rather than `export` in your shell: Codex may start servers with
only a few environment variables, and this file works for all three CLIs.

**Add the servers** on the dashboard's **MCP servers** page (step 7), or
in `~/.throughline/servers.json` (format in `docs/how-to-run.md`).

**Write them into all three CLIs:**

```bash
"$NODE_BIN" "$TL_CLI" sync          # preview; writes nothing
"$NODE_BIN" "$TL_CLI" sync --yes    # write
```

**Sign in once per CLI** for servers that use OAuth (Linear, Notion):

```bash
codex mcp login linear
agent mcp login linear
# Claude Code: run /mcp inside a session and choose the server
```

If a CLI already has its own server with the same name (for example
`linear`), sync skips it and the preview says **Skipped**. Pick another name,
or remove yours first (`claude mcp remove linear -s user`).

## 10. Share skills with every agent

Keep each skill in one folder (one sub-folder per skill, each with a
`SKILL.md`) and link it into all three CLIs:

```bash
"$NODE_BIN" "$TL_CLI" skills add "$PROJECT_DIR/.claude/skills"   # any folder of skills
"$NODE_BIN" "$TL_CLI" skills          # preview; changes nothing
"$NODE_BIN" "$TL_CLI" skills --yes    # create the links
```

Each skill becomes a link in `~/.claude/skills`, `~/.codex/skills` and
`~/.cursor/skills`, so editing it in its folder updates every CLI. Folders
without a `SKILL.md` are listed as not shared, with the reason. The
dashboard's **Skills** page does the same. Start a new session to load them.

## 11. Keep only recent memory (optional)

To delete decisions nobody has changed or recalled for 10 days, add the
setting to the `throughline` entry in `~/.throughline/servers.json` and
restart the CLIs:

```json
"env": { "THROUGHLINE_RETENTION_DAYS": "10" }
```

If you connected Throughline per project (steps 3–5), add
`--retention-days 10` to those commands instead. Deleting is permanent;
pinned decisions are always kept.

## Remove the connections

```bash
cd "$PROJECT_DIR"
claude mcp remove throughline -s local
codex mcp remove "throughline-$PROJECT_NAME"
"$NODE_BIN" -e '
const fs = require("node:fs"); const file = process.argv[1];
const doc = JSON.parse(fs.readFileSync(file, "utf8")); delete doc.mcpServers?.throughline;
fs.writeFileSync(file, JSON.stringify(doc, null, 2) + "\n");
' "$PROJECT_DIR/.cursor/mcp.json"
```

Your decisions stay in `$PROJECT_DIR/.throughline/memory.json`. To take the
shared servers out of every agent, turn them off or remove them on the
**MCP servers** page and sync again. To take the shared skills out, run
`"$NODE_BIN" "$TL_CLI" skills remove <dir>` and then `skills --yes`; only
the links are removed, never the skill files.

## Troubleshooting

| Problem                                       | Fix                                                                                |
| --------------------------------------------- | ---------------------------------------------------------------------------------- |
| `MISSING .../dist/cli.js` in step 2           | Run `npm run build` in the Throughline folder                                      |
| The CLI lists the server but it fails         | Run the command from `claude mcp get throughline` by hand; it should wait silently |
| Cursor shows the server as not approved       | `cd "$PROJECT_DIR" && agent mcp enable throughline`                                |
| Codex or Cursor don't follow the instructions | Check `AGENTS.md` is in the repository root and start a new session                |
| Agents see different decisions                | Every entry must use the same `--project-dir`; reload `connect.env` and rerun 3–5  |
| `Server "x" needs NAME`                       | Add `NAME=value` to `~/.throughline/secrets.env`                                   |
| Paths broke after moving folders or Node      | Edit `connect.env`, reload it, rerun steps 3–5 and `sync --yes`                    |
| A skill is not shared                         | Its folder needs a `SKILL.md`; `skills` prints the reason                          |
| Skills broke after moving the skills folder   | `skills remove <old>`, `skills add <new>`, then `skills --yes`                     |
