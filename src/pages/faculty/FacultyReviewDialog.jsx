import { useState } from 'react';
import Dialog from '../../components/Dialog.jsx';
import Notice from '../../components/Notice.jsx';
import { facultyReviewRequest } from '../../lib/api.js';

const DECISIONS = [
  { id: 'approve', label: 'Approve and send to in-charge' },
  { id: 'changes', label: 'Ask for changes' },
  { id: 'reject', label: 'Reject request' },
];

export default function FacultyReviewDialog({ request: r, onClose, onDone }) {
  const [decision, setDecision] = useState('approve');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(null);

  async function submit(e) {
    e.preventDefault();
    setErr(null);
    if (decision !== 'approve' && !note.trim()) return setErr('Add a note so the student knows what to do next.');
    setBusy(true);
    try {
      await facultyReviewRequest(r.id, { decision, note: note.trim() });
      onDone(decision === 'approve' ? `${r.ref_code} sent to the workshop in-charge.`
        : decision === 'changes' ? `${r.ref_code} went back to the student with your note.`
          : `${r.ref_code} was rejected. The student can see your note.`);
    } catch (e2) {
      setErr(e2.message);
      setBusy(false);
    }
  }

  const label = DECISIONS.find((d) => d.id === decision).label;

  return (
    <Dialog title={`Review ${r.ref_code}`} onClose={onClose}>
      <p className="fa-sub">
        {r.title}, from {r.student?.full_name || 'a student'}
        {r.machine ? ` on ${r.machine.code} ${r.machine.name}` : ''}.
      </p>
      <form onSubmit={submit} noValidate>
        <fieldset className="fa-decision">
          <legend>Decision</legend>
          {DECISIONS.map((d) => (
            <label key={d.id}>
              <input type="radio" name="decision" value={d.id} checked={decision === d.id}
                onChange={() => { setDecision(d.id); setErr(null); }} />
              {d.label}
            </label>
          ))}
        </fieldset>
        <label className="field">
          <span>{decision === 'approve' ? 'Note for the in-charge and student (optional)' : 'Note for the student (required)'}</span>
          <textarea value={note} onChange={(e) => setNote(e.target.value)} required={decision !== 'approve'}
            placeholder={decision === 'changes' ? 'For example: Add a dimensioned drawing and confirm the material.'
              : decision === 'reject' ? 'Say why this job should not go ahead.' : ''} />
        </label>
        {err && <Notice kind="error">{err}</Notice>}
        <div className="btn-row">
          <button type="submit" className={`btn btn-sm ${decision === 'reject' ? 'btn-danger' : 'btn-primary'}`} disabled={busy}>
            {busy ? 'Saving' : label}
          </button>
          <button type="button" className="btn btn-quiet btn-sm" onClick={onClose}>Cancel</button>
        </div>
      </form>
    </Dialog>
  );
}
