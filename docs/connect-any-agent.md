# Connect any agent

Keelson works with any agent that supports MCP (Model Context Protocol).
Claude Code, Codex and Cursor get the shared servers and skills set up for
them by `keelson-mcp sync` and `keelson-mcp skills`. Every other agent is set
up by hand with the steps below. The steps are the same for every agent; only
the name and format of its settings file differ.

| What you want                               | Step   |
| ------------------------------------------- | ------ |
| The agent reads and proposes decisions      | 1–3, 6 |
| The agent also uses your shared MCP servers | 4      |
| The agent also uses your shared skills      | 5      |

Before you start, make sure `keelson-mcp --version` prints a version. If you
did not install the command globally, use `node` with the full path to
`packages/mcp/dist/cli.js` wherever this page says `keelson-mcp`. If you use
the installed desktop app instead, use the app's command and CLI path from
[desktop.md](desktop.md#use-it), with the environment variable
`ELECTRON_RUN_AS_NODE=1`.

## 1. Check the agent supports MCP

Look in the agent's documentation for "MCP", "MCP servers" or "context
servers". Keelson needs **stdio** servers (the agent starts a command and
talks to it over standard input and output). Almost every MCP-capable agent
supports this.

## 2. Find the agent's MCP settings file

Most agents keep MCP servers in a JSON or TOML file, either for your whole
user account or for one project. Common locations:

| Agent                    | Settings file                                                     | Servers key                        |
| ------------------------ | ----------------------------------------------------------------- | ---------------------------------- |
| Claude Code              | `~/.claude.json`, or `claude mcp add`                             | `mcpServers`                       |
| Codex CLI                | `~/.codex/config.toml`                                            | `[mcp_servers.<name>]`             |
| Cursor                   | `~/.cursor/mcp.json` or `<project>/.cursor/mcp.json`              | `mcpServers`                       |
| VS Code / GitHub Copilot | `<project>/.vscode/mcp.json`, or "MCP: Open User Configuration"   | `servers` (with `"type": "stdio"`) |
| Gemini CLI               | `~/.gemini/settings.json` or `<project>/.gemini/settings.json`    | `mcpServers`                       |
| Windsurf                 | `~/.codeium/windsurf/mcp_config.json`                             | `mcpServers`                       |
| Claude Desktop           | Settings → Developer → Edit Config (`claude_desktop_config.json`) | `mcpServers`                       |

Agents change these locations from time to time. If the file is not where
the table says, check the agent's MCP documentation; many agents also have a
settings screen or command that opens the file for you.

## 3. Add the Keelson memory server

Every agent needs the same three things:

- **Command:** `keelson-mcp`
- **Arguments:** `--project-dir <absolute path to the project>`
- **Environment (optional):** `KEELSON_RETENTION_DAYS=10` to delete decisions
  nobody changed or recalled for 10 days (pinned ones are kept)

Most agents use this JSON shape (put it under the servers key from the table):

```json
{
  "mcpServers": {
    "keelson": {
      "command": "keelson-mcp",
      "args": ["--project-dir", "/home/you/code/my-app"],
      "env": { "KEELSON_RETENTION_DAYS": "10" }
    }
  }
}
```

TOML agents (Codex) use:

```toml
[mcp_servers.keelson]
command = "keelson-mcp"
args = ["--project-dir", "/home/you/code/my-app"]
env = { "KEELSON_RETENTION_DAYS" = "10" }
```

**Which project folder?** Each project has its own memory in
`<project>/.keelson/memory.json`, so the server must know the project.

- In a **project** settings file, use the agent's workspace variable if it
  has one, such as `${workspaceFolder}` in Cursor and VS Code.
- If the agent always starts in the project folder (most terminal agents
  do), you can leave `--project-dir` out; Keelson then uses the folder the
  agent started in.
- In a **user-wide** settings file for an app that does not start in your
  project (Claude Desktop, Windsurf), give the absolute path. That agent then
  always uses that one project's memory.

## 4. Use your shared MCP servers (optional)

Your shared servers are listed in `~/.keelson/servers.json`, and their secrets
are in `~/.keelson/secrets.env`. For an agent that `sync` does not cover, add
one entry per server that starts it through Keelson:

