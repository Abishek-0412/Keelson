import { Button } from '../bits';

/** Shown for a repo with no rulewarden.yaml: one button creates it with the built-in rules on. */
export function SetupCard({ repo, busy, onSetup }: { repo: string; busy: boolean; onSetup: () => void }) {
  return (
    <section className="mb-8 max-w-2xl rounded-2xl border border-border bg-surface p-5 text-sm">
      <p className="mb-3">
        <code>{repo}</code> has no <code>rulewarden.yaml</code> yet. Set it up to start with the built-in rules on.
      </p>
      <Button variant="primary" disabled={busy} onClick={onSetup}>
        Set up Rulewarden
      </Button>
    </section>
  );
}
