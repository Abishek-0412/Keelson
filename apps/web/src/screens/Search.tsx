import { type RecallItem, STATUSES, type Status, tokenize } from '@throughline/core';
import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { Highlight, PageHeader, STATUS_LABEL, StatusBadge, inputClass } from '../components/bits';
import { errorMessage } from '../lib/format';
import { useProject } from '../lib/store';

export function Search() {
  const { data, query: read } = useProject();
  const [params, setParams] = useSearchParams();
  const query = params.get('q') ?? '';
  const [tags, setTags] = useState<string[]>([]);
  const [statuses, setStatuses] = useState<Status[]>([]);
  const [results, setResults] = useState<RecallItem[]>([]);
  const [error, setError] = useState('');

  const allTags = useMemo(() => [...new Set(data.decisions.filter((d) => !d.forgottenAt).flatMap((d) => d.tags))].sort(), [data]);
  const terms = tokenize(query);

  // biome-ignore lint/correctness/useExhaustiveDependencies: `data` changes after every write; re-running keeps results current.
  useEffect(() => {
    let cancelled = false;
    read((m) =>
      m.searchMemory({
        query,
        limit: 20,
        ...(tags.length ? { tags } : {}),
        // Empty search: pinned and recent accepted items only.
        ...(statuses.length ? { statuses } : !query && !tags.length ? { statuses: ['accepted' as const] } : {}),
      }),
    )
      .then((r) => {
        if (cancelled) return;
        setResults(r);
        setError('');
      })
      .catch((e: unknown) => {
        if (!cancelled) setError(errorMessage(e));
      });
    return () => {
      cancelled = true;
    };
  }, [query, tags, statuses, data, read]);

  const toggle = <T,>(list: T[], v: T) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);

  return (
    <>
      <PageHeader title="Search" />
      <search className="mb-4 block">
        <form onSubmit={(e) => e.preventDefault()}>
          <label className="block text-sm">
            <span className="sr-only">Search decisions and notes</span>
            <input
              type="search"
              className={inputClass}
              placeholder="Search decisions and notes, e.g. auth"
              value={query}
              onChange={(e) => setParams(e.target.value ? { q: e.target.value } : {}, { replace: true })}
              autoFocus
            />
          </label>
        </form>
      </search>
      <fieldset className="mb-3 flex flex-wrap gap-1">
        <legend className="sr-only">Filter by tag</legend>
        {allTags.map((t) => (
          <button
            key={t}
            type="button"
            aria-pressed={tags.includes(t)}
            onClick={() => setTags((l) => toggle(l, t))}
            className="rounded-full border border-border px-2 py-0.5 text-xs aria-pressed:border-accent aria-pressed:bg-accent/15 aria-pressed:text-accent"
          >
            #{t}
          </button>
        ))}
      </fieldset>
      <fieldset className="mb-5 flex flex-wrap gap-3 text-sm">
        <legend className="sr-only">Filter by status</legend>
        {STATUSES.map((s) => (
          <label key={s} className="flex items-center gap-1">
            <input type="checkbox" checked={statuses.includes(s)} onChange={() => setStatuses((l) => toggle(l, s))} />
            {STATUS_LABEL[s]}
          </label>
        ))}
      </fieldset>

      {error && (
        <p role="alert" className="text-sm text-rejected">
          {error}
        </p>
      )}
      {!query && !tags.length && !statuses.length && <p className="mb-2 text-sm text-muted">Pinned and recent accepted items:</p>}
      <p className="sr-only" role="status">
        {results.length} results
      </p>
      {results.length === 0 ? (
        <p className="text-muted">No matches.</p>
      ) : (
        <ul aria-label="Results" className="space-y-2">
          {results.map((r) => (
            <li key={r.id} className="rounded-xl border border-border bg-surface p-3">
              <div className="mb-1 flex flex-wrap items-center gap-2">
                <Link to={r.kind === 'note' ? `/app/architecture#${r.id}` : `/app/d/${r.id}`} className="font-medium hover:underline">
                  <Highlight text={r.title} terms={terms} />
                </Link>
                {r.status ? <StatusBadge status={r.status} /> : <span className="text-xs text-muted">Architecture note</span>}
                {r.pinned && <span className="text-xs">📌</span>}
              </div>
              <p className="text-sm text-muted">
                <Highlight text={r.quote} terms={terms} />
              </p>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
