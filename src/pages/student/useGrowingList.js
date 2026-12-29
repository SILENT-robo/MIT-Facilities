import { useEffect, useRef, useState } from 'react';
import { useLiveQuery } from '../../hooks/useLiveQuery.js';

/**
 * The newest rows of a long list, `step` at a time, kept live.
 * fetchRows(limit) loads them. showMore() adds another step without blanking the list.
 */
export function useGrowingList(fetchRows, step, tables, deps) {
  const [limit, setLimit] = useState(step);
  const [loadingMore, setLoadingMore] = useState(false);
  const shown = useRef(step);
  // One extra row tells us whether there is more to show.
  const query = useLiveQuery(() => fetchRows(limit + 1), tables, deps);
  const { reload } = query;

  useEffect(() => {
    if (shown.current === limit) return;
    shown.current = limit;
    reload().finally(() => setLoadingMore(false));
  }, [limit, reload]);

  return {
    ...query,
    data: query.data && query.data.slice(0, limit),
    hasMore: (query.data?.length || 0) > limit || loadingMore,
    loadingMore,
    showMore: () => { setLoadingMore(true); setLimit((n) => n + step); },
  };
}
