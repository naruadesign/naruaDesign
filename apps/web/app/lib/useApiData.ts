import { useCallback, useEffect, useState } from 'react';
import { api, ApiError } from './api';

/**
 * Loads JSON from the API and re-loads whenever `path` changes. Returns `reload` for after
 * edits. Pass null to skip loading (e.g. while a required ID is missing).
 */
export function useApiData<T>(path: string | null) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(path !== null);

  const load = useCallback(
    (p: string) =>
      api
        .get<T>(p)
        .then((d) => {
          setData(d);
          setError('');
        })
        .catch((e: unknown) => setError(e instanceof ApiError ? e.message : 'Could not load data.'))
        .finally(() => setLoading(false)),
    [],
  );

  useEffect(() => {
    if (path) void load(path);
  }, [path, load]);

  const reload = useCallback(() => (path ? load(path) : Promise.resolve()), [path, load]);
  return { data, error, loading, reload, setData };
}
