import { useEffect, useReducer, useState, type DependencyList } from 'react';

interface LoaderState<T> {
  data: T | null;
  error: unknown;
  /** The deps/version the current data was loaded for */
  loadedKey: string | null;
}

/**
 * Fetch on mount and whenever `deps` change; `reload()` fetches again.
 * Stale responses (deps changed meanwhile) are ignored. `setData` allows optimistic updates.
 */
export function useLoader<T>(fetcher: () => Promise<T>, deps: DependencyList) {
  const [version, reload] = useReducer((v: number) => v + 1, 0);
  const [state, setState] = useState<LoaderState<T>>({ data: null, error: null, loadedKey: null });
  const key = JSON.stringify(deps);

  useEffect(() => {
    let ignore = false;
    fetcher()
      .then((data) => {
        if (!ignore) setState({ data, error: null, loadedKey: key });
      })
      .catch((error: unknown) => {
        if (!ignore) setState((prev) => ({ ...prev, error, loadedKey: key }));
      });
    return () => {
      ignore = true;
    };
    // `fetcher` is recreated every render; `key` and `version` decide when to fetch
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, version]);

  const setData = (update: T | ((prev: T) => T)) =>
    setState((prev) => ({
      ...prev,
      data: typeof update === 'function' ? (prev.data === null ? prev.data : (update as (p: T) => T)(prev.data)) : update,
    }));

  return {
    data: state.data,
    error: state.loadedKey === key ? state.error : null,
    /** True until the first response for the current deps arrives */
    loading: state.loadedKey !== key,
    reload,
    setData,
  };
}
