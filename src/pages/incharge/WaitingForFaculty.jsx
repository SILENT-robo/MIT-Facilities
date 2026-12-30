import { useState } from 'react';
import Dialog from '../../components/Dialog.jsx';
import Notice from '../../components/Notice.jsx';
import FacultyPicker from '../student/FacultyPicker.jsx';
import { reassignGuide } from '../../lib/api.js';
import { fmtDate } from '../../lib/format.js';

/** Time since the request last reached its guide, in words. */
function waited(since) {
  const hours = Math.floor((Date.now() - new Date(since)) / 36e5);
  if (hours < 1) return 'less than an hour';
  if (hours < 24) return `${hours} ${hours === 1 ? 'hour' : 'hours'}`;
  const days = Math.floor(hours / 24);
  return `${days} ${days === 1 ? 'day' : 'days'}`;
}

const guideOf = (r) => r.guide?.full_name || r.faculty_guide || r.guide_email || 'Not given';

/** Requests a faculty guide has not answered yet, so the in-charge can pass them to someone else. */
export default function WaitingForFaculty({ requests, faculty, onChanged }) {
  const [changing, setChanging] = useState(null);
  return (
    <details className="ic-finished">
      <summary>Waiting for a faculty guide ({requests.length})</summary>
      <p className="ic-muted">These come to you once the guide approves them. If a guide is away, name someone else. On a project this changes the guide of the whole project.</p>
      <div className="table-wrap">
        <table className="data-table">
          <thead>
            <tr><th scope="col">Request</th><th scope="col">Student</th><th scope="col">Faculty guide</th><th scope="col">Waiting for</th><th scope="col"><span className="sr-only">Actions</span></th></tr>
          </thead>
          <tbody>
            {requests.map((r) => (
              <tr key={r.id}>
                <td><span className="job-ref">{r.ref_code}</span> {r.title}</td>
                <td>{r.student?.full_name || r.student?.email || 'Name not given'}</td>
                <td>
                  {guideOf(r)}
                  {!r.guide_id && <span className="ic-muted"> (not on the portal yet)</span>}
                </td>
                <td>{waited(r.updated_at)} <span className="ic-muted ic-nowrap">sent {fmtDate(r.created_at)}</span></td>
                <td className="ic-cell-act">
                  <button type="button" className="btn btn-sm" onClick={() => setChanging(r)} aria-label={`Change guide for ${r.ref_code}`}>Change guide</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {changing && (
        <ChangeGuideDialog request={changing} faculty={faculty} onClose={() => setChanging(null)}
          onDone={(text) => { setChanging(null); onChanged(text); }} />
      )}
    </details>
  );
}

function ChangeGuideDialog({ request: r, faculty, onClose, onDone }) {
  const [guide, setGuide] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const currentEmail = (r.guide?.email || r.guide_email || '').toLowerCase();

  async function submit(e) {
    e.preventDefault();
    if (!guide) { setError('Choose the new faculty guide from the list.'); return; }
    setBusy(true); setError(null);
    try {
      await reassignGuide(r.id, guide.email);
      onDone(`${r.project ? `${guide.name} is now the guide of ${r.project.title}, and ${r.ref_code} is waiting for them.` : `${r.ref_code} is now waiting for ${guide.name}.`}${guide.accountId ? '' : ' They are not on the portal yet, so they will see it once they sign up with their manipal.edu email.'}`);
    } catch (err) { setError(err.message); setBusy(false); }
  }

  return (
    <Dialog title={r.project ? `Change the guide of ${r.project.title}` : `Change guide for ${r.ref_code}`} onClose={() => !busy && onClose()}>
      <p className="ic-dialog-sub">{r.title}. It is waiting for {guideOf(r)} now.</p>
      {r.project && (
        <Notice kind="info">
          {`This changes the guide of the whole project "${r.project.title}", not only this request. The new guide has to confirm the project, and every request on it that has not been approved yet goes to them. The team and both guides are told.`}
        </Notice>
      )}
      <form onSubmit={submit}>
        <div className="field">
          <span>New faculty guide</span>
          <FacultyPicker accounts={faculty} value={guide?.key || null} onChange={setGuide} disabled={busy}
            canPick={(p) => Boolean(p.email) && p.email.toLowerCase() !== currentEmail} unpickableNote="already the guide" />
        </div>
        <Notice kind="error">{error}</Notice>
        <div className="btn-row">
          <button className="btn btn-primary btn-sm" disabled={busy || !guide}>{busy ? 'Saving' : r.project ? 'Change the project\'s guide' : 'Change guide'}</button>
          <button type="button" className="btn btn-quiet btn-sm" onClick={onClose} disabled={busy}>Cancel</button>
        </div>
      </form>
    </Dialog>
  );
}
