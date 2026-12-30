import { useEffect, useState } from 'react';
import { isLinkAnswer } from './arrivalLink.js';

/** Hash routing (#/student) so GitHub Pages needs no server rewrites. */
export function useHashRoute() {
  // The answer from an emailed link also arrives in the hash. It is not a page.
  const read = () => (isLinkAnswer(window.location.hash) ? '' : window.location.hash.replace(/^#\/?/, '').split('?')[0] || '');
  const [route, setRoute] = useState(read);
  useEffect(() => {
    const on = () => { setRoute(read()); window.scrollTo(0, 0); };
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);
  return route;
}
export const go = (path) => { window.location.hash = `/${path}`; };
