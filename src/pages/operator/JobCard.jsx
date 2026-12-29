import StatusLamp, { toneOf } from '../../components/StatusLamp.jsx';
import { fmtTime } from '../../lib/format.js';
import { useBookingRules } from '../../hooks/useBookingRules.js';
import JobDetails from './JobDetails.jsx';
import { isDown, slotLabel } from '../../components/slots.js';
import { fmtWeekday, fmtDuration, istDay } from './time.js';

/** Why a scheduled job cannot be started yet, or null. */
function whyNotStart(start, machine, now, earlyMinutes) {
  if (machine && (machine.active === false || isDown(machine))) {
    return `${machine.code} is marked as down. Mark it available under My machines first, or ask the in-charge.`;
  }
  if (start && start - now > earlyMinutes * 6e4) {
    const from = new Date(start - earlyMinutes * 6e4);
    const day = istDay(from) === istDay(now) ? '' : ` on ${fmtWeekday(from)}`;
    return `You can start this from ${fmtTime(from)}${day}${earlyMinutes ? `, ${fmtDuration(earlyMinutes * 6e4)} before its slot` : ''}.`;
  }
  return null;
}

/**
 * One job on the operator's queue.
 * variant: 'running' (big, with complete and stop actions) or 'next' (with start action).
 * machine: the live machine row, for its status. locked: another job is being saved.
 */
export default function JobCard({ job, variant, machine: live, now, busy, locked, showDate, onStart, onComplete, onStop, onNoShow }) {
  const rules = useBookingRules();
  const start = job.scheduled_start && new Date(job.scheduled_start);
  const late = variant === 'next' && start && start <= now;
  const machine = job.machine;
  const cannotStart = variant === 'next' ? whyNotStart(start, live, now, rules.early_start_minutes) : null;
  const canNoShow = late && onNoShow && now - start >= rules.no_show_grace_minutes * 6e4;
  const crossesMidnight = start && istDay(job.scheduled_start) !== istDay(job.scheduled_end);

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
            {crossesMidnight ? `${variant === 'running' ? 'Booked ' : ''}${slotLabel(job.scheduled_start, job.scheduled_end)}` : variant === 'running'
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
            Due to start at {fmtTime(job.scheduled_start)}. Start it when the student is at the machine and ready.
          </p>
        )}

        <JobDetails job={job} />
      </div>

      <div className="job-actions op-actions">
        {variant === 'running' ? (
          <>
            <button type="button" className="btn btn-primary op-btn-lg" onClick={() => onComplete(job)} disabled={busy || locked}>
              Mark job complete
            </button>
            <button type="button" className="btn btn-danger op-btn-lg" onClick={() => onStop(job)} disabled={busy || locked}>
              Stop job
            </button>
          </>
        ) : (
          <button type="button" className={`btn op-btn-lg${late ? ' btn-primary' : ''}`} onClick={() => onStart(job)}
            disabled={busy || locked || Boolean(cannotStart)} aria-describedby={cannotStart ? `job-wait-${job.id}` : undefined}>
            {busy ? 'Starting job' : 'Start job'}
          </button>
        )}
        {canNoShow && (
          <button type="button" className="btn btn-danger btn-sm" onClick={() => onNoShow(job)} disabled={busy || locked}>
            Student did not come
          </button>
        )}
        {cannotStart && <p className="op-wait" id={`job-wait-${job.id}`}>{cannotStart}</p>}
      </div>
    </article>
  );
}
