import { useState } from 'react';
import { updateMyProfile } from '../../lib/api.js';
import Notice from '../../components/Notice.jsx';

/** Name, registration number and department. Shown until reg_no is filled in. */
export default function ProfileDetails({ profile, required, onSaved, onCancel }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  async function onSubmit(e) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const fullName = String(f.get('full_name') || '').trim();
    const regNo = String(f.get('reg_no') || '').trim();
    const department = String(f.get('department') || '').trim();
    const className = String(f.get('class_name') || '').trim();
    if (!fullName || !regNo) { setError('Fill in your full name and registration number, then save.'); return; }
    setBusy(true); setError(null);
    try {
      await updateMyProfile(profile.id, { full_name: fullName, reg_no: regNo, department: department || null, class_name: className || null });
      await onSaved();
    } catch (err) {
      setError(`Your details were not saved: ${err.message}. Check them and try again.`);
    } finally { setBusy(false); }
  }

  return (
    <section className="panel st-details" aria-labelledby="st-details-h">
      <h2 id="st-details-h">{required ? 'Complete your details' : 'Edit your details'}</h2>
      {required && (
        <p>The workshop in-charge uses these to know whose job it is. You can send a request without them, but it may be held until they are filled in.</p>
      )}
      <Notice kind="error">{error}</Notice>
      <form onSubmit={onSubmit}>
        <div className="field-row">
          <label className="field"><span>Full name</span>
            <input name="full_name" required autoComplete="name" defaultValue={profile.full_name || ''} />
          </label>
          <label className="field"><span>Registration number</span>
            <input name="reg_no" required inputMode="numeric" defaultValue={profile.reg_no || ''} placeholder="e.g. 220911123" />
          </label>
          <label className="field"><span>Department</span>
            <input name="department" defaultValue={profile.department || ''} placeholder="e.g. Mechanical and Industrial Engineering" />
          </label>
          <label className="field"><span>Class and division</span>
            <input name="class_name" defaultValue={profile.class_name || ''} placeholder="e.g. TY Mech A" />
            <small>Your faculty uses this to put you in a project group. Write it the same way as your classmates.</small>
          </label>
        </div>
        <div className="btn-row">
          <button className="btn btn-primary" disabled={busy}>{busy ? 'Saving' : 'Save details'}</button>
          {onCancel && <button type="button" className="btn btn-quiet" onClick={onCancel}>Keep current details</button>}
        </div>
      </form>
    </section>
  );
}
