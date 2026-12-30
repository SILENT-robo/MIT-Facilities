import { useEffect, useState } from 'react';

/** Seconds left before something may be done again: [left, start(seconds)]. */
export function useCooldown() {
  const [until, setUntil] = useState(0);
  const [now, setNow] = useState(() => Date.now());
  const left = Math.max(0, Math.ceil((until - now) / 1000));
  useEffect(() => {
    if (!left) return undefined;
    const t = setTimeout(() => setNow(Date.now()), 500);
    return () => clearTimeout(t);
  }, [left, now]);
  return [left, (seconds) => { const t = Date.now(); setNow(t); setUntil(t + seconds * 1000); }];
}
