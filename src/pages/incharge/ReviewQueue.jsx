import StatusLamp, { toneOf } from '../../components/StatusLamp.jsx';
import { fmtDate, fmtDateTime } from '../../lib/format.js';

export default function ReviewQueue({ requests, onReview }) {
  if (!requests.length) {
    return (
      <div className="empty">
        <h3>Nothing waiting for review</h3>
        <p>New requests from students appear here as soon as they are sent. Requests you sent back for changes come back here when the student resubmits.</p>
      </div>
    );
  }
  return (
    <div>
      {requests.map((r) => <RequestCard key={r.id} r={r} onReview={onReview} />)}
    </div>
  );
}

export function RequestCard({ r, onReview, actionLabel = 'Review' }) {
  const s = r.student || {};
  return (
    <article className={`job ${toneOf(r.status)}`}>
      <div className="ic-job-body">
        <div className="ic-job-top">
          <span className="job-ref">{r.ref_code}</span>
          <StatusLamp status={r.status} />
        </div>
        <h3 className="job-title">{r.title}</h3>
        <dl className="ic-facts">
          <div><dt>Student</dt><dd>{s.full_name || 'Name not given'}{s.reg_no ? `, ${s.reg_no}` : ''}{s.department ? `, ${s.department}` : ''}</dd></div>
          <div><dt>Email</dt><dd>{s.email ? <a href={`mailto:${s.email}`}>{s.email}</a> : 'Not given'}</dd></div>
          <div><dt>Machine</dt><dd>{r.machine ? `${r.machine.code} ${r.machine.name}` : 'Unknown'}</dd></div>
          <div><dt>Material</dt><dd>{r.material || 'Not given'}</dd></div>
          <div><dt>Quantity</dt><dd>{r.quantity ?? 'Not given'}</dd></div>
          <div><dt>Faculty guide</dt><dd>{r.faculty_guide || 'Not given'}</dd></div>
          <div><dt>Preferred date</dt><dd>{r.preferred_date ? fmtDate(r.preferred_date) : 'Any day'}</dd></div>
          <div><dt>Estimated time</dt><dd>{r.est_hours ? `${r.est_hours} h` : 'Not given'}</dd></div>
          <div><dt>Sent</dt><dd>{fmtDateTime(r.created_at)}</dd></div>
        </dl>
        {r.purpose && <p className="ic-purpose"><span>Purpose</span> {r.purpose}</p>}
        {r.incharge_note && <p className="job-note">Your earlier note: {r.incharge_note}</p>}
      </div>
      <div className="job-actions btn-row">
        <button type="button" className="btn btn-primary btn-sm" onClick={() => onReview(r)}>{actionLabel}</button>
      </div>
    </article>
  );
}
