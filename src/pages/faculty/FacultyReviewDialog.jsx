import { useState } from 'react';
import Dialog from '../../components/Dialog.jsx';
import SeenNotice from '../../components/SeenNotice.jsx';
import ProjectContext from './ProjectContext.jsx';
import { facultyReviewRequest } from '../../lib/api.js';

const DECISIONS = [
  { id: 'approve', label: 'Approve and send to in-charge' },
  { id: 'changes', label: 'Ask for changes' },
  { id: 'reject', label: 'Reject request' },
];

export default function FacultyReviewDialog({ request: r, place, project, rules, onClose, onDone }) {
  const [decision, setDecision] = useState('approve');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(null);

  async function submit(e) {
    e.preventDefault();
    if (busy) return undefined;
    setErr(null);
    if (decision !== 'approve' && !note.trim()) return setErr({ kind: 'error', text: 'Add a note so the student knows what to do next.' });
    setBusy(true);
    try {
      await facultyReviewRequest(r.id, { decision, note: note.trim() });
      onDone(decision === 'approve' ? `${r.ref_code} sent to the ${place.room ? 'in-charge' : 'workshop in-charge'}.`
        : decision === 'changes' ? `${r.ref_code} went back to the student with your note.`
          : `${r.ref_code} was rejected. The student can see your note.`);
    } catch (e2) {
      setErr({ kind: 'error', text: `Your decision was not saved: ${e2.message}.` });
      setBusy(false);
    }
    return undefined;
  }

  const confirmsProject = (project?.status || r.project?.status) === 'pending';
  const label = DECISIONS.find((d) => d.id === decision).label;

  return (
    <Dialog title={`Review ${r.ref_code}`} onClose={() => !busy && onClose()}>
      <p className="fa-sub">
        {r.title}, from {r.student?.full_name || 'a student'}
        {r.machine ? ` ${place.room ? 'for' : 'on'} ${r.machine.code} ${r.machine.name}` : ''}.
      </p>
      {place.profile(r.machine).safety && (
        <p className="fa-sub">{r.safety_confirmed ? 'The student says they have done the safety induction for this lab.' : 'The student has not confirmed the safety induction for this lab.'}</p>
      )}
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
          <textarea value={note} maxLength={2000} onChange={(e) => setNote(e.target.value)} required={decision !== 'approve'}
            placeholder={decision === 'changes' ? 'For example: Add a dimensioned drawing and confirm the material.'
              : decision === 'reject' ? 'Say why this job should not go ahead.' : ''} />
        </label>
        {decision === 'approve' && confirmsProject && (
          <p className="job-note fa-gap">Approving this also confirms the project {project?.title || r.project.title}, with you as its guide.</p>
        )}
        <SeenNotice note={err} />
        <div className="btn-row">
          <button type="submit" className={`btn btn-sm ${decision === 'reject' ? 'btn-danger' : 'btn-primary'}`} disabled={busy}>
            {busy ? 'Saving' : label}
          </button>
          <button type="button" className="btn btn-quiet btn-sm" onClick={onClose} disabled={busy}>Cancel</button>
        </div>
      </form>
      <ProjectContext r={r} project={project} rules={rules} />
    </Dialog>
  );
}
