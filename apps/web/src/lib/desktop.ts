/** What the desktop app's preload (apps/desktop/src/preload.cts) exposes. Absent in a browser. */

/** Mirrors UpdateState in apps/desktop/src/updates.ts. */
export type UpdateState =
  | { status: 'idle' }
  | { status: 'available'; version: string }
  | { status: 'downloading'; version: string; percent: number }
  | { status: 'ready'; version: string }
  | { status: 'error'; version: string; message: string };

export interface DesktopBridge {
  getUpdate(): Promise<UpdateState>;
  installUpdate(): Promise<void>;
  onUpdate(callback: (state: UpdateState) => void): () => void;
  /** Shows the folder picker and opens the chosen folder as the project. */
  openProject(): Promise<void>;
}

export function desktopBridge(): DesktopBridge | undefined {
  return (window as { keelsonDesktop?: DesktopBridge }).keelsonDesktop;
}
