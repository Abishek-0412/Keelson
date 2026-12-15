/**
 * Keelson desktop: runs the `keelson-mcp ui` server inside the app
 * and shows the dashboard in a window. The page talks to the server over
 * 127.0.0.1 with its per-launch token, exactly as in a browser; the window
 * gets no Node access.
 */
import { existsSync } from 'node:fs';
import { cp, mkdir, readFile, writeFile } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { BrowserWindow, Menu, type MenuItemConstructorOptions, app, dialog, ipcMain, session, shell } from 'electron';
import { openProject } from 'keelson-mcp/dist/project.js';
import { defaultHome } from 'keelson-mcp/dist/servers/config.js';
import type { Launcher } from 'keelson-mcp/dist/servers/sync.js';
import { type UiServer, startUiServer } from 'keelson-mcp/dist/ui-server.js';
import { addRecent, parseRecent, projectArg } from './projects.js';
import { checkForUpdatesByHand, startUpdates } from './updates.js';

/** Set when running as an AppImage: the path of the .AppImage file itself. */
const APPIMAGE = process.env.APPIMAGE;
/** The built dashboard: next to the app once packaged, or apps/web/dist in the repo. */
const WEB_DIR = app.isPackaged ? join(process.resourcesPath, 'web') : fileURLToPath(new URL('../../web/dist/', import.meta.url));
/** Window and taskbar icon (Linux and Windows); installers take theirs from build/ too. */
const ICON = app.isPackaged ? join(process.resourcesPath, 'icon.png') : fileURLToPath(new URL('../build/icon.png', import.meta.url));
/** The page's only bridge to the app (update banner). Next to main.mjs once packaged, in dist/ from the repo. */
const PRELOAD = fileURLToPath(new URL('./preload.cjs', import.meta.url));
/** Unpackaged, argv includes the app folder itself; leave it out when looking for a project folder. */
const APP_PATH = app.isPackaged ? undefined : app.getAppPath();

/**
 * The CLI that agents start: bundled in the installed app's resources, or packages/mcp/dist in the repo.
 * An AppImage mounts at a new temporary path on every launch, so agents get a copy at a fixed path.
 */
async function cliPath(): Promise<string> {
  if (!app.isPackaged) return fileURLToPath(import.meta.resolve('keelson-mcp/dist/cli.js'));
  const bundled = join(process.resourcesPath, 'keelson');
  if (!APPIMAGE) return join(bundled, 'cli.mjs');
  const stable = join(app.getPath('userData'), 'cli');
  await cp(bundled, stable, { recursive: true, force: true });
  return join(stable, 'cli.mjs');
}
let cli = '';

/** Agents start shared servers with this app's own binary running the CLI as Node, so Node need not be installed. */
const launcher = (): Launcher => ({ command: APPIMAGE ?? process.execPath, args: [cli], env: { ELECTRON_RUN_AS_NODE: '1' } });

const recentFile = () => join(app.getPath('userData'), 'recent-projects.json');
let recent: string[] = [];
let win: BrowserWindow | null = null;
let ui: UiServer | null = null;
let current: { dir: string; file: string } | null = null;

async function saveRecent(): Promise<void> {
  await mkdir(dirname(recentFile()), { recursive: true });
  await writeFile(recentFile(), JSON.stringify(recent, null, 2), { mode: 0o600 });
}

/** Starts a server over the folder's memory file and shows it; the previous project's server stops. */
async function openFolder(dir: string): Promise<void> {
  if (!win) return;
  try {
    const project = openProject(dir);
    await project.adapter.read();
    const next = await startUiServer({
      adapter: project.adapter,
      webDir: WEB_DIR,
      port: 0,
      servers: { home: defaultHome(), launcher: launcher() },
      desktop: true,
      projectDir: project.dir,
    });
    const previous = ui;
    ui = next;
    current = { dir: project.dir, file: project.file };
    win.setTitle(`${basename(project.dir)} · Keelson`);
    await win.loadURL(next.url);
    await previous?.close();
    recent = addRecent(recent, project.dir);
    await saveRecent();
  } catch (e) {
    dialog.showErrorBox('Could not open this project', `${dir}\n\n${e instanceof Error ? e.message : String(e)}`);
  }
  buildMenu();
}

/** File > Open Project…, also reachable from the dashboard's "Open a project folder" buttons. */
async function chooseAndOpen(): Promise<void> {
  const dir = await chooseFolder();
  if (dir) await openFolder(dir);
}

/** Only the dashboard this app is serving may ask to open a folder. */
const fromDashboard = (url: string) => ui !== null && url.startsWith(`${new URL(ui.url).origin}/`);

