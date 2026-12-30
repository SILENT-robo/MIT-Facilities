import { useState } from 'react';
import Dialog from '../../components/Dialog.jsx';
import Notice from '../../components/Notice.jsx';
import BackByFields from '../../components/BackByFields.jsx';
import { backByISO, backByParts } from '../../components/slots.js';

const CHOICES = [
  { value: 'available', label: 'Available', hint: 'Working normally and free for the next job.' },
  { value: 'maintenance', label: 'Maintenance', hint: 'Being serviced, cleaned or set up. Back soon.' },
  { value: 'out_of_service', label: 'Out of service', hint: 'Broken or unsafe. Needs repair before use.' },
];

/** Lets an operator report the state of a machine they are assigned to. */
export default function MachineStatusDialog({ machine, onClose, onConfirm }) {
  const initial = CHOICES.some((c) => c.value === machine.status) ? machine.status : 'available';
  const [status, setStatus] = useState(initial);
  const [note, setNote] = useState(machine.status_note || '');
  const [backBy, setBackBy] = useState(() => backByParts(machine.down_until));
  const goingDown = status !== 'available';
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  async function submit(e) {
    e.preventDefault();
    let until = null;
    if (goingDown) {
      try { until = backByISO(backBy); } catch (problem) { setError(problem.message); return; }
    }
    setBusy(true); setError(null);
    try { await onConfirm(machine, status, note.trim(), until); }
    catch (err) { setError(err.message); setBusy(false); }
  }

  return (
    <Dialog title={`Report status of ${machine.code}`} onClose={() => !busy && onClose()}>
      <p className="op-dialog-lead">{machine.name}</p>
      {machine.status === 'in_use' && (
        <Notice kind="info">A job is running on this machine, so it shows as in use. That changes on its own when the job is completed or stopped.</Notice>
      )}
      <form onSubmit={submit}>
        <fieldset className="op-choices">
          <legend>Machine status</legend>
          {CHOICES.map((c) => (
            <label key={c.value} className="op-choice">
              <input type="radio" name="status" value={c.value} checked={status === c.value} onChange={() => setStatus(c.value)} />
              <span>
                <strong>{c.label}</strong>
                <small>{c.hint}</small>
              </span>
            </label>
          ))}
        </fieldset>
        {goingDown && (
          <BackByFields value={backBy} onChange={setBackBy}>
            {backBy.date
              ? 'Jobs booked on this machine before this time go back to the in-charge for a new slot.'
              : 'With no time set, every job booked on this machine goes back to the in-charge for a new slot.'}
          </BackByFields>
        )}
        <label className="field">
          <span>Note {status === 'available' ? '(optional)' : 'for the in-charge and students'}</span>
          <textarea
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder={status === 'available' ? 'Anything others should know' : 'Spindle bearing noisy, waiting for the technician'}
            maxLength={300}
          />
          <small>Shown next to the machine on every page.</small>
        </label>
        {error && <Notice kind="error">{error}</Notice>}
        <div className="btn-row op-dialog-actions">
          <button className="btn btn-primary op-btn-lg" disabled={busy}>{busy ? 'Saving' : 'Report machine status'}</button>
          <button type="button" className="btn btn-quiet op-btn-lg" onClick={onClose} disabled={busy}>Cancel</button>
        </div>
      </form>
    </Dialog>
  );
}
