import { useEffect, useState, useCallback, useRef } from 'react';
import { supabase } from '../lib/supabase.js';

const BURST_MS = 250; // Changes arriving this close together share one reload.
const POLL_MS = 60_000; // Safety net in case Realtime misses something.
const STUCK_MS = 30_000; // A request this old no longer holds up background reloads.

const sameDeps = (a, b) => a.length === b.length && a.every((v, i) => Object.is(v, b[i]));

/**
 * Runs `fetcher` and re-runs it whenever any of `tables` changes in Supabase
 * Realtime. This is what keeps the student, in-charge and operator pages in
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
  fetchRef.current = fetcher;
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
      const n = ++started;
      try {
        const data = await fetchRef.current();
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

    function refreshSoon() {
      if (!live || burstTimer) return;
      burstTimer = setTimeout(() => { burstTimer = null; loadInBackground(); }, BURST_MS);
    }

    loadRef.current = load;
    loadInBackground();

    const stop = () => {
      live = false;
      clearTimeout(burstTimer);
    };
    if (!supabase) return stop;

    const channel = supabase.channel(`live-${tables.join('-')}-${Math.random().toString(36).slice(2)}`);
    tables.forEach((table) =>
      channel.on('postgres_changes', { event: '*', schema: 'public', table }, refreshSoon));
    let connectedOrFailed = false;
    channel.subscribe((status) => {
      // The first connection needs no reload. Later ones follow a drop, so changes may have been missed.
      if (status === 'SUBSCRIBED' && connectedOrFailed) refreshSoon();
      connectedOrFailed = true;
    });

    const isVisible = () => document.visibilityState === 'visible';
    const onVisible = () => { if (isVisible()) refreshSoon(); };
    window.addEventListener('online', refreshSoon);
    document.addEventListener('visibilitychange', onVisible);
    const poll = setInterval(onVisible, POLL_MS);

    return () => {
      stop();
      clearInterval(poll);
      window.removeEventListener('online', refreshSoon);
      document.removeEventListener('visibilitychange', onVisible);
      supabase.removeChannel(channel);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);

  const reload = useCallback(() => loadRef.current?.() ?? Promise.resolve(), []);

  // Between a deps change and the first new answer, show loading instead of the old rows.
  const current = sameDeps(result.deps, deps) ? result : { data: null, error: null, loading: true };
  return { data: current.data, error: current.error, loading: current.loading, reload };
}
