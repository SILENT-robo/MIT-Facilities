import { useEffect, useId, useMemo, useRef, useState } from 'react';
import './FacultyDirectory.css';

// School of Mechanical Engineering faculty, collected from manipal.edu's
// public faculty directory. Loaded on demand so it doesn't weigh down the
// rest of the portal.
const loadFaculty = () => import('../../data/faculty.json').then((m) => m.default);

/** "Assistant Professor-Senior Scale" -> "Assistant Professor - Senior Scale" */
const tidyTitle = (t) => (t || '').replace(/\s*-\s*/g, ' - ');
const initials = (name) => name.replace(/^(Dr|Prof|Mr|Ms|Mrs)\.?\s+/i, '')
  .split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase();
const norm = (s) => (s || '').toLowerCase();
// Photos live in public/faculty; prefix the base path (GitHub Pages serves from /MIT-Facilities/).
const photoSrc = (path) => import.meta.env.BASE_URL.replace(/\/$/, '') + path;

export default function FacultyDirectory() {
  const [people, setPeople] = useState(null);
  const [error, setError] = useState(null);
  const [q, setQ] = useState('');

  useEffect(() => {
    let live = true;
    loadFaculty().then((d) => live && setPeople(d)).catch(() => live && setError('Could not load the faculty list.'));
    return () => { live = false; };
  }, []);

  const results = useMemo(() => {
    if (!people) return [];
    const terms = norm(q).split(/\s+/).filter(Boolean);
    if (!terms.length) return people;
    return people.filter((p) => {
      const hay = norm([p.name, p.email, p.title, ...(p.areas || [])].join(' '));
      return terms.every((t) => hay.includes(t));
    });
  }, [people, q]);

  return (
    <section className="fd" aria-labelledby="fd-heading">
      <div className="fd-head">
        <div>
          <h2 id="fd-heading">Faculty directory</h2>
          <p className="fd-sub">School of Mechanical Engineering, MIT Manipal. Hover over or tab to a name to see their profile.</p>
        </div>
        <label className="fd-search">
          <span className="sr-only">Search faculty</span>
          <input type="search" value={q} onChange={(e) => setQ(e.target.value)}
            placeholder="Search by name, email or research area" autoComplete="off" />
        </label>
      </div>

      {error ? <p className="fd-empty">{error}</p>
        : !people ? <p className="loading">Loading faculty</p>
        : (
          <>
            <p className="fd-count" aria-live="polite">
              {q ? `${results.length} of ${people.length} faculty match "${q}"` : `${people.length} faculty`}
            </p>
            {results.length === 0 ? <p className="fd-empty">No one matches that search.</p> : (
              <ul className="fd-list">
                {results.map((p) => <Person key={p.email || p.name} p={p} />)}
              </ul>
            )}
          </>
        )}
      <p className="fd-source">Source: <a href="https://www.manipal.edu/academics/departments/school-of-mechanical-engineering" target="_blank" rel="noreferrer">manipal.edu faculty directory</a>. Details may change; check the profile page for the latest.</p>
    </section>
  );
}

function Person({ p }) {
  const [open, setOpen] = useState(false);
  const [above, setAbove] = useState(false);
  const ref = useRef(null);
  const cardId = useId();
  const timer = useRef(null);

  const show = () => {
    clearTimeout(timer.current);
    const r = ref.current?.getBoundingClientRect();
    if (r) setAbove(window.innerHeight - r.bottom < 300 && r.top > 300);
    setOpen(true);
  };
  const hide = () => { timer.current = setTimeout(() => setOpen(false), 120); };
  useEffect(() => () => clearTimeout(timer.current), []);

  return (
    <li className="fd-row" ref={ref} onMouseEnter={show} onMouseLeave={hide}
      onFocus={show} onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) hide(); }}
      onKeyDown={(e) => { if (e.key === 'Escape') setOpen(false); }}>
      <button type="button" className="fd-name" aria-expanded={open} aria-controls={cardId}
        onClick={() => (open ? setOpen(false) : show())}>
        {p.name}
      </button>
      {p.email ? <a className="fd-email" href={`mailto:${p.email}`}>{p.email}</a> : <span className="fd-email">No email listed</span>}
      <span className="fd-title">{tidyTitle(p.title)}</span>

      {open && (
        <div id={cardId} className={`fd-card${above ? ' fd-card-above' : ''}`} role="dialog" aria-label={`${p.name} profile`}
          onMouseEnter={show} onMouseLeave={hide}>
          <div className="fd-card-top">
            {p.photo
              ? <img className="fd-photo" src={photoSrc(p.photo)} alt="" width="96" height="96" loading="lazy" />
              : <span className="fd-photo fd-initials" aria-hidden="true">{initials(p.name)}</span>}
            <div className="fd-card-id">
              <strong>{p.name}</strong>
              <span>{tidyTitle(p.title)}</span>
              <span className="fd-dept">{p.department}</span>
            </div>
          </div>
          {p.email && <a className="fd-card-email" href={`mailto:${p.email}`}>{p.email}</a>}
          {p.areas?.length > 0 && (
            <div className="fd-areas">
              <span>Areas</span>
              <ul>{p.areas.slice(0, 8).map((a) => <li key={a}>{a}</li>)}</ul>
            </div>
          )}
          {p.profileUrl && <a className="fd-profile" href={p.profileUrl} target="_blank" rel="noreferrer">Full profile on manipal.edu</a>}
        </div>
      )}
    </li>
  );
}