async function chooseFolder(): Promise<string | undefined> {
  const options = { title: 'Open a project folder', properties: ['openDirectory' as const, 'createDirectory' as const] };
  const picked = win ? await dialog.showOpenDialog(win, options) : await dialog.showOpenDialog(options);
  return picked.canceled ? undefined : picked.filePaths[0];
}

function buildMenu(): void {
  const recentItems: MenuItemConstructorOptions[] = recent.length
    ? [
        ...recent.map((dir) => ({ label: dir, click: () => void openFolder(dir) })),
        { type: 'separator' },
        {
          label: 'Clear Recent',
          click: () => {
            recent = current ? [current.dir] : [];
            void saveRecent().then(buildMenu);
          },
        },
      ]
    : [{ label: 'No recent projects', enabled: false }];
  const template: MenuItemConstructorOptions[] = [
    {
      label: 'File',
      submenu: [
        {
          label: 'Open Project…',
          accelerator: 'CmdOrCtrl+O',
          click: chooseAndOpen,
        },
        { label: 'Open Recent', submenu: recentItems },
        { type: 'separator' },
        { label: 'Show Memory File', enabled: current !== null, click: () => current && shell.showItemInFolder(current.file) },
        { type: 'separator' },
        { role: 'quit' },
      ],
    },
    { role: 'editMenu' },
    {
      label: 'View',
      submenu: [
        { role: 'reload' },
        ...(app.isPackaged ? [] : [{ role: 'toggleDevTools' } as const]),
        { type: 'separator' },
        { role: 'resetZoom' },
        { role: 'zoomIn' },
        { role: 'zoomOut' },
        { type: 'separator' },
        { role: 'togglefullscreen' },
      ],
    },
    {
      label: 'Help',
      submenu: [
        { label: 'Check for Updates…', click: checkForUpdatesByHand },
        { label: `Version ${app.getVersion()}`, enabled: false },
      ],
    },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

function createWindow(): BrowserWindow {
  const w = new BrowserWindow({
    width: 1280,
    height: 860,
    minWidth: 720,
    minHeight: 500,
    show: false,
    title: 'Keelson',
    icon: ICON,
    webPreferences: { contextIsolation: true, sandbox: true, nodeIntegration: false, preload: PRELOAD },
  });
  // Open filling the screen; the user can restore it to the default size.
  w.once('ready-to-show', () => {
    w.maximize();
    w.show();
  });
  // Keep the project name in the title bar instead of the page's title.
  w.on('page-title-updated', (e) => e.preventDefault());
  // Only the dashboard loads in the window; other links open in the browser.
  const external = (url: string) => {
    if (/^https?:\/\//.test(url)) void shell.openExternal(url);
  };
  w.webContents.setWindowOpenHandler(({ url }) => {
    external(url);
    return { action: 'deny' };
  });
  w.webContents.on('will-navigate', (e, url) => {
    if (ui && new URL(url).origin === new URL(ui.url).origin) return;
    e.preventDefault();
    external(url);
  });
  w.on('closed', () => {
    win = null;
  });
  return w;
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  // A second launch (e.g. `keelson ~/code/other`) focuses this window and opens that folder.
  app.on('second-instance', (_e, argv, cwd) => {
    if (!win) return;
    if (win.isMinimized()) win.restore();
    win.focus();
    const dir = projectArg(argv, cwd, APP_PATH);
    if (dir) void openFolder(dir);
  });

  app.on('window-all-closed', () => app.quit());
  app.on('will-quit', () => void ui?.close());

  app.whenReady().then(async () => {
    // The dashboard needs no device access; only writing to the clipboard (copy buttons) is allowed.
    session.defaultSession.setPermissionRequestHandler((_wc, permission, done) => done(permission === 'clipboard-sanitized-write'));
    cli = await cliPath();
    recent = parseRecent(await readFile(recentFile(), 'utf8').catch(() => null)).filter((d) => existsSync(d));
    win = createWindow();
    startUpdates(() => win, fromDashboard);
    buildMenu();
    ipcMain.handle('keelson:open-project', (e) => (fromDashboard(e.senderFrame?.url ?? '') ? chooseAndOpen() : undefined));
    // Until a project opens there is nothing to show, so keep asking for a folder or quit.
    let dir = projectArg(process.argv, process.cwd(), APP_PATH) ?? recent[0] ?? (await chooseFolder());
    while (dir) {
      await openFolder(dir);
      if (ui) return;
      dir = await chooseFolder();
    }
    app.quit();
  });
}
