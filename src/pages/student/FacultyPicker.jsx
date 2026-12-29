import { useEffect, useId, useMemo, useRef, useState } from 'react';
import FacultyCard from '../../components/FacultyCard.jsx';
import { loadFaculty, matches, tidyTitle } from '../../lib/facultyDirectory.js';
import './FacultyPicker.css';

const lc = (s) => (s || '').trim().toLowerCase();

/**
 * Merge the faculty directory with the faculty accounts on the portal, by email.
 * Portal accounts that aren't in the directory (e.g. other schools) are kept too.
 */
function mergeFaculty(directory, accounts) {
  const byEmail = new Map((accounts || []).map((a) => [lc(a.email), a]));
  const used = new Set();
  const rows = (directory || []).map((p) => {
    const acc = byEmail.get(lc(p.email));
    if (acc) used.add(acc.id);
    return { ...p, key: lc(p.email) || p.name, accountId: acc?.id || null };
  });
  for (const a of accounts || []) {
    if (used.has(a.id)) continue;
    rows.push({ key: lc(a.email) || a.id, name: a.full_name || a.email, email: a.email,
      department: a.department || null, title: 'Faculty', areas: [], photo: null, accountId: a.id });
  }
  return rows.sort((x, y) => x.name.replace(/^(Dr|Prof)\.?\s+/i, '').localeCompare(y.name.replace(/^(Dr|Prof)\.?\s+/i, '')));
}

/**
 * Searchable faculty guide list: about five rows visible, the rest scroll.
 * Hovering or arrowing to a row shows that person's profile card.
 * `canPick(row)` decides who is selectable; `onChange(row|null)` reports the choice.
 */
export default function FacultyPicker({ accounts, accountsLoading, value, onChange, canPick = () => true, unpickableNote, disabled }) {
  const [directory, setDirectory] = useState(null);
  const [loadError, setLoadError] = useState(null);
  const [q, setQ] = useState('');
  const [active, setActive] = useState(-1);
  const [peek, setPeek] = useState(null); // { row, top }
  const listRef = useRef(null);
  const wrapRef = useRef(null);
  const listId = useId();
  const cardId = useId();

  useEffect(() => {
    let live = true;
    loadFaculty().then((d) => live && setDirectory(d)).catch(() => live && setLoadError('Could not load the faculty list.'));
    return () => { live = false; };
  }, []);

  const all = useMemo(() => (directory ? mergeFaculty(directory, accounts) : []), [directory, accounts]);
  const rows = useMemo(() => all.filter((p) => matches(p, q)), [all, q]);
  const selected = all.find((p) => p.key === value) || null;

  useEffect(() => { setActive(rows.length ? 0 : -1); }, [q]); // eslint-disable-line react-hooks/exhaustive-deps

  function showCard(row, el) {
    if (!el || !wrapRef.current) return;
    const box = wrapRef.current.getBoundingClientRect();
    const top = el.getBoundingClientRect().top - box.top;
    // Beside the list if there's room outside it, over its right half if the list is wide, else below the row.
    const place = window.innerWidth - box.right > 390 ? 'side' : box.width > 720 ? 'inside' : 'below';
    setPeek({ row, top, bottom: top + el.offsetHeight, place });
  }
  function pick(row) {
    if (!row || disabled || !canPick(row)) return;
    onChange(row);
    setPeek(null);
  }
  function onKey(e) {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const next = Math.max(0, Math.min(rows.length - 1, active + (e.key === 'ArrowDown' ? 1 : -1)));
      setActive(next);
      const el = listRef.current?.children[next];
      el?.scrollIntoView({ block: 'nearest' });
      showCard(rows[next], el);
    } else if (e.key === 'Enter') {
      e.preventDefault(); // Enter here only ever picks a name; it must never send the form around it.
      if (active >= 0 && rows[active]) pick(rows[active]);
    } else if (e.key === 'Escape') {
      if (peek) e.stopPropagation(); // close the card first, not the dialog around it
      setPeek(null);
    }
  }

  return (
    <div className="fp" ref={wrapRef} onMouseLeave={() => setPeek(null)}>
      {selected && (
        <div className="fp-selected">
          <span>Your guide: <strong>{selected.name}</strong> <small>{selected.email}</small></span>
          <button type="button" className="btn-link" onClick={() => onChange(null)} disabled={disabled}>Change</button>
        </div>
      )}
      <input type="search" className="fp-search" value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={onKey}
        onBlur={() => setPeek(null)}
        placeholder={directory ? `Search ${all.length} faculty by name, email or research area` : 'Loading faculty'}
        role="combobox" aria-expanded="true" aria-controls={listId} aria-autocomplete="list"
        aria-activedescendant={active >= 0 && rows[active] ? `${listId}-${active}` : undefined}
        aria-label="Search for your faculty guide" autoComplete="off" disabled={disabled || !directory} />

      {loadError ? <p className="fp-empty">{loadError}</p>
        : !directory || accountsLoading ? <p className="fp-empty">Loading faculty</p>
        : rows.length === 0 ? <p className="fp-empty">No faculty match "{q}".</p>
        : (
          <ul className="fp-list" id={listId} role="listbox" ref={listRef} aria-label="Faculty"
            onScroll={() => setPeek(null)}>
            {rows.map((p, i) => {
              const ok = canPick(p);
              return (
                <li key={p.key} id={`${listId}-${i}`} role="option" aria-selected={p.key === value} aria-disabled={!ok}
                  className={`fp-row${i === active ? ' is-active' : ''}${p.key === value ? ' is-picked' : ''}${ok ? '' : ' is-off'}`}
                  onMouseEnter={(e) => { setActive(i); showCard(p, e.currentTarget); }}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => pick(p)}>
                  <span className="fp-name">{p.name}</span>
                  <span className="fp-email">{p.email}</span>
                  <span className="fp-meta">
                    {tidyTitle(p.title)}
                    {!ok && unpickableNote && <em> · {unpickableNote}</em>}
                  </span>
                </li>
              );
            })}
          </ul>
        )}
      {directory && <p className="fp-count">{q ? `${rows.length} of ${all.length} match` : `${all.length} faculty`} · hover over a name to see their profile</p>}

      {peek && (
        <FacultyCard p={peek.row} id={cardId} className={`fp-card fp-card-${peek.place}`}
          style={{ '--fp-top': `${peek.top}px`, '--fp-bottom': `${peek.bottom}px` }} />
      )}
    </div>
  );
}
