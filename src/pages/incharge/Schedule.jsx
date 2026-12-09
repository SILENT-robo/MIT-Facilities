import StatusLamp, { toneOf } from '../../components/StatusLamp.jsx';
import { fmtDate, fmtDateTime, fmtTime, todayISO } from '../../lib/format.js';
import { dayLabel, istDate, shiftDate } from './time.js';

const FINISHED = ['completed', 'rejected', 'cancelled', 'no_show'];

export default function Schedule({ requests, onReschedule, onNoShow }) {
  const now = new Date();
  const today = todayISO();
  const horizon = shiftDate(today, 14);

  const upcoming = requests
    .filter((r) => r.status === 'in_progress'
      || (r.status === 'scheduled' && r.scheduled_start && istDate(r.scheduled_start) < horizon))
    .sort((a, b) => new Date(a.scheduled_start || 0) - new Date(b.scheduled_start || 0));

  const days = new Map();
  for (const r of upcoming) {
    const key = r.scheduled_start ? istDate(r.scheduled_start) : today;
    if (!days.has(key)) days.set(key, []);
    days.get(key).push(r);
  }

  const later = requests.filter((r) => r.status === 'scheduled' && r.scheduled_start && istDate(r.scheduled_start) >= horizon).length;

  const finished = requests
    .filter((r) => FINISHED.includes(r.status))
    .sort((a, b) => new Date(b.updated_at) - new Date(a.updated_at))
    .slice(0, 20);

  return (
    <div>
      <p className="ic-muted ic-lead">
        Scheduled and running jobs for the next 14 days.
        {later > 0 && ` ${later} more ${later === 1 ? 'job is' : 'jobs are'} booked further ahead.`}
      </p>

      {!days.size && (
        <div className="empty">
          <h3>No jobs on the schedule</h3>
          <p>Approve a request on the Requests to review tab to give it a machine slot and an operator.</p>
        </div>
      )}

      {[...days.entries()].map(([day, list]) => (
        <section key={day} className="ic-day-group" aria-labelledby={`ic-day-${day}`}>
          <h2 id={`ic-day-${day}`} className={day < today ? 'is-past' : undefined}>
            {dayLabel(day, today)}
            {day < today && <span className="ic-muted ic-past-note"> overdue, not yet finished</span>}
          </h2>
          <ul className="ic-slots">
            {list.map((r) => (
              <li key={r.id} className={`ic-slot-row ${toneOf(r.status)}`}>
                <span className="ic-slot-time">
                  {r.scheduled_start ? `${fmtTime(r.scheduled_start)} to ${fmtTime(r.scheduled_end)}` : 'No slot'}
                </span>
                <span className="ic-slot-machine">
                  <strong>{r.machine?.code}</strong> {r.machine?.name}
                </span>
                <span className="ic-slot-job">
                  <span className="job-ref">{r.ref_code}</span> {r.title}
                  <span className="ic-muted ic-slot-people">
                    {' '}Student {r.student?.full_name || r.student?.email || 'unknown'}, operator {r.operator?.full_name || r.operator?.email || 'not set'}
                  </span>
                </span>
                <StatusLamp status={r.status} />
                <span className="ic-slot-act">
                  {r.status === 'scheduled' && (
                    <button type="button" className="btn btn-sm" onClick={() => onReschedule(r)}>Reschedule</button>
                  )}
                  {r.status === 'scheduled' && onNoShow && r.scheduled_start && new Date(r.scheduled_start) <= now && (
                    <button type="button" className="btn btn-sm btn-danger" onClick={() => onNoShow(r)}>No-show</button>
                  )}
                </span>
              </li>
            ))}
          </ul>
        </section>
      ))}

      <details className="ic-finished">
        <summary>Recently finished ({finished.length})</summary>
        {!finished.length ? <p className="ic-muted">Nothing has finished yet.</p> : (
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr><th scope="col">Job</th><th scope="col">Machine</th><th scope="col">Student</th><th scope="col">Outcome</th><th scope="col">Updated</th></tr>
              </thead>
              <tbody>
                {finished.map((r) => (
                  <tr key={r.id}>
                    <td><span className="job-ref">{r.ref_code}</span> {r.title}</td>
                    <td>{r.machine?.code}</td>
                    <td>{r.student?.full_name || r.student?.email}</td>
                    <td><StatusLamp status={r.status} /></td>
                    <td>{r.completed_at ? fmtDateTime(r.completed_at) : fmtDate(r.updated_at)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </details>
    </div>
  );
}
