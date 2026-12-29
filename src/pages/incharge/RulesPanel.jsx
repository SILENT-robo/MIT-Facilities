import { useState } from 'react';
import Notice from '../../components/Notice.jsx';
import { setBookingRules } from '../../hooks/useBookingRules.js';
import { useLiveQuery } from '../../hooks/useLiveQuery.js';
import { getBookingRules, liftPause, listPauses, updateBookingRules } from '../../lib/api.js';
import { hoursText } from '../../lib/availability.js';
import { fmtDate } from '../../lib/format.js';

// min and max match the limits the database accepts.
const GROUPS = [
  { title: 'Requests and projects', items: [
    { key: 'max_open_per_student', label: 'Open requests for each student', unit: 'requests', min: 1, max: 50, help: 'How many unfinished requests one student may have, across all their projects.' },
    { key: 'max_open_machines', label: 'Machines for each project', unit: 'machines', min: 1, max: 20, help: 'How many different machines one project team may have unfinished requests on.' },
    { key: 'max_requests_per_day', label: 'Requests sent in a day', unit: 'requests', min: 1, max: 100, help: 'How many requests one student may send in 24 hours, including cancelled ones.' },
    { key: 'max_projects_per_student', label: 'Open projects for each student', unit: 'projects', min: 1, max: 20, help: 'How many projects one student may have started that are not closed yet.' },
    { key: 'max_project_members', label: 'Students on a project', unit: 'students', min: 1, max: 50, help: 'The largest team a project may have, counting the student who started it.' },
    { key: 'stale_days', label: 'Time to send changes', unit: 'days', min: 2, max: 365, help: 'A request sent back for changes is cancelled if the student does not send it again within this time.' },
  ] },
  { title: 'Slots', items: [
    { key: 'weekly_hours', label: 'Machine time each week', unit: 'hours', min: 1, max: 168, decimal: true, help: 'The most machine time one project may be booked for, Monday to Sunday. You can go over it for a single booking with "Allow outside normal limits".' },
    { key: 'booking_horizon_days', label: 'How far ahead students may ask', unit: 'days', min: 1, max: 365, help: 'The latest preferred date a student may choose, counted from today.' },
    { key: 'early_start_minutes', label: 'Early start', unit: 'minutes', min: 0, max: 1440, help: 'How long before its slot an operator may start a job.' },
    { key: 'late_cancel_hours', label: 'Late cancellation', unit: 'hours', min: 0, max: 168, help: 'Cancelling with less notice than this is recorded as a late cancellation.' },
    { key: 'offer_hours', label: 'Time to accept an earlier slot', unit: 'hours', min: 1, max: 72, help: 'When a slot is freed, the next student is offered it. This is how long they have to answer before it goes to someone else.' },
  ] },
  { title: 'Missed slots', items: [
    { key: 'no_show_grace_minutes', label: 'Waiting time', unit: 'minutes', min: 0, max: 240, help: 'How long after the start of a slot to wait for the student before it can be marked as a no-show.' },
    { key: 'no_show_limit', label: 'No-shows before a pause', unit: 'no-shows', min: 1, max: 20, help: 'After this many missed slots, the student or project cannot send new requests for a while.' },
    { key: 'no_show_window_days', label: 'Counted over', unit: 'days', min: 1, max: 365, help: 'Only missed slots this close together count towards a pause.' },
    { key: 'no_show_pause_days', label: 'Length of a pause', unit: 'days', min: 1, max: 365, help: 'How long a pause lasts, counted from the last missed slot.' },
  ] },
];
const ITEMS = GROUPS.flatMap((g) => g.items);
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

function problemWith(item, text) {
  const n = Number(text);
  if (!String(text).trim() || !Number.isFinite(n)) return 'Enter a number.';
  if (n < item.min || n > item.max) return `Enter a number from ${item.min} to ${item.max}.`;
  if (!item.decimal && !Number.isInteger(n)) return 'Enter a whole number.';
  if (item.decimal && Math.abs(n * 10 - Math.round(n * 10)) > 1e-9) return 'Use at most one digit after the point.';
  return null;
}

