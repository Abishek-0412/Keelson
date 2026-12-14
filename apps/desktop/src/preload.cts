/**
 * The only bridge between the dashboard page and the app: update status and
 * the Install button. The page still gets no Node access. Sandboxed preloads
 * must be CommonJS, hence .cts.
 */
import electron = require('electron');

const { contextBridge, ipcRenderer } = electron;

contextBridge.exposeInMainWorld('keelsonDesktop', {
  getUpdate: () => ipcRenderer.invoke('keelson:update-state'),
  installUpdate: () => ipcRenderer.invoke('keelson:update-install'),
  onUpdate: (callback: (state: unknown) => void) => {
    const listener = (_e: unknown, state: unknown) => callback(state);
    ipcRenderer.on('keelson:update', listener);
    return () => {
      ipcRenderer.removeListener('keelson:update', listener);
    };
  },
});
