import { useState } from 'react';
import { signOutOrLocal } from '../lib/api.js';
import Notice from './Notice.jsx';
import NotificationBell from './NotificationBell.jsx';

const ROLES = [
  { path: 'student', label: 'Student' },
  { path: 'faculty', label: 'Faculty' },
  { path: 'incharge', label: 'Workshop in-charge' },
  { path: 'operator', label: 'Machine operator' },
];

export default function SiteHeader({ route, profile }) {
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(null);

  async function leave() {
    setBusy(true); setMsg(null);
    try {
      const everywhere = await signOutOrLocal();
      if (!everywhere) {
        setMsg({ kind: 'info', text: 'You are signed out on this device. The server could not be reached, so you may still be signed in on other devices.' });
      }
    } catch (e) {
      setMsg({ kind: 'error', text: `Could not sign you out: ${e.message}. Check your connection and try again.` });
    } finally { setBusy(false); }
  }

  return (
    <header className="site-header">
      <div className="site-header-inner">
        <a className="brand" href="#/machine-shop">
          <img className="brand-mark" src={`${import.meta.env.BASE_URL}icon.svg`} alt="" />
          <span className="brand-text">
            <strong>MIT Workshop machine shop</strong>
            <small>Manipal Institute of Technology, Manipal</small>
          </span>
        </a>
        <nav className="role-nav" aria-label="Pages">
          {ROLES.map((r) => (
            <a key={r.path} href={`#/${r.path}`} aria-current={route === r.path ? 'page' : undefined}>{r.label}</a>
          ))}
        </nav>
        {profile && (
          <div className="user-chip">
            <NotificationBell userId={profile.id} />
            <span>{profile.full_name || profile.email}</span>
            <button className="btn btn-quiet btn-sm" onClick={leave} disabled={busy}>{busy ? 'Signing out' : 'Sign out'}</button>
          </div>
        )}
      </div>
      {msg && <Notice kind={msg.kind} onDismiss={() => setMsg(null)}>{msg.text}</Notice>}
    </header>
  );
}
