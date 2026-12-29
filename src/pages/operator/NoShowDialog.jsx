import { useState } from 'react';
import Dialog from '../../components/Dialog.jsx';
import Notice from '../../components/Notice.jsx';
import { useBookingRules } from '../../hooks/useBookingRules.js';

/** Confirms that the student did not turn up, since it counts against them. */
export default function NoShowDialog({ job, onClose, onConfirm }) {
  const rules = useBookingRules();
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  async function submit(e) {
    e.preventDefault();
    setBusy(true); setError(null);
    try { await onConfirm(job, note.trim()); }
    catch (err) { setError(err.message); setBusy(false); }
  }

  return (
    <Dialog title={`Mark ${job.ref_code} as a no-show?`} onClose={() => !busy && onClose()}>
      <p className="op-dialog-lead">
        {job.student?.full_name || 'The student'} did not come for {job.title}. Their slot is freed, they and their faculty guide are told, and it counts against them. After {rules.no_show_limit} no-shows within {rules.no_show_window_days} days they cannot send new requests for {rules.no_show_pause_days} days.
      </p>
      <form onSubmit={submit}>
        <label className="field">
          <span>Note (optional)</span>
          <input value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} placeholder="Waited 20 minutes, no reply on phone" />
        </label>
        <Notice kind="error">{error}</Notice>
        <div className="btn-row op-dialog-actions">
          <button className="btn btn-danger op-btn-lg" disabled={busy}>{busy ? 'Saving' : 'Mark as no-show'}</button>
          <button type="button" className="btn btn-quiet op-btn-lg" onClick={onClose} disabled={busy}>Cancel</button>
        </div>
      </form>
    </Dialog>
  );
}
