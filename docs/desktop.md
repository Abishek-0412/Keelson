# Desktop app

The Keelson desktop app is the dashboard in its own window, for Ubuntu (and
other Linux) and Windows. It includes everything it needs: you do not have to
install Node, npm or the `keelson-mcp` command.

## Install

| System          | File                            | How                                                                                                                                         |
| --------------- | ------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| Ubuntu / Debian | `Keelson-linux-amd64.deb`       | `sudo apt install ./Keelson-linux-amd64.deb`, then open **Keelson** from the app menu, or run `keelson` in a terminal                       |
| Any Linux       | `Keelson-linux-x86_64.AppImage` | `chmod +x Keelson-linux-x86_64.AppImage`, then run it. Ubuntu 22.04 and later first need `sudo apt install libfuse2t64` (22.04: `libfuse2`) |
| Windows 10/11   | `Keelson-Setup-x64.exe`         | Run it. It installs for your user only (no administrator rights) and adds Keelson to the Start menu                                         |

Download them from the website's **Download** section or the repository's
**Releases** page, or build them yourself (see
[Build the installers](#build-the-installers)). The file names stay the same
for every version, so these links always give the newest release:

- `https://github.com/Abishek-0412/Keelson/releases/latest/download/Keelson-Setup-x64.exe`
- `https://github.com/Abishek-0412/Keelson/releases/latest/download/Keelson-linux-amd64.deb`
- `https://github.com/Abishek-0412/Keelson/releases/latest/download/Keelson-linux-x86_64.AppImage`

**Windows "protected your PC" warning:** the installer is not code-signed, so
Windows SmartScreen shows a warning the first time. Click **More info → Run
anyway**. A code-signing certificate removes the warning.

**Prefer the .deb on Ubuntu.** An AppImage is a single file you can keep
anywhere, but agent configs then point at that file: if you move or delete it,
re-sync from the MCP servers page.

## Use it

1. Open Keelson. The first time, choose a project folder. Its memory is kept
   in `<project>/.keelson/memory.json`, the same file your agents use.
2. **File → Open Project…** (Ctrl+O) switches project; **File → Open Recent**
   lists the last ten. The window title shows the open project.
3. Open **Connect**, choose your agent, and copy the settings it shows. They
   are filled in for the open project and the installed app.
4. On **MCP servers** and **Skills**, click **Review and sync** to set up
   Claude Code, Codex and Cursor. The installed app writes itself into their
   configs, so agents start shared servers through the app:

   | System        | Command agents run                            | Extra argument and environment                                          |
   | ------------- | --------------------------------------------- | ----------------------------------------------------------------------- |
   | Ubuntu (.deb) | `/opt/Keelson/keelson`                        | `/opt/Keelson/resources/keelson/cli.mjs`, `ELECTRON_RUN_AS_NODE=1`      |
   | AppImage      | the `.AppImage` file                          | a copy of the CLI in `~/.config/Keelson/cli/`, `ELECTRON_RUN_AS_NODE=1` |
   | Windows       | `%LOCALAPPDATA%\Programs\Keelson\Keelson.exe` | `...\Keelson\resources\keelson\cli.mjs`, `ELECTRON_RUN_AS_NODE=1`       |

   You can use the same command and argument, plus `--project-dir <project>`,
   to connect an agent to the memory by hand.

   To bring in servers you already use, click **Import** and choose an
   `.mcp.json` (Claude Code, Cursor, Claude Desktop) or VS Code `mcp.json`.
   Secret values move into `secrets.env`; the list keeps `${NAME}`
   placeholders. **Export** downloads the list as `.mcp.json`, without
   secrets. **Add server** adds one by hand.

5. On **Rulewarden**, set up rules that are checked on every commit in the
   git repos of the open folder: pick a repo, click **Set up Rulewarden**,
   switch rules on by category or **Turn all rules on**, and add your own.
   See [Check every commit with Rulewarden](how-to-run.md#check-every-commit-with-rulewarden).
6. Not sure what a page needs? Its setup steps are under its title, and the
   **i** button at the top opens them with screenshots.

**Where your data lives:** project memory in each project's `.keelson`
folder; the shared server list, secrets and skills list in `~/.keelson`
(Windows: `%USERPROFILE%\.keelson`); the recent-projects list in
`~/.config/Keelson` (Windows: `%APPDATA%\Keelson`). Uninstalling the app
removes none of these.

## Updates

Keelson checks for a new version when it starts and every few hours. When one
is out, a banner says so; click **Install update** and the app downloads it,
then restarts into the new version. On Ubuntu (.deb) it asks for your password
to install. **Help → Check for Updates…** checks right away.

Your decisions and settings are kept. Version 0.1.0 has no update check, so
install the next version by hand once.

## Uninstall

- Ubuntu: `sudo apt remove keelson`
- AppImage: delete the file
- Windows: **Settings → Apps → Keelson → Uninstall**

Re-sync or remove the Keelson entries in your agents afterwards, because they
point at the app.

## Build the installers

Build each system's installer on that system. Building the Windows installer on
Linux needs Wine and is not supported here.

**On Ubuntu** (from the repo root, after `npm ci`):

```bash
npm run desktop:linux
```

**On Windows** (PowerShell, after `npm ci`):

```powershell
npm run desktop:win
```

The files land in `apps/desktop/release/`. Each command builds the whole repo,
bundles the app and the CLI into `apps/desktop/stage/`, and runs
electron-builder with `apps/desktop/electron-builder.yml`.

**With GitHub Actions:** the **Desktop installers** workflow
(`.github/workflows/desktop.yml`) builds both on GitHub's Ubuntu and Windows
machines.

- Run it by hand from the **Actions** tab; the installers are attached to the
  run as downloadable artifacts.
- Or push a version tag to publish a release with the installers attached:

  ```bash
  git tag v0.1.0 && git push origin v0.1.0
  ```

To release a new version, change `version` in `apps/desktop/package.json`,
commit, then push a tag with that version. The website's download buttons then
point at the new files without any change.

## Troubleshooting

| Problem                                                             | Fix                                                                      |
| ------------------------------------------------------------------- | ------------------------------------------------------------------------ |
| The AppImage does not start: "dlopen(): error loading libfuse.so.2" | `sudo apt install libfuse2t64` (Ubuntu 24.04) or `libfuse2` (22.04)      |
| Agents cannot start shared servers after you moved the AppImage     | Open Keelson and click **Review and sync** on the MCP servers page again |
| Windows blocks the installer                                        | **More info → Run anyway** (the installer is not code-signed)            |
| The window opens but stays empty                                    | Start it from a terminal (`keelson`) and read the error it prints        |
