import { fmtDateTime } from '../../lib/format.js';

/** The last few jobs this operator finished, compact. */
export default function DoneList({ jobs }) {
  if (!jobs.length) {
    return <p className="op-quiet">Jobs you mark complete are listed here.</p>;
  }
  return (
    <ol className="op-done">
      {jobs.map((j) => (
        <li key={j.id}>
          <div className="op-done-main">
            <span className="job-ref">{j.ref_code}</span>
            <span className="op-done-title">{j.title}</span>
          </div>
          <div className="job-meta">
            {j.machine && <span>{j.machine.code} {j.machine.name}</span>}
            {j.student && <span>For {j.student.full_name || j.student.email}</span>}
            <span>Completed {fmtDateTime(j.completed_at)}</span>
          </div>
          {j.operator_note && <p className="op-done-note">Your note: {j.operator_note}</p>}
        </li>
      ))}
    </ol>
  );
}
