import { useState } from 'react';
import Dialog from '../../components/Dialog.jsx';
import Notice from '../../components/Notice.jsx';

/** Stops a running job that cannot be finished now. The reason is required. */
export default function StopDialog({ job, onClose, onConfirm }) {
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  async function submit(e) {
    e.preventDefault();
    if (!note.trim()) { setError('Say why the job is stopping, so the in-charge can plan a new slot.'); return; }
    setBusy(true); setError(null);
    try { await onConfirm(job, note.trim()); }
    catch (err) { setError(err.message); setBusy(false); }
  }

  return (
    <Dialog title={`Stop ${job.ref_code}?`} onClose={() => !busy && onClose()}>
      <p className="op-dialog-lead">
        {job.title}{job.machine ? `, on ${job.machine.code} ${job.machine.name}` : ''}. It goes back to the in-charge for a new slot and leaves your list.
      </p>
      <form onSubmit={submit} noValidate>
        <label className="field">
          <span>Why is it stopping?</span>
          <textarea value={note} onChange={(e) => setNote(e.target.value)} required maxLength={500}
            placeholder="Tool broke halfway, needs a new cutter" />
          <small>The student and the in-charge see this on the request.</small>
        </label>
        <Notice kind="error">{error}</Notice>
        <div className="btn-row op-dialog-actions">
          <button className="btn btn-danger op-btn-lg" disabled={busy}>{busy ? 'Stopping' : 'Stop job'}</button>
          <button type="button" className="btn btn-quiet op-btn-lg" onClick={onClose} disabled={busy}>Keep it running</button>
        </div>
      </form>
    </Dialog>
  );
}
