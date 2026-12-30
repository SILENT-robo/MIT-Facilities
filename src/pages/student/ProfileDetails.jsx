import { useState } from 'react';
import { updateMyProfile } from '../../lib/api.js';
import Notice from '../../components/Notice.jsx';

/**
 * Name, registration number and department. Shown until reg_no is filled in.
 * The number can be set once here; after that only the in-charge can change it.
 */
export default function ProfileDetails({ profile, required, onSaved, onCancel }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const regNoSaved = Boolean(profile.reg_no?.trim());

  async function onSubmit(e) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const fullName = String(f.get('full_name') || '').trim();
    const regNo = regNoSaved ? profile.reg_no : String(f.get('reg_no') || '').trim();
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
        <p>The workshop in-charge uses these to know whose job it is. You need to save your registration number before you can send a request. Check it carefully, because only the in-charge can change it later.</p>
      )}
      <Notice kind="error">{error}</Notice>
      <form onSubmit={onSubmit}>
        <div className="field-row">
          <label className="field"><span>Full name</span>
            <input name="full_name" required maxLength={120} autoComplete="name" defaultValue={profile.full_name || ''} />
          </label>
          <label className="field"><span>Registration number</span>
            {regNoSaved ? (
              <>
                <input value={profile.reg_no} readOnly />
                <small>Ask the workshop in-charge if this is wrong.</small>
              </>
            ) : (
              <>
                <input name="reg_no" required minLength={4} maxLength={20} autoComplete="off" placeholder="e.g. 220911123" />
                <small>As printed on your ID card.</small>
              </>
            )}
          </label>
          <label className="field"><span>Department</span>
            <input name="department" maxLength={120} defaultValue={profile.department || ''} placeholder="e.g. Mechanical and Industrial Engineering" />
          </label>
          <label className="field"><span>Class and division</span>
            <input name="class_name" maxLength={60} defaultValue={profile.class_name || ''} placeholder="e.g. TY Mech A" />
            <small>Your faculty uses this to put you in a project group. Write it the same way as your classmates.</small>
          </label>
        </div>
        <div className="btn-row">
          <button className="btn btn-primary" disabled={busy}>{busy ? 'Saving' : 'Save details'}</button>
          {onCancel && <button type="button" className="btn btn-quiet" onClick={onCancel} disabled={busy}>Keep current details</button>}
        </div>
      </form>
    </section>
  );
}
