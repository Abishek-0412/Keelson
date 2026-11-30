import type { Decision } from '@throughline/core';
import { useState } from 'react';
import { Link, useParams } from 'react-router';
import { DecisionEditor, type EditorMode } from '../components/DecisionEditor';
import { Markdown } from '../components/Markdown';
import { ReasonDialog } from '../components/dialogs';
import { Button, FlagList, SourceLabel, StatusBadge, TagList } from '../components/bits';
import { decisionAsMarkdown, errorMessage, formatDate, formatDateTime, pendingForgetRequests } from '../lib/format';
import { useProject, useStore } from '../lib/store';

export function DecisionDetail() {
  const { id } = useParams();
  const { data, run } = useProject();
  const { notify } = useStore();
  const [editor, setEditor] = useState<EditorMode | null>(null);
  const [reasonFor, setReasonFor] = useState<'reject' | 'forget' | null>(null);

  const d = data.decisions.find((x) => x.id === id);
  if (!d) {
    return (
      <div>
        <h1 className="mb-2 text-xl font-semibold">Decision not found</h1>
        <p className="text-muted">
          It is not in <strong>{data.project.name}</strong>. <Link to="/app/board">Back to the board</Link>
        </p>
      </div>
    );
  }
  const decision: Decision = d;
  const title = (x: string | null) => (x ? data.decisions.find((o) => o.id === x) : undefined);
  const predecessor = title(decision.predecessorId);
  const successor = title(decision.successorId);
  const related = decision.relatedDecisionIds.map((r) => data.decisions.find((o) => o.id === r)).filter((x): x is Decision => !!x);
  const notes = data.architecture_notes.filter((n) => n.linkedDecisionIds.includes(decision.id));
  const history = [
    ...data.events
      .filter((e) => e.decisionId === decision.id)
      .map((e) => ({ id: e.id, at: e.at, text: `${e.type.replace('_', ' ')}${e.detail ? `: ${e.detail}` : ''}`, actor: e.actor })),
  ].sort((a, b) => b.at.localeCompare(a.at));
  const pendingRequest = pendingForgetRequests(data).get(decision.id);
  const revisions = data.revisions.filter((r) => r.decisionId === decision.id).sort((a, b) => b.at.localeCompare(a.at));

  async function act(label: string, fn: Parameters<typeof run>[0]) {
    try {
      await run(fn);
      notify(label);
    } catch (e) {
      notify(errorMessage(e), 'error');
    }
  }

  return (
    <article>
      <header className="mb-4">
        <div className="mb-2 flex flex-wrap items-center gap-2">
          <StatusBadge status={decision.status} />
          {decision.pinned && <span className="text-xs">📌 Pinned</span>}
          {decision.forgottenAt && (
            <span className="rounded-full border border-border px-2 py-0.5 text-xs text-muted">
              Forgotten {formatDate(decision.forgottenAt)}
            </span>
          )}
          <SourceLabel source={decision.source} />
          <span className="text-xs text-muted">· {decision.id}</span>
        </div>
        <h1 className="text-2xl font-semibold">{decision.title}</h1>
        <p className="mt-1 text-xs text-muted">
          Created {formatDateTime(decision.createdAt)} · Updated {formatDateTime(decision.updatedAt)}
        </p>
      </header>

      <div className="mb-4 flex flex-wrap gap-2">
        {decision.status === 'proposed' && !decision.forgottenAt && (
          <>
            <Button variant="primary" onClick={() => act('Accepted', (m) => m.accept('human', decision.id))}>
              Accept
            </Button>
            <Button onClick={() => setReasonFor('reject')}>Reject</Button>
          </>
        )}
        {decision.status === 'accepted' && !decision.forgottenAt && (
          <Button onClick={() => setEditor({ kind: 'supersede', decision })}>Supersede</Button>
        )}
        <Button onClick={() => setEditor({ kind: 'edit', decision })}>Edit</Button>
        {!decision.forgottenAt && (
          <Button onClick={() => act(decision.pinned ? 'Unpinned' : 'Pinned', (m) => m.setPinned('human', decision.id, !decision.pinned))}>
            {decision.pinned ? 'Unpin' : 'Pin'}
          </Button>
        )}
        {decision.forgottenAt ? (
          <Button onClick={() => act('Restored', (m) => m.restore('human', decision.id))}>Restore</Button>
        ) : (
          <Button onClick={() => setReasonFor('forget')}>Forget</Button>
        )}
        <Button
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(decisionAsMarkdown(decision));
              notify('Copied as Markdown');
            } catch {
              notify('Copy failed', 'error');
            }
          }}
        >
          Copy as Markdown
        </Button>
      </div>

      {pendingRequest && (
        <div role="note" className="mb-3 rounded-md border border-proposed/50 bg-proposed/10 p-3 text-sm">
          <p>
            <strong>An agent asked to forget this decision</strong> ({formatDateTime(pendingRequest.at)}): “{pendingRequest.detail}”
          </p>
          <div className="mt-2">
            <Button onClick={() => setReasonFor('forget')}>Review and forget</Button>
          </div>
        </div>
      )}
      <FlagList flags={decision.flags} />
      {decision.forgottenReason && <p className="mt-2 text-sm text-muted">Forgotten because: {decision.forgottenReason}</p>}
      {decision.rejectedReason && (
        <p className="mt-2 rounded-md border border-rejected/40 bg-rejected/10 p-2 text-sm">Rejected because: {decision.rejectedReason}</p>
      )}

      <section className="my-5 rounded-xl border border-border bg-surface p-4">
        <Markdown text={decision.body} />
      </section>

      <div className="grid gap-5 md:grid-cols-2">
        <section>
          <h2 className="mb-2 font-semibold">Details</h2>
          <TagList tags={decision.tags} />
          <ul className="mt-2 space-y-1 text-sm">
            {predecessor && (
              <li>
                Replaces <Link to={`/app/d/${predecessor.id}`}>{predecessor.title}</Link>
              </li>
            )}
            {successor && (
              <li>
                Replaced by <Link to={`/app/d/${successor.id}`}>{successor.title}</Link>
              </li>
            )}
            {related.map((r) => (
              <li key={r.id}>
                Related: <Link to={`/app/d/${r.id}`}>{r.title}</Link>
              </li>
            ))}
            {notes.map((n) => (
              <li key={n.id}>
                Architecture note: <Link to={`/app/architecture#${n.id}`}>{n.title}</Link>
              </li>
            ))}
          </ul>
        </section>
        <section>
          <h2 className="mb-2 font-semibold">History</h2>
          <ol className="space-y-1 text-sm">
            {history.map((h) => (
              <li key={h.id} className="flex gap-2">
                <span className="shrink-0 text-xs text-muted">{formatDateTime(h.at)}</span>
                <span>
                  {h.text} <span className="text-xs text-muted">({h.actor})</span>
                </span>
              </li>
            ))}
          </ol>
          {revisions.length > 0 && (
            <details className="mt-3 text-sm">
              <summary className="cursor-pointer">Previous versions ({revisions.length})</summary>
              <ol className="mt-2 space-y-2">
                {revisions.map((r) => (
                  <li key={r.id} className="rounded-md border border-border p-2">
                    <p className="text-xs text-muted">
                      {formatDateTime(r.at)} · {r.summary} · was {r.previousStatus}
                    </p>
                    <p className="font-medium">{r.previousTitle}</p>
                  </li>
                ))}
              </ol>
            </details>
          )}
        </section>
      </div>

      <DecisionEditor mode={editor} onClose={() => setEditor(null)} onSaved={() => notify('Saved')} />
      <ReasonDialog
        open={reasonFor !== null}
        title={reasonFor === 'reject' ? 'Reject proposal' : 'Forget decision'}
        description={
          reasonFor === 'reject'
            ? 'The reason stays on the card so agents and people can see why.'
            : 'Recall will skip this card. The timeline keeps a record, and you can restore it later.'
        }
        confirmLabel={reasonFor === 'reject' ? 'Reject' : 'Forget'}
        onClose={() => setReasonFor(null)}
        onConfirm={async (reason) => {
          if (reasonFor === 'reject') await run((m) => m.reject('human', { id: decision.id, reason }));
          else await run((m) => m.forget('human', { id: decision.id, reason }));
          notify(reasonFor === 'reject' ? 'Rejected' : 'Forgotten');
        }}
      />
    </article>
  );
}
