import { useEffect, useState } from 'react';
import StatusLamp from '../../components/StatusLamp.jsx';
import { slotLabel } from '../../components/slots.js';
import { requestProfile } from '../../lib/requestProfiles.js';
import { memberName } from '../../lib/projects.js';
import { getProject } from '../../lib/api.js';
import { fmtDate } from '../../lib/format.js';

const count = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** What the in-charge should know about the project behind a request. The long lists open on demand. */
export default function ProjectFacts({ request: r }) {
  const [state, setState] = useState({ loading: Boolean(r.project_id) });
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!r.project_id) return undefined;
    let live = true;
    setState({ loading: true });
    getProject(r.project_id)
      .then((project) => live && setState({ project }))
      .catch((e) => live && setState({ error: e.message }));
    return () => { live = false; };
  }, [r.project_id, attempt]);

  // Only some machines come with safety rules to confirm.
  const safety = requestProfile(r.machine).safety && (
    <p className={r.safety_confirmed ? 'ic-approved' : 'ic-unsafe'}>
      {r.safety_confirmed ? 'The student confirmed the safety rules.' : 'The student has not confirmed the safety rules on this request.'}
    </p>
  );
  if (!r.project_id) {
    return <div className="ic-project"><p>This request was sent before projects, so it counts for {r.student?.full_name || 'the student'} alone.</p>{safety}</div>;
  }
  const { project: p, error } = state;
  if (!p) {
    return (
      <div className="ic-project">
        {error || !state.loading ? (
          <p role="alert">The project details could not be loaded{error ? `: ${error}` : ''}. <button type="button" className="btn btn-sm" onClick={() => setAttempt((n) => n + 1)}>Try again</button></p>
        ) : <p className="ic-muted">Loading the project</p>}
        {safety}
      </div>
    );
  }
  const others = p.open_requests.filter((q) => q.id !== r.id);
  return (
    <section className="ic-project" aria-label="Project">
      <h3>{p.title}</h3>
      <p className="ic-muted">
        {p.status === 'pending' ? 'Not confirmed by the guide yet. ' : p.status === 'closed' ? 'Closed. ' : ''}
        Guide {p.guide_name || p.guide_email || 'not set'}{p.deadline ? `, deadline ${fmtDate(p.deadline)}` : ''}.
        {' '}{count(Number(p.hours_total), 'hour')} booked so far, {count(p.no_shows, 'no-show')}.
      </p>
      {p.paused_until && <p className="ic-unsafe">New requests from this project are paused until {fmtDate(p.paused_until)}.</p>}
      {safety}
      <p><strong>Team:</strong> {p.members.map((m) => `${memberName(m)}${m.status === 'invited' ? ' (invited)' : m.full_name && m.reg_no ? ` (${m.reg_no})` : ''}`).join(', ') || 'No members'}</p>
      {others.length ? (
        <details>
          <summary>{count(others.length, 'other open request')}</summary>
          <ul>
            {others.map((q) => (
              <li key={q.id}>
                <span className="job-ref">{q.ref_code}</span> {q.title}, {q.machine_code} for {q.student_name || 'a teammate'}{' '}
                <StatusLamp status={q.status} />
                {q.scheduled_start && <span className="ic-muted"> {slotLabel(q.scheduled_start, q.scheduled_end)}</span>}
              </li>
            ))}
          </ul>
        </details>
      ) : <p className="ic-muted">No other open requests.</p>}
      {p.rejections.length ? (
        <details>
          <summary>{count(p.rejections.length, 'earlier rejection')}</summary>
          <ul>
            {p.rejections.map((x) => (
              <li key={`${x.ref_code}-${x.at}`}>
                <span className="job-ref">{x.ref_code}</span> {x.title}, by the {x.by === 'faculty' ? 'faculty guide' : 'in-charge'}{x.other_project ? ', on another project,' : ''} on {fmtDate(x.at)}
                {x.note && <span className="ic-reject-note">{x.note}</span>}
              </li>
            ))}
          </ul>
        </details>
      ) : <p className="ic-muted">No earlier rejections.</p>}
    </section>
  );
}
