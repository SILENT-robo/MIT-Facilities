import { useCallback, useEffect, useRef, useState } from 'react';
import Notice from '../../components/Notice.jsx';
import { listActivity } from '../../lib/api.js';
import { fmtTime } from '../../lib/format.js';
import { activityText, byDay } from './activity.js';

/** Who changed what, newest first. Loaded on request rather than live, so the list does not move while it is read. */
export default function ActivityLog() {
  const [rows, setRows] = useState(null);
  const [names, setNames] = useState({});
  const [more, setMore] = useState(false);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState(null);
  const newest = useRef(0);

  const load = useCallback(async (beforeId) => {
    const n = ++newest.current;
    setBusy(true); setError(null);
    try {
      const page = await listActivity({ beforeId });
      if (n !== newest.current) return;
      setRows((old) => (beforeId ? [...(old || []), ...page.rows] : page.rows));
      setNames((old) => ({ ...old, ...page.names }));
      setMore(page.more);
    } catch (e) { if (n === newest.current) setError(e.message); }
    finally { if (n === newest.current) setBusy(false); }
  }, []);
  useEffect(() => { load(); return () => { newest.current += 1; }; }, [load]);

  return (
    <section aria-labelledby="ic-act-h">
      <div className="ic-act-head">
        <h2 id="ic-act-h" className="ic-h">Activity log</h2>
        <button type="button" className="btn btn-sm" onClick={() => load()} disabled={busy}>{busy && !rows?.length ? 'Loading' : 'Refresh'}</button>
      </div>
      <p className="ic-muted">Changes to requests, projects, machines, staff and rules, newest first.</p>
      {error && <Notice kind="error">{`Could not load the activity log: ${error}`}</Notice>}
      {!rows ? busy && <p className="loading">Loading the activity log</p> : !rows.length ? (
        <div className="empty"><h3>Nothing recorded yet</h3><p>Changes appear here as people use the portal.</p></div>
      ) : byDay(rows).map(({ day, rows: list }) => (
        <div key={day} className="ic-act-day">
          <h3>{day}</h3>
          <ol>
            {list.map((r) => (
              <li key={r.id}>
                <time dateTime={r.at}>{fmtTime(r.at)}</time>
                <span><strong>{r.actor_email || 'Automatic'}</strong> {activityText(r, names)}.</span>
              </li>
            ))}
          </ol>
        </div>
      ))}
      {rows?.length > 0 && (more
        ? <button type="button" className="btn" onClick={() => load(rows[rows.length - 1].id)} disabled={busy}>{busy ? 'Loading' : 'Show more'}</button>
        : <p className="ic-muted">That is everything recorded.</p>)}
    </section>
  );
}
