import { useEffect, useState } from 'react';

/** Hash routing (#/student) so GitHub Pages needs no server rewrites. */
export function useHashRoute() {
  const read = () => window.location.hash.replace(/^#\/?/, '').split('?')[0] || '';
  const [route, setRoute] = useState(read);
  useEffect(() => {
    const on = () => { setRoute(read()); window.scrollTo(0, 0); };
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);
  return route;
}
export const go = (path) => { window.location.hash = `/${path}`; };
