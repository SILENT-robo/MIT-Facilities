import { useEffect, useId, useMemo, useRef, useState } from 'react';
import './FacultyDirectory.css';

import FacultyCard from '../../components/FacultyCard.jsx';
import { loadFaculty, matches, tidyTitle } from '../../lib/facultyDirectory.js';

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
    return people.filter((p) => matches(p, q));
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
        <FacultyCard p={p} id={cardId} className={above ? 'fd-card-above' : ''} onMouseEnter={show} onMouseLeave={hide} />
      )}
    </li>
  );
}
