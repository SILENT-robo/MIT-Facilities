// Shared helpers for the School of Mechanical Engineering faculty directory
// (src/data/faculty.json, collected from manipal.edu).

/** Loaded on demand so the 100 KB list stays out of the main bundle. */
export const loadFaculty = () => import('../data/faculty.json').then((m) => m.default);

/** "Assistant Professor-Senior Scale" -> "Assistant Professor - Senior Scale" */
export const tidyTitle = (t) => (t || '').replace(/\s*-\s*/g, ' - ');

export const initials = (name) => (name || '?').replace(/^(Dr|Prof|Mr|Ms|Mrs)\.?\s+/i, '')
  .split(/[\s@.]+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase();

/** Photos live in public/faculty; prefix the base path (GitHub Pages serves from /MIT-Facilities/). */
export const photoSrc = (path) => (path ? import.meta.env.BASE_URL.replace(/\/$/, '') + path : null);

const norm = (s) => (s || '').toLowerCase();

/** Every search word must appear in the name, email, designation or research areas. */
export function matches(p, q) {
  const terms = norm(q).split(/\s+/).filter(Boolean);
  if (!terms.length) return true;
  const hay = norm([p.name, p.email, p.title, ...(p.areas || [])].join(' '));
  return terms.every((t) => hay.includes(t));
}
