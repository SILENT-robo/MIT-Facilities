import AuthPanel from './AuthPanel.jsx';

/**
 * Shows the sign-in form until someone with one of `roles` is signed in.
 * Renders children(profile) once they are.
 */
export default function RoleGate({ session, profile, roles, heading, intro, allowSignUp, emailPlaceholder, children }) {
  if (session === undefined) return <p className="loading">Loading</p>;
  if (!session) return <AuthPanel heading={heading} intro={intro} allowSignUp={allowSignUp} emailPlaceholder={emailPlaceholder} />;
  if (!profile) return <p className="loading">Loading your profile</p>;
  if (!roles.includes(profile.role)) {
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

function labelOf(role) {
  return { student: 'student', incharge: 'workshop in-charge', operator: 'machine operator', admin: 'admin', faculty: 'faculty', technician: 'technician' }[role] || role;
}