```json
{
  "mcpServers": {
    "postgres": { "command": "keelson-mcp", "args": ["run", "postgres"] }
  }
}
```

`keelson-mcp run <name>` reads the server from `servers.json`, fills in
`${PLACEHOLDERS}` from `secrets.env`, and starts it. The agent's settings file
holds only the server's name, never a password or key, so it is safe to back
up or share. If you keep the list somewhere else, add `"--home", "<folder>"`
after `run <name>`.

Run `keelson-mcp run <name>` once in a terminal to check it: it says which
secret is missing (without showing values) if the server cannot start.

## 5. Use your shared skills (optional)

Skills are folders with a `SKILL.md` file. Agents that read skill folders
(Claude Code, Codex, Cursor and others that follow the same format) look for
them in a skills folder in your home directory. Link each skill folder there,
so editing it in one place updates every agent:

```bash
# Linux and macOS
ln -s /path/to/skills/my-skill ~/.<agent>/skills/my-skill
```

```bat
:: Windows (no admin rights needed)
mklink /J "%USERPROFILE%\.<agent>\skills\my-skill" "C:\path\to\skills\my-skill"
```

If the agent does not support skill folders, it can still use a skill: add a
line to its instructions file (step 6) such as "For database work, follow
/path/to/skills/postgresql-optimize/SKILL.md".

## 6. Tell the agent when to use the memory

Keelson sends usage instructions when the agent connects, but not every agent
shows them to the model. Add this to the agent's instructions file, such as
`AGENTS.md`, `CLAUDE.md`, `GEMINI.md`, `.cursor/rules` or
`.github/copilot-instructions.md`:

```text
This project keeps its decisions in Keelson.
Before choosing a library, pattern or approach, call the Keelson `recall`
tool with a short query and follow accepted decisions. When we settle a
decision, save it with `remember`; a person approves it in the dashboard.
```

## 7. Check it works

1. Restart the agent, or reload its MCP servers.
2. Check the agent lists the Keelson tools: `recall`, `search_memory`,
   `list_decisions`, `get_architecture`, `remember`, `supersede`, `forget`.
3. Ask it: "Recall our decisions about the database". It should call
   `recall`.
4. Ask it to remember a test decision, then open the dashboard
   (`keelson-mcp ui --project-dir <project>` or the desktop app). The
   decision appears under **Proposed**. Reject it to clean up.

To test the server without any agent, use the MCP Inspector:

```bash
npx @modelcontextprotocol/inspector keelson-mcp --project-dir .
```

## Windows notes

- Use double backslashes in JSON paths: `"C:\\Users\\you\\code\\my-app"`.
- `keelson-mcp` installed with npm is a `.cmd` file. If an agent cannot start
  it, use `"command": "cmd"` with `"args": ["/c", "keelson-mcp", ...]`, or
  `"command": "node"` with the full path to `cli.js` as the first argument.

## Troubleshooting

| Problem                                           | Fix                                                                                                                                                                    |
| ------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| The agent shows no Keelson tools                  | Check the settings file is the one the agent reads, the JSON or TOML is valid, and you restarted the agent. Look at the agent's MCP log for the error.                 |
| "command not found" or "spawn keelson-mcp ENOENT" | Apps started from the desktop may not see your shell's `PATH`. Use the absolute path to `keelson-mcp` (`which keelson-mcp`), or `node` with the full path to `cli.js`. |
| Decisions land in the wrong project               | `--project-dir` is missing or points elsewhere, so Keelson used the agent's start folder. Set it explicitly.                                                           |
| A shared server fails to start                    | Run `keelson-mcp run <name>` in a terminal; it names any missing secret. Add it to `~/.keelson/secrets.env`.                                                           |
| The agent never calls `recall`                    | Add the instructions from step 6, and ask it directly once to confirm the tool works.                                                                                  |
| A skill does not show up                          | Check the link points at a folder that contains `SKILL.md`, and start a new agent session.                                                                             |

Want `sync` and `skills` to set up another agent automatically? Each agent is
one entry in `packages/mcp/src/servers/agents.ts` (where its settings file
is, and how an entry is written), plus its skills folder in
`packages/mcp/src/servers/skills.ts`.
