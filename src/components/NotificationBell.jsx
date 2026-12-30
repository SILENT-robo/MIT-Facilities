import { useEffect, useRef, useState } from 'react';
import { listNotifications, markNotificationsRead } from '../lib/api.js';
import { useLiveQuery } from '../hooks/useLiveQuery.js';
import { fmtDateTime } from '../lib/format.js';

/** Bell with unread count; opens the latest updates about your requests. */
export default function NotificationBell({ userId }) {
  const { data, reload } = useLiveQuery(
    () => listNotifications(userId),
    [{ table: 'notifications', filter: `user_id=eq.${userId}` }],
    [userId],
  );
  const [open, setOpen] = useState(false);
  const wrap = useRef(null);
  const items = data || [];
  const unread = items.filter((n) => !n.read_at);

  useEffect(() => {
    if (!open) return undefined;
    const onDown = (e) => { if (!wrap.current?.contains(e.target)) setOpen(false); };
    const onKey = (e) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('mousedown', onDown); document.removeEventListener('keydown', onKey); };
  }, [open]);

  async function markRead(ids) {
    try { await markNotificationsRead(ids); reload(); } catch { /* the list still works if this fails */ }
  }

  return (
    <div className="bell" ref={wrap}>
      <button type="button" className="btn btn-quiet btn-sm bell-btn" aria-expanded={open} aria-haspopup="true"
        aria-label={unread.length ? `Notifications, ${unread.length} unread` : 'Notifications'}
        onClick={() => setOpen((o) => !o)}>
        <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9" /><path d="M13.7 21a2 2 0 0 1-3.4 0" />
        </svg>
        {unread.length > 0 && <span className="bell-count">{unread.length > 9 ? '9+' : unread.length}</span>}
      </button>
      {open && (
        <div className="bell-panel" role="region" aria-label="Notifications">
          <div className="bell-head">
            <strong>Notifications</strong>
            {unread.length > 0 && (
              <button type="button" className="btn btn-quiet btn-sm" onClick={() => markRead(unread.map((n) => n.id))}>Mark all read</button>
            )}
          </div>
          {!items.length ? <p className="bell-empty">Nothing yet. Updates on your requests and groups appear here.</p> : (
            <ul>
              {items.map((n) => (
                <li key={n.id} className={n.read_at ? '' : 'is-unread'}>
                  <a href={n.link || '#/machine-shop'} onClick={() => { if (!n.read_at) markRead([n.id]); setOpen(false); }}>
                    <span className="bell-title">{n.title}</span>
                    {n.body && <span className="bell-body">{n.body}</span>}
                    <time dateTime={n.created_at}>{fmtDateTime(n.created_at)}</time>
                  </a>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
