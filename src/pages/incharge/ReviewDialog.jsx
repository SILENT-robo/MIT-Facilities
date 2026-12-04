import { useEffect, useMemo, useState } from 'react';
import Dialog from '../../components/Dialog.jsx';
import Notice from '../../components/Notice.jsx';
import { listBookings, reviewRequest } from '../../lib/api.js';
import { fmtDate, fmtTime, parseRange, todayISO } from '../../lib/format.js';
import { addHours, istDate, istTime, shiftDate, toISO } from './time.js';

const DECISIONS = [
  { id: 'approve', label: 'Approve and schedule' },
  { id: 'changes', label: 'Ask for changes' },
  { id: 'reject', label: 'Reject' },
];

export default function ReviewDialog({ request: r, reschedule, requests, operators, links, onClose, onDone }) {
  const [decision, setDecision] = useState('approve');
  const [operatorId, setOperatorId] = useState(() => {
    if (r.operator_id) return r.operator_id;
    const assigned = links.filter((l) => l.machine_id === r.machine_id).map((l) => l.operator_id);
    return operators.find((o) => assigned.includes(o.id))?.id || '';
  });
  const [date, setDate] = useState(() => r.scheduled_start ? istDate(r.scheduled_start)
    : (r.preferred_date && r.preferred_date >= todayISO() ? r.preferred_date : todayISO()));
  const [start, setStart] = useState(() => r.scheduled_start ? istTime(r.scheduled_start) : '09:00');
  const [end, setEnd] = useState(() => r.scheduled_end ? istTime(r.scheduled_end) : addHours('09:00', r.est_hours || 2));
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(null);
  const [dayBookings, setDayBookings] = useState(null);

  const assignedIds = useMemo(
    () => new Set(links.filter((l) => l.machine_id === r.machine_id).map((l) => l.operator_id)),
    [links, r.machine_id],
  );
  const assigned = operators.filter((o) => assignedIds.has(o.id));
  const others = operators.filter((o) => !assignedIds.has(o.id));

  // Existing bookings on this machine for the chosen day.
  useEffect(() => {
    if (decision !== 'approve' || !date) return;
    let live = true;
    setDayBookings(null);
    listBookings({ from: toISO(date, '00:00'), to: toISO(shiftDate(date, 1), '00:00') })
      .then((rows) => {
        if (!live) return;
        const byId = new Map(requests.map((q) => [q.id, q]));
        setDayBookings(rows
          .filter((b) => b.machine_id === r.machine_id && b.request_id !== r.id)
          .map((b) => ({ ...b, range: parseRange(b.during), req: byId.get(b.request_id) }))
          .filter((b) => b.range)
          .sort((a, b) => a.range.start - b.range.start));
      })
      .catch((e) => live && setDayBookings({ error: e.message }));
    return () => { live = false; };
  }, [decision, date, r.machine_id, r.id, requests]);

  const startISO = date && start ? toISO(date, start) : null;
  const endISO = date && end ? toISO(date, end) : null;
  const clash = Array.isArray(dayBookings) && startISO && endISO && dayBookings.find(
    (b) => b.range.start < new Date(endISO) && b.range.end > new Date(startISO),
  );

  function onStartChange(v) {
    setStart(v);
    if (v && !reschedule) setEnd(addHours(v, r.est_hours || 2));
  }

  async function submit(e) {
    e.preventDefault();
    setErr(null);
    if (decision === 'approve') {
      if (!operatorId) return setErr('Choose an operator for this job.');
      if (!(end > start)) return setErr('The end time must be after the start time.');
    } else if (!note.trim()) {
      return setErr('Add a note so the student knows what to do next.');
    }
    setBusy(true);
    try {
      await reviewRequest(r.id, decision === 'approve'
        ? { decision, note, operatorId, start: startISO, end: endISO }
        : { decision, note });
      const op = operators.find((o) => o.id === operatorId);
      onDone(decision === 'approve'
        ? `${r.ref_code} is scheduled for ${fmtDate(startISO)}, ${fmtTime(startISO)} to ${fmtTime(endISO)} with ${op?.full_name || op?.email || 'the operator'}.`
        : decision === 'changes'
          ? `${r.ref_code} went back to the student with your note.`
          : `${r.ref_code} was rejected. The student can see your note.`);
    } catch (e2) {
      setErr(e2.message);
      setBusy(false);
    }
  }

  const submitLabel = decision === 'approve' ? (reschedule ? 'Save new schedule' : 'Approve and schedule')
    : decision === 'changes' ? 'Ask for changes' : 'Reject request';

  return (
    <Dialog title={`${reschedule ? 'Reschedule' : 'Review'} ${r.ref_code}`} onClose={onClose}>
      <p className="ic-dialog-sub">
        {r.title}, on {r.machine ? `${r.machine.code} ${r.machine.name}` : 'an unknown machine'}.
        {r.est_hours ? ` Student estimates ${r.est_hours} h.` : ''}
        {r.preferred_date ? ` Preferred date ${fmtDate(r.preferred_date)}.` : ''}
      </p>
      <form onSubmit={submit} noValidate>
        <fieldset className="ic-decision">
          <legend>Decision</legend>
          {DECISIONS.map((d) => (
            <label key={d.id}>
              <input type="radio" name="decision" value={d.id} checked={decision === d.id} onChange={() => { setDecision(d.id); setErr(null); }} />
              {d.id === 'approve' && reschedule ? 'Keep and reschedule' : d.label}
            </label>
          ))}
        </fieldset>

        {decision === 'approve' && (
          <>
            <label className="field">
              <span>Operator</span>
              <select value={operatorId} onChange={(e) => setOperatorId(e.target.value)} required>
                <option value="">Choose an operator</option>
                {assigned.length > 0 && (
                  <optgroup label="Assigned to this machine">
                    {assigned.map((o) => <option key={o.id} value={o.id}>{o.full_name || o.email}</option>)}
                  </optgroup>
                )}
                {others.length > 0 && (
                  <optgroup label={assigned.length ? 'Other operators' : 'All operators'}>
                    {others.map((o) => <option key={o.id} value={o.id}>{o.full_name || o.email}</option>)}
                  </optgroup>
                )}
              </select>
              {!operators.length && <small>There are no operators yet. Add one on the Operators tab.</small>}
              {operators.length > 0 && !assigned.length && <small>No operator is assigned to this machine yet, so all operators are listed.</small>}
            </label>
            <div className="ic-slot">
              <label className="field"><span>Date</span>
                <input type="date" value={date} min={reschedule ? undefined : todayISO()} onChange={(e) => setDate(e.target.value)} required />
              </label>
              <label className="field"><span>Start time</span>
                <input type="time" value={start} step="900" onChange={(e) => onStartChange(e.target.value)} required />
              </label>
              <label className="field"><span>End time</span>
                <input type="time" value={end} step="900" onChange={(e) => setEnd(e.target.value)} required />
              </label>
            </div>
            <div className="ic-day" aria-live="polite">
              <h3>Already booked on this machine, {date ? fmtDate(toISO(date, '12:00')) : 'that day'}</h3>
              {dayBookings === null && <p className="ic-muted">Checking bookings</p>}
              {dayBookings?.error && <p className="ic-muted">Could not load bookings: {dayBookings.error}</p>}
              {Array.isArray(dayBookings) && !dayBookings.length && <p className="ic-muted">Nothing booked. The whole day is free.</p>}
              {Array.isArray(dayBookings) && dayBookings.length > 0 && (
                <ul className="ic-booked">
                  {dayBookings.map((b) => (
                    <li key={b.id} className={clash === b ? 'is-clash' : undefined}>
                      <span className="ic-booked-time">{fmtTime(b.range.start)} to {fmtTime(b.range.end)}</span>
                      <span>{b.req ? `${b.req.ref_code} ${b.req.title}` : 'Another job'}</span>
                    </li>
                  ))}
                </ul>
              )}
              {clash && <p className="ic-clash" role="alert">Your slot overlaps a booking already on this machine. Pick another time.</p>}
            </div>
          </>
        )}

        <label className="field">
          <span>{decision === 'approve' ? 'Note for the student and operator (optional)' : 'Note for the student (required)'}</span>
          <textarea value={note} onChange={(e) => setNote(e.target.value)} required={decision !== 'approve'}
            placeholder={decision === 'changes' ? 'For example: Send a dimensioned drawing and change the material to mild steel.'
              : decision === 'reject' ? 'Say why this job cannot be done here.' : ''} />
        </label>

        {err && <Notice kind="error">{err}</Notice>}

        <div className="btn-row">
          <button type="submit" className={`btn btn-sm ${decision === 'reject' ? 'btn-danger' : 'btn-primary'}`} disabled={busy}>
            {busy ? 'Saving' : submitLabel}
          </button>
          <button type="button" className="btn btn-quiet btn-sm" onClick={onClose}>Cancel</button>
        </div>
      </form>
    </Dialog>
  );
}
