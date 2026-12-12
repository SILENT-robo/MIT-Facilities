import { initials, photoSrc, tidyTitle } from '../lib/facultyDirectory.js';
import './FacultyCard.css';

/** Brief profile: photo, designation, email, research areas, link to the full profile. */
export default function FacultyCard({ p, id, className = '', style, onMouseEnter, onMouseLeave, footer }) {
  return (
    <div id={id} className={`fd-card ${className}`} style={style} role="dialog" aria-label={`${p.name} profile`}
      onMouseEnter={onMouseEnter} onMouseLeave={onMouseLeave}>
      <div className="fd-card-top">
        {p.photo
          ? <img className="fd-photo" src={photoSrc(p.photo)} alt="" width="96" height="96" loading="lazy" />
          : <span className="fd-photo fd-initials" aria-hidden="true">{initials(p.name)}</span>}
        <div className="fd-card-id">
          <strong>{p.name}</strong>
          {p.title && <span>{tidyTitle(p.title)}</span>}
          {p.department && <span className="fd-dept">{p.department}</span>}
        </div>
      </div>
      {p.email && <a className="fd-card-email" href={`mailto:${p.email}`}>{p.email}</a>}
      {p.areas?.length > 0 && (
        <div className="fd-areas">
          <span>Areas</span>
          <ul>{p.areas.slice(0, 8).map((a) => <li key={a}>{a}</li>)}</ul>
        </div>
      )}
      {footer}
      {p.profileUrl && <a className="fd-profile" href={p.profileUrl} target="_blank" rel="noreferrer">Full profile on manipal.edu</a>}
    </div>
  );
}
