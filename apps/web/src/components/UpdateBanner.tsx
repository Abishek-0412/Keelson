import { useEffect, useState } from 'react';
import { type UpdateState, desktopBridge } from '../lib/desktop';
import { Button } from './bits';

/** Desktop app only: says when a newer Keelson is out and installs it on request. */
export function UpdateBanner() {
  const bridge = desktopBridge();
  const [state, setState] = useState<UpdateState>({ status: 'idle' });
  const [hidden, setHidden] = useState(false);

  useEffect(() => {
    if (!bridge) return;
    let live = true;
    void bridge.getUpdate().then((s) => live && setState(s));
    const stop = bridge.onUpdate(setState);
    return () => {
      live = false;
      stop();
    };
  }, [bridge]);

  if (!bridge || state.status === 'idle' || (hidden && state.status === 'available')) return null;

  const install = () => void bridge.installUpdate();
  return (
    <section
      aria-label="App update"
      className="mx-4 mt-4 flex flex-wrap items-center gap-x-4 gap-y-2 rounded-xl border border-accent/40 bg-accent/10 px-4 py-3 text-sm md:mx-6 lg:mx-8"
    >
      <span aria-hidden="true" className="grid size-8 shrink-0 place-items-center rounded-full bg-accent text-accent-fg">
        ↑
      </span>
      <div className="min-w-0 flex-1" role="status">
        {state.status === 'available' && (
          <p>
            <strong>Keelson {state.version} is available.</strong> Install it now; the app restarts when it is done.
          </p>
        )}
        {state.status === 'downloading' && (
          <>
            <p>
              <strong>Downloading Keelson {state.version}…</strong> {state.percent}%
            </p>
            <progress
              className="mt-1.5 h-1.5 w-full max-w-sm accent-accent"
              max={100}
              value={state.percent}
              aria-label="Download progress"
            />
          </>
        )}
        {state.status === 'ready' && (
          <p>
            <strong>Keelson {state.version} is ready.</strong> Restarting to finish installing…
          </p>
        )}
        {state.status === 'error' && (
          <p>
            <strong>The update could not be installed.</strong> {state.message}
          </p>
        )}
      </div>
      {state.status === 'available' && (
        <div className="flex gap-2">
          <Button variant="primary" onClick={install}>
            Install update
          </Button>
          <Button variant="ghost" onClick={() => setHidden(true)}>
            Later
          </Button>
        </div>
      )}
      {state.status === 'error' && (
        <Button variant="primary" onClick={install}>
          Try again
        </Button>
      )}
    </section>
  );
}
