import { signOut } from '../lib/api.js';
import NotificationBell from './NotificationBell.jsx';

const ROLES = [
  { path: 'student', label: 'Student' },
  { path: 'faculty', label: 'Faculty' },
  { path: 'incharge', label: 'Workshop in-charge' },
  { path: 'operator', label: 'Machine operator' },
];

export default function SiteHeader({ route, profile }) {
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
            <button className="btn btn-quiet btn-sm" onClick={() => signOut()}>Sign out</button>
          </div>
        )}
      </div>
    </header>
  );
}
