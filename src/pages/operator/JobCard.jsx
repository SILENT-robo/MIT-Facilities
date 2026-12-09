import StatusLamp, { toneOf } from '../../components/StatusLamp.jsx';
import { fmtTime } from '../../lib/format.js';
import JobDetails from './JobDetails.jsx';
import { fmtWeekday, fmtDuration } from './time.js';

/**
 * One job on the operator's queue.
 * variant: 'running' (big, with complete action) or 'next' (with start action).
 */
export default function JobCard({ job, variant, now, busy, showDate, onStart, onComplete, onNoShow }) {
  const start = job.scheduled_start && new Date(job.scheduled_start);
  const late = variant === 'next' && start && start <= now;
  const machine = job.machine;

  return (
    <article
      className={`job op-job ${toneOf(late ? 'changes_requested' : job.status)}${variant === 'running' ? ' op-job-running' : ''}${late ? ' op-job-late' : ''}`}
      aria-labelledby={`job-${job.id}`}
    >
      <div className="op-job-body">
        <div className="op-job-top">
          <span className="job-ref">{job.ref_code}</span>
          <StatusLamp status={job.status} />
        </div>
        <h3 className="job-title" id={`job-${job.id}`}>{job.title}</h3>

        <div className="op-job-where">
          {machine && (
            <span className="op-machine">
              <span className="op-machine-code">{machine.code}</span> {machine.name}
            </span>
          )}
          {start && <span className="op-slot">
            {variant === 'running'
              ? `Booked ${fmtTime(job.scheduled_start)} to ${fmtTime(job.scheduled_end)}`
              : showDate
                ? `${fmtWeekday(job.scheduled_start)}, ${fmtTime(job.scheduled_start)} to ${fmtTime(job.scheduled_end)}`
                : `${fmtTime(job.scheduled_start)} to ${fmtTime(job.scheduled_end)}`}
          </span>}
          {!start && <span className="op-slot">No time slot set</span>}
        </div>

        {variant === 'running' && job.started_at && (
          <p className="op-running-since">
            Started at {fmtTime(job.started_at)}, running for {fmtDuration(now - new Date(job.started_at))}
          </p>
        )}
        {late && (
          <p className="op-late-flag" role="note">
            Due to start at {fmtTime(job.scheduled_start)}. Start it when the student and material are at the machine.
          </p>
        )}

        <JobDetails job={job} />
      </div>

      <div className="job-actions op-actions">
        {variant === 'running' ? (
          <button type="button" className="btn btn-primary op-btn-lg" onClick={() => onComplete(job)} disabled={busy}>
            Mark job complete
          </button>
        ) : (
          <button type="button" className={`btn op-btn-lg${late ? ' btn-primary' : ''}`} onClick={() => onStart(job)} disabled={busy}>
            {busy ? 'Starting job' : 'Start job'}
          </button>
        )}
        {late && onNoShow && (
          <button type="button" className="btn btn-danger btn-sm" onClick={() => onNoShow(job)} disabled={busy}>
            Student did not come
          </button>
        )}
      </div>
    </article>
  );
}
