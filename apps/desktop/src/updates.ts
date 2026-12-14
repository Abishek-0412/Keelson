/**
 * Updates from the newest GitHub release (electron-builder's `publish` setting).
 * The app checks quietly; the page shows a banner when a newer version exists,
 * and installs it only when the user clicks Install: download, then restart.
 */
import { type BrowserWindow, app, dialog, ipcMain } from 'electron';
import electronUpdater from 'electron-updater';

const { autoUpdater } = electronUpdater;

/** Mirrored in apps/web/src/lib/desktop.ts. */
export type UpdateState =
  | { status: 'idle' }
  | { status: 'available'; version: string }
  | { status: 'downloading'; version: string; percent: number }
  | { status: 'ready'; version: string }
  | { status: 'error'; version: string; message: string };

const CHECK_EVERY_MS = 6 * 60 * 60 * 1000;

let state: UpdateState = { status: 'idle' };
let window: () => BrowserWindow | null = () => null;
let manual = false;

function set(next: UpdateState): void {
  state = next;
  window()?.webContents.send('keelson:update', state);
}

async function check(byHand: boolean): Promise<void> {
  if (state.status === 'downloading' || state.status === 'ready') return;
  manual = byHand;
  try {
    await autoUpdater.checkForUpdates();
  } catch (e) {
    // A quiet check fails silently (offline, no release yet); a check from the menu says why.
    if (byHand) dialog.showErrorBox('Could not check for updates', e instanceof Error ? e.message : String(e));
  }
}

function install(): void {
  if (state.status !== 'available' && state.status !== 'error') return;
  set({ status: 'downloading', version: state.version, percent: 0 });
  autoUpdater.downloadUpdate().catch(() => {
    // The 'error' event reports it.
  });
}

/**
 * Starts checking for updates and answers the page. `trusted` accepts only the
 * dashboard's own origin, so no other page can start an install.
 */
export function startUpdates(getWindow: () => BrowserWindow | null, trusted: (url: string) => boolean): void {
  window = getWindow;
  ipcMain.handle('keelson:update-state', (e) => (trusted(e.senderFrame?.url ?? '') ? state : { status: 'idle' }));
  ipcMain.handle('keelson:update-install', (e) => {
    if (trusted(e.senderFrame?.url ?? '')) install();
  });
  // Unpackaged (npm run desktop) there is nothing to update.
  if (!app.isPackaged) return;

  autoUpdater.autoDownload = false;
  autoUpdater.autoInstallOnAppQuit = false;
  autoUpdater.logger = null;
  autoUpdater.on('update-available', (info) => set({ status: 'available', version: info.version }));
  autoUpdater.on('update-not-available', () => {
    if (manual)
      void dialog.showMessageBox({ message: 'Keelson is up to date', detail: `You have the newest version, ${app.getVersion()}.` });
  });
  autoUpdater.on('download-progress', (p) => {
    if (state.status === 'downloading') set({ ...state, percent: Math.round(p.percent) });
  });
  autoUpdater.on('update-downloaded', (info) => {
    set({ status: 'ready', version: info.version });
    // The user asked to install, so restart into the new version now.
    setTimeout(() => autoUpdater.quitAndInstall(true, true), 1500);
  });
  autoUpdater.on('error', (e) => {
    if (state.status === 'downloading') set({ status: 'error', version: state.version, message: e.message });
  });

  void check(false);
  setInterval(() => void check(false), CHECK_EVERY_MS).unref();
}

/** Help → Check for Updates… */
export function checkForUpdatesByHand(): void {
  if (!app.isPackaged) {
    void dialog.showMessageBox({ message: 'Updates work in the installed app', detail: 'This copy runs from the source code.' });
    return;
  }
  void check(true);
}
