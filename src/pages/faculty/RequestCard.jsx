import StatusLamp, { toneOf } from '../../components/StatusLamp.jsx';
import FileLink from '../../components/FileLink.jsx';
import { fmtDate, fmtDateTime, fmtSlot } from '../../lib/format.js';
import ProjectContext from './ProjectContext.jsx';

/** onReview: set on requests that are waiting; those also show what else the project is doing. */
export default function RequestCard({ r, place, project, rules, onReview }) {
  const s = r.student || {};
  const prof = place.profile(r.machine);
  return (
    <article className={`job ${toneOf(r.status)}`}>
      <div className="fa-job-body">
        <div className="fa-job-top">
          <span className="job-ref">{r.ref_code}</span>
          <StatusLamp status={r.status} />
        </div>
        <h3 className="job-title">{r.title}</h3>
        <dl className="fa-facts">
          <div><dt>Student</dt><dd>{s.full_name || 'Name not given'}{s.reg_no ? `, ${s.reg_no}` : ''}{s.department ? `, ${s.department}` : ''}</dd></div>
          <div><dt>{place.room ? 'Room' : 'Machine'}</dt><dd>{r.machine ? `${r.machine.code} ${r.machine.name}` : 'Unknown'}</dd></div>
          {prof.detail && <div><dt>{prof.detail.label}</dt><dd>{r.material || 'Not given'}</dd></div>}
          <div><dt>{prof.quantity.label}</dt><dd>{r.quantity ?? 'Not given'}</dd></div>
          <div><dt>File</dt><dd><FileLink r={r} fallback="None attached" /></dd></div>
          <div><dt>Preferred date</dt><dd>{r.preferred_date ? fmtDate(r.preferred_date) : 'Any day'}</dd></div>
          <div><dt>{prof.hoursLabel}</dt><dd>{r.est_hours ? `${r.est_hours} h` : 'Not given'}</dd></div>
          {prof.safety && <div><dt>Safety induction</dt><dd>{r.safety_confirmed ? 'Student says it is done' : 'Not confirmed'}</dd></div>}
          {!onReview && r.project && <div><dt>Project</dt><dd>{r.project.title}</dd></div>}
          <div><dt>Submitted</dt><dd>{fmtDateTime(r.created_at)}</dd></div>
          {r.scheduled_start && <div><dt>Scheduled slot</dt><dd>{fmtSlot(r.scheduled_start, r.scheduled_end)}</dd></div>}
        </dl>
        {r.purpose && <p className="fa-purpose"><span>Purpose</span> {r.purpose}</p>}
        {r.faculty_note && <p className="job-note">Your note: {r.faculty_note}</p>}
        {r.incharge_note && <p className="job-note">{place.room ? 'In-charge' : 'Workshop in-charge'} note: {r.incharge_note}</p>}
        {r.operator_note && <p className="job-note">Operator note: {r.operator_note}</p>}
        {onReview && <ProjectContext r={r} project={project} rules={rules} />}
      </div>
      {onReview && (
        <div className="job-actions btn-row">
          <button type="button" className="btn btn-primary btn-sm" onClick={() => onReview(r)}>Review</button>
        </div>
      )}
    </article>
  );
}
