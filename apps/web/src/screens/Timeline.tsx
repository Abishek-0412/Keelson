import { type Actor, type EventType, STATUSES, type Status } from '@throughline/core';
import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { DecisionEditor, type EditorMode } from '../components/DecisionEditor';
import { Button, PageHeader, STATUS_LABEL, StatusBadge, inputClass } from '../components/bits';
import { formatDateTime } from '../lib/format';
import { useProject, useStore } from '../lib/store';

const EVENT_LABEL: Record<EventType, string> = {
  created: 'Created',
  edited: 'Edited',
  accepted: 'Accepted',
  rejected: 'Rejected',
  superseded: 'Superseded',
  forgotten: 'Forgotten',
  forget_requested: 'Forget requested',
  restored: 'Restored',
  pinned: 'Pinned',
  unpinned: 'Unpinned',
  imported: 'Imported',
  expired: 'Expired',
};

export function Timeline() {
  const { data } = useProject();
  const { notify } = useStore();
  const navigate = useNavigate();
  const [status, setStatus] = useState<Status | ''>('');
  const [tag, setTag] = useState('');
  const [source, setSource] = useState<Actor | ''>('');
  const [editor, setEditor] = useState<EditorMode | null>(null);

  const byId = useMemo(() => new Map(data.decisions.map((d) => [d.id, d])), [data]);
  const allTags = useMemo(() => [...new Set(data.decisions.flatMap((d) => d.tags))].sort(), [data]);

  const events = [...data.events]
    .sort((a, b) => b.at.localeCompare(a.at))
    .filter((e) => {
      const d = e.decisionId ? byId.get(e.decisionId) : undefined;
      if (source && e.actor !== source) return false;
      if (status && d?.status !== status) return false;
      if (tag && !d?.tags.includes(tag)) return false;
      return true;
    });

  return (
    <>
      <PageHeader title="Timeline">
        <Button variant="primary" onClick={() => setEditor({ kind: 'new' })}>
          Remember
        </Button>
      </PageHeader>
      <div className="mb-4 flex flex-wrap gap-3 text-sm">
        <label className="flex items-center gap-2">
          Status
          <select className={`${inputClass} w-auto`} value={status} onChange={(e) => setStatus(e.target.value as Status | '')}>
            <option value="">Any</option>
            {STATUSES.map((s) => (
              <option key={s} value={s}>
                {STATUS_LABEL[s]}
              </option>
            ))}
          </select>
        </label>
        <label className="flex items-center gap-2">
          Tag
          <select className={`${inputClass} w-auto`} value={tag} onChange={(e) => setTag(e.target.value)}>
            <option value="">Any</option>
            {allTags.map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </select>
        </label>
        <label className="flex items-center gap-2">
          Source
          <select className={`${inputClass} w-auto`} value={source} onChange={(e) => setSource(e.target.value as Actor | '')}>
            <option value="">Any</option>
            <option value="human">Human</option>
            <option value="agent">Agent</option>
          </select>
        </label>
      </div>

      {events.length === 0 ? (
        <p className="text-muted">No events match these filters.</p>
      ) : (
        <ol aria-label="Events" className="divide-y divide-border rounded-xl border border-border bg-surface">
          {events.map((e) => {
            const d = e.decisionId ? byId.get(e.decisionId) : undefined;
            return (
              <li key={e.id} className="flex flex-wrap items-baseline gap-x-3 gap-y-1 p-3 text-sm">
                <span className="w-32 shrink-0 text-xs text-muted">{formatDateTime(e.at)}</span>
                <span className="font-medium">{EVENT_LABEL[e.type]}</span>
                {d ? (
                  <Link to={`/app/d/${d.id}`} className="hover:underline">
                    {d.title}
                  </Link>
                ) : (
                  <span className="text-muted">{e.detail}</span>
                )}
                {d && <StatusBadge status={d.status} />}
                <span className="ml-auto text-xs text-muted">{e.actor === 'agent' ? 'Agent' : 'Human'}</span>
                {d && e.detail && e.type !== 'created' && <span className="basis-full pl-0 text-xs text-muted sm:pl-35">{e.detail}</span>}
              </li>
            );
          })}
        </ol>
      )}
      <DecisionEditor
        mode={editor}
        onClose={() => setEditor(null)}
        onSaved={(d) => {
          notify(`Saved “${d.title}”`);
          navigate(`/app/d/${d.id}`);
        }}
      />
    </>
  );
}
