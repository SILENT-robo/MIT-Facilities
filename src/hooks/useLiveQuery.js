import { useEffect, useState, useCallback, useRef } from 'react';
import { supabase } from '../lib/supabase.js';

const BURST_MS = 250; // Changes arriving this close together share one reload.
const SPREAD_MS = 1000; // Each open page waits up to this much longer, so they do not all ask at the same instant.
const POLL_MS = 60_000; // Safety net in case Realtime misses something.
const STUCK_MS = 30_000; // A request this old no longer holds up background reloads.

const sameDeps = (a, b) => a.length === b.length && a.every((v, i) => Object.is(v, b[i]));

/** 'machines' or { table, event, filter } as { table, event, filter }. */
const toSource = (t) => (typeof t === 'string' ? { table: t, event: '*' } : { ...t, event: t.event || '*' });

/**
 * Runs `fetcher` and re-runs it whenever any of `tables` changes in Supabase
 * Realtime. An entry is a table name, or { table, event?, filter? } to hear only
 * about some rows, e.g. { table: 'requests', filter: `student_id=eq.${id}` }. This is what keeps the student, in-charge and operator pages in
 * step with each other. It also catches up after a dropped connection, when the
 * tab is opened again, and once a minute while the tab is visible.
 *
 * If a refresh fails, the last data stays and `error` is set until one works.
 * `await reload()` finishes once data fetched after the call has been stored.
 */
export function useLiveQuery(fetcher, tables, deps = []) {
  // The result remembers which deps it belongs to, so one user's rows are never shown to the next.
  const [result, setResult] = useState({ deps, data: null, error: null, loading: true });
  const fetchRef = useRef(fetcher);
  fetchRef.current = { fetcher, deps };
  const sources = tables.map(toSource);
  const sourcesKey = JSON.stringify(sources.map((s) => [s.table, s.event, s.filter || '']));
  const loadRef = useRef(null);

  useEffect(() => {
    let live = true; // false after unmount or a deps change
    let started = 0;
    let newestOk = 0;
    let newestFailed = 0;
    let burstTimer = null;
    let queued = false;
    let backgroundSince = 0; // when the running background reload began, 0 if none

    // Requests are numbered so a slow old answer cannot replace a newer one.
    async function load() {
      // The page may already have moved on to other deps, whose rows must not be stored under these.
      if (!sameDeps(fetchRef.current.deps, deps)) return;
      const n = ++started;
      try {
        const data = await fetchRef.current.fetcher();
        if (!live || n < newestOk) return;
        newestOk = n;
        setResult((prev) => ({ deps, data, error: n > newestFailed ? null : prev.error, loading: false }));
      } catch (e) {
        if (!live || n < newestOk || n < newestFailed) return;
        newestFailed = n;
        const error = e?.message || 'Something went wrong. Please try again';
        setResult((prev) => ({ deps, data: sameDeps(prev.deps, deps) ? prev.data : null, error, loading: false }));
      }
    }

    // Background reloads run one at a time; anything that arrives meanwhile adds one more at the end.
    async function loadInBackground() {
      if (backgroundSince && Date.now() - backgroundSince < STUCK_MS) { queued = true; return; }
      const since = Date.now();
      backgroundSince = since;
      queued = false;
      await load();
      if (!live || backgroundSince !== since) return;
      backgroundSince = 0;
      if (queued) loadInBackground();
    }

    function refreshIn(ms) {
      if (!live || burstTimer) return;
      burstTimer = setTimeout(() => { burstTimer = null; loadInBackground(); }, ms);
    }
    // For news that reaches every open page at once.
    const refreshSoon = () => refreshIn(BURST_MS + Math.random() * SPREAD_MS);

    loadRef.current = load;
    loadInBackground();

    const stop = () => {
      live = false;
      clearTimeout(burstTimer);
    };
    if (!supabase) return stop;

    // One channel each: Supabase refuses a whole channel if live updates are off for one of its tables.
    const channels = sources.map(({ table, event, filter }) => {
      const name = ['live', table, event, filter, Math.random().toString(36).slice(2)].filter(Boolean).join('-');
      const channel = supabase.channel(name);
      channel.on('postgres_changes', { event, schema: 'public', table, ...(filter ? { filter } : {}) }, refreshSoon);
      let connectedOrFailed = false;
      channel.subscribe((status) => {
        // The first connection needs no reload. Later ones follow a drop, so changes may have been missed.
        if (status === 'SUBSCRIBED' && connectedOrFailed) refreshSoon();
        connectedOrFailed = true;
      });
      return channel;
    });

    const isVisible = () => document.visibilityState === 'visible';
    const onVisible = () => { if (isVisible()) refreshIn(BURST_MS); };
    window.addEventListener('online', refreshSoon);
    document.addEventListener('visibilitychange', onVisible);
    const poll = setInterval(onVisible, POLL_MS);

    return () => {
      stop();
      clearInterval(poll);
      window.removeEventListener('online', refreshSoon);
      document.removeEventListener('visibilitychange', onVisible);
      channels.forEach((c) => supabase.removeChannel(c));
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, sourcesKey]);

  const reload = useCallback(() => loadRef.current?.() ?? Promise.resolve(), []);

  // Between a deps change and the first new answer, show loading instead of the old rows.
  const current = sameDeps(result.deps, deps) ? result : { data: null, error: null, loading: true };
  return { data: current.data, error: current.error, loading: current.loading, reload };
}
