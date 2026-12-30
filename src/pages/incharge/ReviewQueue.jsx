import StatusLamp, { toneOf } from '../../components/StatusLamp.jsx';
import FileLink from '../../components/FileLink.jsx';
import { fmtDate, fmtDateTime } from '../../lib/format.js';
import { useBookingRules } from '../../hooks/useBookingRules.js';
import { requestProfile } from '../../lib/requestProfiles.js';
import WaitingForFaculty from './WaitingForFaculty.jsx';

export default function ReviewQueue({ requests, noShows = new Map(), waitingFaculty = [], faculty, onGuideChanged, onReview }) {
  const rules = useBookingRules();
  const coming = waitingFaculty.length > 0 && (
    <WaitingForFaculty requests={waitingFaculty} faculty={faculty} onChanged={onGuideChanged} />
  );
  if (!requests.length) {
    return (
      <div>
        <div className="empty">
          <h3>Nothing waiting for review</h3>
          <p>Requests appear here after the student's faculty guide has approved them.</p>
        </div>
        {coming}
      </div>
    );
  }
  return (
    <div>
      {requests.map((r) => <RequestCard key={r.id} r={r} noShows={noShows.get(r.student_id) || 0} limit={rules.no_show_limit} days={rules.no_show_window_days} onReview={onReview} />)}
      {coming}
    </div>
  );
}

function RequestCard({ r, onReview, noShows, limit, days }) {
  const s = r.student || {};
  const prof = requestProfile(r.machine);
  return (
    <article className={`job ${toneOf(r.status)}`}>
      <div className="ic-job-body">
        <div className="ic-job-top">
          <span className="job-ref">{r.ref_code}</span>
          <StatusLamp status={r.status} />
        </div>
        <h3 className="job-title">{r.title}</h3>
        {noShows > 0 && (
          <p className={`ic-noshow${noShows >= limit ? ' is-penalised' : ''}`} role="note">
            {noShows} {noShows === 1 ? 'no-show' : 'no-shows'} by this student in the last {days} days
            {noShows >= limit ? ', so this request is placed after the others.' : '.'}
          </p>
        )}
        <dl className="ic-facts">
          <div><dt>Student</dt><dd>{s.full_name || 'Name not given'}{s.reg_no ? `, ${s.reg_no}` : ''}{s.department ? `, ${s.department}` : ''}</dd></div>
          <div><dt>Project</dt><dd>{r.project?.title || 'Sent before projects'}</dd></div>
          {prof.safety && <div><dt>Safety rules</dt><dd>{r.safety_confirmed ? 'Confirmed' : <strong className="ic-unsafe">Not confirmed</strong>}</dd></div>}
          <div><dt>Email</dt><dd>{s.email ? <a href={`mailto:${s.email}`}>{s.email}</a> : 'Not given'}</dd></div>
          <div><dt>{prof.key === 'room' ? 'Room' : 'Machine'}</dt><dd>{r.machine ? `${r.machine.code} ${r.machine.name}` : 'Unknown'}</dd></div>
          {prof.detail && <div><dt>{prof.detail.label}</dt><dd>{r.material || 'Not given'}</dd></div>}
          <div><dt>{prof.quantity.label}</dt><dd>{r.quantity ?? 'Not given'}</dd></div>
          <div><dt>File</dt><dd><FileLink r={r} fallback="None attached" /></dd></div>
          <div><dt>Faculty guide</dt><dd>{r.guide?.full_name || r.faculty_guide || 'Not given'}</dd></div>
          <div><dt>Preferred date</dt><dd>{r.preferred_date ? fmtDate(r.preferred_date) : 'Any day'}</dd></div>
          <div><dt>{prof.hoursLabel}</dt><dd>{r.est_hours ? `${r.est_hours} h` : 'Not given'}</dd></div>
          <div><dt>Sent</dt><dd>{fmtDateTime(r.created_at)}</dd></div>
        </dl>
        {r.faculty_reviewed_at && (
          <p className="ic-approved">Approved by {r.guide?.full_name || r.faculty_guide || 'the faculty guide'} on {fmtDate(r.faculty_reviewed_at)}</p>
        )}
        {r.faculty_note && <p className="ic-purpose"><span>Faculty note</span> {r.faculty_note}</p>}
        {r.purpose && <p className="ic-purpose"><span>Purpose</span> {r.purpose}</p>}
        {r.incharge_note && <p className="job-note">In-charge note so far: {r.incharge_note}</p>}
        {r.operator_note && <p className="job-note">Operator note: {r.operator_note}</p>}
      </div>
      <div className="job-actions btn-row">
        <button type="button" className="btn btn-primary btn-sm" onClick={() => onReview(r)} aria-label={`Review ${r.ref_code}`}>Review</button>
      </div>
    </article>
  );
}
