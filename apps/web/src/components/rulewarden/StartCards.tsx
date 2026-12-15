import { desktopBridge } from '../../lib/desktop';
import { Button } from '../bits';

const card = 'max-w-3xl rounded-2xl border border-border bg-surface p-5 text-sm';

/** The open folder has no git repos: say what to open, and open it in one click in the desktop app. */
export function OpenFolderCard() {
  const bridge = desktopBridge();
  return (
    <section aria-labelledby="open-folder-title" className={card}>
      <h2 id="open-folder-title" className="mb-1 text-base font-semibold">
        Open a folder that has git repos
      </h2>
      <p className="mb-4 text-muted">
        Rulewarden keeps its rules in each git repo. The folder Keelson has open is not a git repo and holds none directly inside it. Open
        your repo, or the folder that holds your repos.
      </p>
      {bridge ? (
        <div className="flex flex-wrap items-center gap-3">
          <Button variant="primary" onClick={() => void bridge.openProject()}>
            Open a project folder
          </Button>
          <span className="text-muted">
            or <b className="font-semibold text-text">File → Open Project…</b> (<kbd>Ctrl</kbd>+<kbd>O</kbd>)
          </span>
        </div>
      ) : (
        <p className="text-muted">
          Stop this dashboard and start it again on that folder: <code>keelson-mcp ui --project-dir /path/to/your/repo</code>
        </p>
      )}
    </section>
  );
}

/** In the browser demo: the page edits files on your computer, so it needs the app. */
export function NeedsAppCard() {
  return (
    <section aria-labelledby="needs-app-title" className={card}>
      <h2 id="needs-app-title" className="mb-1 text-base font-semibold">
        Rulewarden needs Keelson on your computer
      </h2>
      <p className="mb-4 text-muted">
        This page edits <code>rulewarden.yaml</code> in the git repos on your computer, so it works in the desktop app or the local
        dashboard, not in this browser demo.
      </p>
      <a
        href="https://github.com/Abishek-0412/Keelson/releases/latest"
        target="_blank"
        rel="noreferrer"
        className="inline-flex rounded-lg bg-accent px-3 py-1.5 font-medium text-accent-fg no-underline hover:opacity-90"
      >
        Download the desktop app
      </a>
    </section>
  );
}
