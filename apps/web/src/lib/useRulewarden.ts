import { useCallback, useEffect, useState } from 'react';
import { errorMessage } from './format';
import type { Change, Repo, RulesState, RulewardenClient } from './rulewarden';
import { ServersApiError } from './servers';

/**
 * The Rulewarden page's data: the repos, the chosen repo's rules, and the writes.
 * A write that hits a conflict reloads the file, so the next change starts from what is on disk.
 */
export function useRulewarden(api: RulewardenClient) {
  const [repos, setRepos] = useState<Repo[] | null>(null);
  const [repo, setRepo] = useState('');
  const [state, setState] = useState<RulesState | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api.repos().then(
      (list) => {
        setRepos(list);
        setRepo((current) => current || (list.find((r) => r.hasConfig) ?? list[0])?.path || '');
      },
      (e) => setError(errorMessage(e)),
    );
  }, [api]);

  const load = useCallback(() => {
    if (!repo) return;
    setState(null);
    api.rules(repo).then(setState, (e) => setError(errorMessage(e)));
  }, [api, repo]);
  useEffect(load, [load]);

  async function write(request: () => Promise<RulesState>) {
    setBusy(true);
    try {
      setState(await request());
      setRepos((list) => list?.map((r) => (r.path === repo ? { ...r, hasConfig: true } : r)) ?? null);
    } catch (e) {
      if (e instanceof ServersApiError && e.conflict) load();
      throw e;
    } finally {
      setBusy(false);
    }
  }

  return {
    repos,
    repo,
    setRepo,
    state,
    error,
    busy,
    setup: () => write(() => api.init(repo)),
    change: (c: Change) => write(() => api.change(repo, state?.version ?? 'none', c)),
  };
}
