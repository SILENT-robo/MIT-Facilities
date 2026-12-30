// The questions asked before a job changes, for the operator and the in-charge alike.
// onConfirm(job, note) does the work and may throw. size: 'lg' on the operator's page.
import { useBookingRules } from '../hooks/useBookingRules.js';
import ConfirmDialog from './ConfirmDialog.jsx';

const on = (job) => (job.machine ? `, on ${job.machine.code} ${job.machine.name}` : '');
const plain = (message) => message;

/** Finishes a running job, with an optional note for the student. */
export function CompleteDialog({ job, onClose, onConfirm, size = 'lg' }) {
  return (
    <ConfirmDialog title={`Complete ${job.ref_code}`} tone="primary" confirmFirst size={size} problem={plain}
      confirmLabel="Mark job complete" cancelLabel="Keep it running" onClose={onClose} onConfirm={(note) => onConfirm(job, note)}
      note={{
        label: 'Note for the student (optional)', placeholder: 'Part ready for pickup at the store', maxLength: 500,
        initial: job.operator_note || '', hint: 'The student and the in-charge see this on the request.',
      }}>
      <p className="dialog-lead">{job.title}{on(job)}.</p>
    </ConfirmDialog>
  );
}

/** Stops a running job that cannot be finished now. The reason is required. */
export function StopDialog({ job, onClose, onConfirm, size = 'lg' }) {
  return (
    <ConfirmDialog title={`Stop ${job.ref_code}?`} confirmFirst size={size} problem={plain}
      confirmLabel="Stop job" busyLabel="Stopping" cancelLabel="Keep it running" onClose={onClose} onConfirm={(note) => onConfirm(job, note)}
      note={{
        label: 'Why is it stopping?', placeholder: 'Tool broke halfway, needs a new cutter', maxLength: 500,
        missing: 'Say why the job is stopping, so the in-charge can plan a new slot.', hint: 'The student and the in-charge see this on the request.',
      }}>
      <p className="dialog-lead">{job.title}{on(job)}. It goes back to the review list for a new slot and leaves the operator's list.</p>
    </ConfirmDialog>
  );
}

/** Confirms that the student did not turn up, since it counts against them. */
export function NoShowDialog({ job, onClose, onConfirm, size = 'lg' }) {
  const rules = useBookingRules();
  return (
    <ConfirmDialog title={`Mark ${job.ref_code} as a no-show?`} confirmFirst size={size} problem={plain}
      confirmLabel="Mark as no-show" onClose={onClose} onConfirm={(note) => onConfirm(job, note)}
      note={{ label: 'Note (optional)', placeholder: 'Waited 20 minutes, no reply on phone', maxLength: 500, short: true }}>
      <p className="dialog-lead">
        {job.student?.full_name || 'The student'} did not come for {job.title}. Their slot is freed, they and their faculty guide are told, and it counts against them. After {rules.no_show_limit} no-shows within {rules.no_show_window_days} days they cannot send new requests for {rules.no_show_pause_days} days, and requests already waiting go behind everyone else's.
      </p>
    </ConfirmDialog>
  );
}
