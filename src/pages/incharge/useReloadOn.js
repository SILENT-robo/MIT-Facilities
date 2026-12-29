import { useEffect, useRef } from 'react';

/** Reload a list as soon as this page has changed something, without waiting for the live update. */
export function useReloadOn(version, reload) {
  const seen = useRef(version);
  useEffect(() => {
    if (seen.current === version) return;
    seen.current = version;
    reload();
  }, [version, reload]);
}
