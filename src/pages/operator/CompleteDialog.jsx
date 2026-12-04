import { useState } from 'react';
import Dialog from '../../components/Dialog.jsx';
import Notice from '../../components/Notice.jsx';

/** Confirms completion of a running job, with an optional note for the student. */
export default function CompleteDialog({ job, onClose, onConfirm }) {
  const [note, setNote] = useState(job.operator_note || '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  async function submit(e) {
    e.preventDefault();
    setBusy(true); setError(null);
    try { await onConfirm(job, note.trim()); }
    catch (err) { setError(err.message); setBusy(false); }
  }

  return (
    <Dialog title={`Complete ${job.ref_code}`} onClose={onClose}>
      <p className="op-dialog-lead">{job.title}{job.machine ? `, on ${job.machine.code} ${job.machine.name}` : ''}.</p>
      {error && <Notice kind="error">{error}</Notice>}
      <form onSubmit={submit}>
        <label className="field">
          <span>Note for the student (optional)</span>
          <textarea
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="Part ready for pickup at the store"
            maxLength={500}
          />
          <small>The student and the in-charge see this on the request.</small>
        </label>
        <div className="btn-row op-dialog-actions">
          <button className="btn btn-primary op-btn-lg" disabled={busy}>{busy ? 'Saving' : 'Mark job complete'}</button>
          <button type="button" className="btn btn-quiet op-btn-lg" onClick={onClose} disabled={busy}>Keep it running</button>
        </div>
      </form>
    </Dialog>
  );
}