export default function RulesPanel() {
  const { data: rules, error, reload } = useLiveQuery(getBookingRules, []);
  const [draft, setDraft] = useState({}); // only what was typed, so nothing else is sent
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(null);

  const changed = rules ? ITEMS.filter((i) => i.key in draft && (String(draft[i.key]).trim() === '' || Number(draft[i.key]) !== Number(rules[i.key]))) : [];
  const problems = Object.fromEntries(changed.map((i) => [i.key, problemWith(i, draft[i.key])]).filter(([, p]) => p));
  const firstProblem = changed.find((i) => problems[i.key]);

  async function save(e) {
    e.preventDefault();
    if (firstProblem) { document.getElementById(`rule-${firstProblem.key}`)?.focus(); return; }
    setBusy(true); setMsg(null);
    try {
      const saved = await updateBookingRules(Object.fromEntries(changed.map((i) => [i.key, Number(draft[i.key])])));
      setBookingRules(saved);
      await reload();
      setMsg({ kind: 'success', text: `Saved: ${changed.map((i) => `${i.label.toLowerCase()} is now ${Number(draft[i.key])} ${i.unit}`).join(', ')}.` });
      setDraft({});
    } catch (err) { setMsg({ kind: 'error', text: `Nothing was saved. ${err.message}` }); }
    finally { setBusy(false); }
  }

  const closed = (rules?.closed_weekdays || []).map((d) => DAYS[d]).filter(Boolean);

  return (
    <div className="ic-rules">
      <PausedList />
      <h2 className="ic-h">Limits</h2>
      <p className="ic-muted">These apply to everyone from the moment you save. Bookings already made stay as they are.</p>
      {error && <Notice kind="error">{rules ? `Could not refresh the limits just now: ${error}` : `Could not load the limits: ${error}`}</Notice>}
      {!rules ? !error && <p className="loading">Loading the limits</p> : (
        <form onSubmit={save} noValidate>
          {GROUPS.map((g) => (
            <fieldset key={g.title} className="ic-rule-group">
              <legend>{g.title}</legend>
              {g.items.map((i) => {
                const problem = problems[i.key];
                return (
                  <div key={i.key} className="ic-rule">
                    <label htmlFor={`rule-${i.key}`}>{i.label}</label>
                    <span className="ic-rule-input">
                      <input
                        id={`rule-${i.key}`} type="number" inputMode="decimal" min={i.min} max={i.max} step={i.decimal ? 0.5 : 1}
                        value={draft[i.key] ?? rules[i.key] ?? ''} disabled={busy}
                        onChange={(e) => { setMsg(null); setDraft((d) => ({ ...d, [i.key]: e.target.value })); }}
                        aria-describedby={`rule-help-${i.key}`} aria-invalid={problem ? true : undefined}
                      />
                      <span>{i.unit}</span>
                    </span>
                    <small id={`rule-help-${i.key}`}>
                      {problem && <strong className="ic-rule-problem">{problem} </strong>}{i.help}
                    </small>
                  </div>
                );
              })}
            </fieldset>
          ))}
          <p className="ic-muted">
            The general opening hours are {hoursText(rules)}, {closed.length ? `closed on ${closed.join(' and ')}` : 'open every day'}.
            {rules.require_staff_mfa ? ' Staff must use two-step sign-in.' : ''} These cannot be changed on this page. Ask the person who runs the portal.
          </p>
          {msg && <Notice kind={msg.kind} onDismiss={() => setMsg(null)}>{msg.text}</Notice>}
          <div className="btn-row">
            <button className="btn btn-primary" disabled={busy || !changed.length}>{busy ? 'Saving' : 'Save changes'}</button>
            {changed.length > 0 && <button type="button" className="btn btn-quiet" disabled={busy} onClick={() => { setDraft({}); setMsg(null); }}>Undo my changes</button>}
          </div>
        </form>
      )}
    </div>
  );
}

function PausedList() {
  const { data, error, reload } = useLiveQuery(listPauses, ['requests']);
  const [busy, setBusy] = useState(null);
  const [msg, setMsg] = useState(null);

  async function lift(p) {
    setBusy(p.student_id || p.project_id); setMsg(null);
    try {
      await liftPause({ studentId: p.student_id, projectId: p.project_id });
      setMsg({ kind: 'success', text: `The pause on ${p.name || 'this student'} is lifted. New requests can be sent again.` });
      await reload();
    } catch (e) { setMsg({ kind: 'error', text: `The pause was not lifted. ${e.message}` }); }
    finally { setBusy(null); }
  }

  return (
    <section className="ic-paused" aria-labelledby="ic-paused-h">
      <h2 id="ic-paused-h" className="ic-h">Paused students and projects</h2>
      {msg && <Notice kind={msg.kind} onDismiss={() => setMsg(null)}>{msg.text}</Notice>}
      {error && <Notice kind="error">{`Could not load the pauses: ${error}`}</Notice>}
      {!data ? !error && <p className="loading">Loading</p> : !data.length ? (
        <p className="ic-muted">Nobody is paused. Students and projects appear here after too many missed slots.</p>
      ) : (
        <div className="table-wrap">
          <table className="data-table">
            <thead><tr><th scope="col">Name</th><th scope="col">Paused until</th><th scope="col"><span className="sr-only">Actions</span></th></tr></thead>
            <tbody>
              {data.map((p) => {
                const id = p.student_id || p.project_id;
                return (
                  <tr key={id}>
                    <td>{p.name || 'Name not given'} <span className="ic-muted">{p.project_id ? 'project' : p.reg_no || 'student'}</span></td>
                    <td>{fmtDate(p.paused_until)}</td>
                    <td className="ic-cell-act">
                      <button type="button" className="btn btn-sm" disabled={Boolean(busy)} onClick={() => lift(p)} aria-label={`Lift pause on ${p.name || 'this student'}`}>
                        {busy === id ? 'Lifting' : 'Lift pause'}
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
