import { useContext, useState } from 'react';
import { signOut } from '../lib/api.js';
import AuthPanel from './AuthPanel.jsx';
import Notice from './Notice.jsx';
import { FacultySetupContext, FacultySetupPanel } from './FacultySetup.jsx';

/**
 * Shows the sign-in form until someone with one of `roles` is signed in.
 * Renders children(profile) once they are.
 */
export default function RoleGate({ session, profile, roles, heading, intro, allowSignUp, emailPlaceholder, children }) {
  const facultySetup = useContext(FacultySetupContext);
  if (session === undefined) return <p className="loading">Loading</p>;
  if (!session) return <AuthPanel heading={heading} intro={intro} allowSignUp={allowSignUp} emailPlaceholder={emailPlaceholder} />;
  if (!profile) return <p className="loading">Loading your profile</p>;
  if (!roles.includes(profile.role)) {
    if (roles.includes('faculty') && facultySetup.step !== 'none') return <FacultySetupPanel />;
    return (
      <div className="empty">
        <h3>This page is for {roles.map(labelOf).join(' or ')} accounts</h3>
        <p>You are signed in as {profile.email}, which is a {labelOf(profile.role)} account. Ask the workshop in-charge to change your role if this is wrong.</p>
        <a className="btn" href="#/machine-shop">Back to the start</a>
      </div>
    );
  }
  return children(profile);
}

/** Shown by App in place of a role page when someone is signed in but their profile did not load. */
export function ProfileFailed({ message, onRetry }) {
  const [busy, setBusy] = useState(false);
  const [signOutError, setSignOutError] = useState(null);

  async function leave() {
    setBusy(true); setSignOutError(null);
    try { await signOut(); }
    catch (e) { setSignOutError(`Could not sign you out: ${e.message}`); }
    finally { setBusy(false); }
  }

  return (
    <div className="empty" role="alert">
      <h3>We could not load your profile</h3>
      <p>You are signed in, but your details did not arrive. Check your connection and try again. If it keeps happening, sign out and sign in again.</p>
      <p><small>Details: {message}</small></p>
      {signOutError && <Notice kind="error">{signOutError}</Notice>}
      <button type="button" className="btn btn-primary" onClick={onRetry} disabled={busy}>Try again</button>{' '}
      <button type="button" className="btn btn-quiet" onClick={leave} disabled={busy}>Sign out</button>
    </div>
  );
}

function labelOf(role) {
  return { student: 'student', incharge: 'workshop in-charge', operator: 'machine operator', admin: 'admin', faculty: 'faculty', technician: 'technician' }[role] || role;
}
