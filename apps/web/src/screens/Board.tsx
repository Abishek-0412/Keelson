import { type Decision, STATUSES, type Status } from '@throughline/core';
import { useState } from 'react';
import { Link } from 'react-router';
import { DecisionEditor, type EditorMode } from '../components/DecisionEditor';
import { ReasonDialog } from '../components/dialogs';
import { Button, FlagList, PageHeader, STATUS_LABEL, SourceLabel, TagList } from '../components/bits';
import { errorMessage, formatDate, pendingForgetRequests } from '../lib/format';
import { useProject, useStore } from '../lib/store';

const EMPTY: Record<Status, string> = {
  proposed: 'Nothing waiting for review.',
  accepted: 'No accepted decisions yet.',
  superseded: 'Nothing superseded.',
  rejected: 'Nothing rejected.',
};

export function Board() {
  const { data, run } = useProject();
  const { notify } = useStore();
  const [editor, setEditor] = useState<EditorMode | null>(null);
  const [rejecting, setRejecting] = useState<Decision | null>(null);

  const forgetRequests = [...pendingForgetRequests(data)];
  const visible = data.decisions.filter((d) => !d.forgottenAt);
  const byStatus = (s: Status) =>
    visible.filter((d) => d.status === s).sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.updatedAt.localeCompare(a.updatedAt));

  async function accept(d: Decision) {
    try {
      await run((m) => m.accept('human', d.id));
      notify(`Accepted “${d.title}”`);
    } catch (e) {
      notify(errorMessage(e), 'error');
    }
  }

  return (
    <>
      <PageHeader title="Decision board">
        <Button variant="primary" onClick={() => setEditor({ kind: 'new' })}>
          Remember
        </Button>
      </PageHeader>
      {forgetRequests.length > 0 && (
        <section aria-labelledby="forget-requests" className="mb-4 rounded-xl border border-proposed/50 bg-proposed/10 p-3 text-sm">
          <h2 id="forget-requests" className="mb-1 font-semibold">
            Forget requests from agents ({forgetRequests.length})
          </h2>
          <ul className="list-disc pl-5">
            {forgetRequests.map(([id, e]) => (
              <li key={id}>
                <Link to={`/app/d/${id}`}>{data.decisions.find((d) => d.id === id)?.title}</Link>: “{e.detail}”
              </li>
            ))}
          </ul>
        </section>
      )}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {STATUSES.map((s) => {
          const cards = byStatus(s);
          return (
            <section key={s} aria-labelledby={`col-${s}`} className="rounded-xl border border-border bg-surface-2/50 p-3">
              <h2 id={`col-${s}`} className="mb-3 flex items-center justify-between text-sm font-semibold">
                <span>
                  {STATUS_LABEL[s]}
                  {s === 'proposed' && <span className="ml-1 font-normal text-muted">(inbox)</span>}
                </span>
                <span className="rounded-full bg-surface px-2 text-xs text-muted">{cards.length}</span>
              </h2>
              {cards.length === 0 ? (
                <p className="rounded-lg border border-dashed border-border p-4 text-center text-sm text-muted">{EMPTY[s]}</p>
              ) : (
                <ul className="space-y-2">
                  {cards.map((d) => (
                    <li key={d.id} className="rounded-lg border border-border bg-surface p-3 shadow-sm" data-testid={`card-${d.id}`}>
                      <Link to={`/app/d/${d.id}`} className="font-medium hover:underline">
                        {d.pinned && (
                          <span role="img" aria-label="Pinned">
                            📌
                          </span>
                        )}
                        {d.title}
                      </Link>
                      <div className="mt-2 flex flex-wrap items-center gap-2">
                        <TagList tags={d.tags} />
                      </div>
                      <div className="mt-2 flex items-center justify-between">
                        <SourceLabel source={d.source} />
                        <span className="text-xs text-muted">{formatDate(d.updatedAt)}</span>
                      </div>
                      <div className="mt-2">
                        <FlagList flags={d.flags} />
                      </div>
                      {s === 'proposed' && (
                        <div className="mt-3 flex gap-2">
                          <Button variant="primary" onClick={() => accept(d)} aria-label={`Accept ${d.title}`}>
                            Accept
                          </Button>
                          <Button onClick={() => setRejecting(d)} aria-label={`Reject ${d.title}`}>
                            Reject
                          </Button>
                        </div>
                      )}
                      {s === 'accepted' && (
                        <div className="mt-3">
                          <Button onClick={() => setEditor({ kind: 'supersede', decision: d })} aria-label={`Supersede ${d.title}`}>
                            Supersede
                          </Button>
                        </div>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </section>
          );
        })}
      </div>

      <DecisionEditor mode={editor} onClose={() => setEditor(null)} onSaved={(d) => notify(`Saved “${d.title}”`)} />
      <ReasonDialog
        open={rejecting !== null}
        title="Reject proposal"
        description={rejecting ? `Why is “${rejecting.title}” rejected? The reason stays on the card.` : ''}
        confirmLabel="Reject"
        onClose={() => setRejecting(null)}
        onConfirm={async (reason) => {
          const d = rejecting as Decision;
          await run((m) => m.reject('human', { id: d.id, reason }));
          notify(`Rejected “${d.title}”`);
        }}
      />
    </>
  );
}
