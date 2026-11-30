import { type ArchitectureNote, SECTIONS } from '@throughline/core';
import { useState } from 'react';
import { Link } from 'react-router';
import { Markdown } from '../components/Markdown';
import { NoteEditor, SECTION_LABEL } from '../components/dialogs';
import { Button, PageHeader } from '../components/bits';
import { formatDate } from '../lib/format';
import { useProject } from '../lib/store';

export function Architecture() {
  const { data } = useProject();
  const [editing, setEditing] = useState<{ note: ArchitectureNote | null } | null>(null);
  const titleOf = (id: string) => data.decisions.find((d) => d.id === id)?.title ?? id;

  return (
    <>
      <PageHeader title="Architecture">
        <Button variant="primary" onClick={() => setEditing({ note: null })}>
          New note
        </Button>
      </PageHeader>
      <p className="mb-5 max-w-2xl text-sm text-muted">
        Living notes on stack, conventions and constraints. Agents read this page through <code>get_architecture</code>.
      </p>
      {SECTIONS.map((s) => {
        const notes = data.architecture_notes.filter((n) => n.section === s);
        if (s === 'other' && notes.length === 0) return null;
        return (
          <section key={s} aria-labelledby={`sec-${s}`} className="mb-6">
            <h2 id={`sec-${s}`} className="mb-2 text-lg font-semibold">
              {SECTION_LABEL[s]}
            </h2>
            {notes.length === 0 && <p className="text-sm text-muted">No notes yet.</p>}
            {notes.map((n) => (
              <article key={n.id} id={n.id} className="mb-3 rounded-xl border border-border bg-surface p-4">
                <div className="mb-2 flex items-center justify-between gap-2">
                  <h3 className="font-medium">{n.title}</h3>
                  <Button variant="ghost" onClick={() => setEditing({ note: n })} aria-label={`Edit ${n.title}`}>
                    Edit
                  </Button>
                </div>
                <Markdown text={n.body} />
                {n.linkedDecisionIds.length > 0 && (
                  <ul className="mt-3 flex flex-wrap gap-2 text-xs">
                    {n.linkedDecisionIds.map((id) => (
                      <li key={id}>
                        <Link to={`/app/d/${id}`} className="rounded bg-surface-2 px-2 py-0.5 hover:underline">
                          {titleOf(id)}
                        </Link>
                      </li>
                    ))}
                  </ul>
                )}
                <p className="mt-2 text-xs text-muted">Updated {formatDate(n.updatedAt)}</p>
              </article>
            ))}
          </section>
        );
      })}
      <NoteEditor open={editing !== null} note={editing?.note ?? null} onClose={() => setEditing(null)} />
    </>
  );
}
