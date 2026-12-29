import { useEffect, useMemo, useState } from 'react';
import Dialog from '../../components/Dialog.jsx';
import Notice from '../../components/Notice.jsx';
import { listBookings, reviewRequest } from '../../lib/api.js';
import { fmtDate, fmtDateTime, fmtTime, parseRange, todayISO } from '../../lib/format.js';
import { CLOSE_HOUR, OPEN_HOUR, isClosed } from '../../lib/availability.js';
import { isDown, slotLabel } from '../../components/slots.js';
import { addHours, istDate, istTime, shiftDate, toISO } from './time.js';

const DECISIONS = [
  { id: 'approve', label: 'Approve and schedule' },
  { id: 'changes', label: 'Ask for changes' },
  { id: 'reject', label: 'Reject' },
];

const daysApart = (a, b) => Math.round((new Date(`${b}T12:00:00Z`) - new Date(`${a}T12:00:00Z`)) / 864e5);
const sameDay = (a, b) => istDate(a) === istDate(b);

export default function ReviewDialog({ request: r, reschedule, requests, machines, operators, links, onClose, onDone }) {
  const [decision, setDecision] = useState('approve');
  const [operatorId, setOperatorId] = useState(() => {
    if (r.operator_id && operators.some((o) => o.id === r.operator_id)) return r.operator_id;
    const assigned = links.filter((l) => l.machine_id === r.machine_id).map((l) => l.operator_id);
    return operators.find((o) => assigned.includes(o.id))?.id || '';
  });
  const today = todayISO();
  const [date, setDate] = useState(() => r.scheduled_start ? (istDate(r.scheduled_start) >= today ? istDate(r.scheduled_start) : today)
    : (r.preferred_date && r.preferred_date >= today ? r.preferred_date : today));
  const [start, setStart] = useState(() => r.scheduled_start ? istTime(r.scheduled_start) : '09:00');
  const [end, setEnd] = useState(() => r.scheduled_end ? istTime(r.scheduled_end) : addHours('09:00', r.est_hours || 2));
  // A job already booked past midnight opens with its end date showing.
  const overnight = Boolean(r.scheduled_start && r.scheduled_end && !sameDay(r.scheduled_start, r.scheduled_end));
  const [override, setOverride] = useState(overnight);
  const [endDate, setEndDate] = useState(() => (overnight
    ? shiftDate(date, daysApart(istDate(r.scheduled_start), istDate(r.scheduled_end))) : date));
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(null);
  const [loaded, setLoaded] = useState(null); // { key, list } or { key, error }

  const assignedIds = useMemo(
    () => new Set(links.filter((l) => l.machine_id === r.machine_id).map((l) => l.operator_id)),
    [links, r.machine_id],
  );
  const assigned = operators.filter((o) => assignedIds.has(o.id));
  const others = operators.filter((o) => !assignedIds.has(o.id));

  // Existing bookings on this machine for the chosen days.
  const lastDay = endDate > date ? endDate : date;
  const dayKey = `${date}/${lastDay}`;
  useEffect(() => {
    if (decision !== 'approve' || !date) return;
    let live = true;
    listBookings({ from: toISO(date, '00:00'), to: toISO(shiftDate(lastDay, 1), '00:00') })
      .then((rows) => {
        if (!live) return;
        const byId = new Map(requests.map((q) => [q.id, q]));
        setLoaded({ key: dayKey, list: rows
          .filter((b) => b.machine_id === r.machine_id && b.request_id !== r.id)
          .map((b) => ({ ...b, range: parseRange(b.during), req: byId.get(b.request_id) }))
          .filter((b) => b.range)
          .sort((a, b) => a.range.start - b.range.start) });
      })
      .catch((e) => live && setLoaded({ key: dayKey, error: e.message }));
    return () => { live = false; };
  }, [decision, date, lastDay, dayKey, r.machine_id, r.id, requests]);
  const dayBookings = loaded?.key === dayKey ? loaded : null; // null while loading

  const startISO = date && start ? toISO(date, start) : null;
  const endISO = endDate && end ? toISO(endDate, end) : null;
  const overlaps = (from, to) => startISO && endISO && new Date(from) < new Date(endISO) && new Date(to) > new Date(startISO);
  const clash = dayBookings?.list?.find((b) => overlaps(b.range.start, b.range.end));
  const operatorClash = operatorId && requests.find((q) => q.id !== r.id && q.operator_id === operatorId
    && ['scheduled', 'in_progress'].includes(q.status) && q.scheduled_start && overlaps(q.scheduled_start, q.scheduled_end));
  const operator = operators.find((o) => o.id === operatorId);
  const operatorName = operator?.full_name || operator?.email || 'the operator';

  // Whether the machine can take this slot at all. The database refuses the same cases.
  const machine = machines.find((m) => m.id === r.machine_id);
  const hidden = machine?.active === false;
  const down = isDown(machine);
  const backBy = down ? machine.down_until : null;
  const blocked = hidden || (down && !backBy);
  const beforeBack = !blocked && backBy && startISO && new Date(startISO) < new Date(backBy);

  const outsideHours = startISO && endISO && (endDate !== date || isClosed(date)
    || start < `${String(OPEN_HOUR).padStart(2, '0')}:00` || end > `${CLOSE_HOUR}:00`);

  function onDateChange(v) {
    // Keep a job that runs past midnight the same number of days long.
    const days = override ? daysApart(date, endDate) : 0;
    if (v) setEndDate(days > 0 ? shiftDate(v, days) : v);
    setDate(v);
  }
  function onOverrideChange(on) {
    setOverride(on);
    if (!on) setEndDate(date);
  }

  function onStartChange(v) {
    setStart(v);
    if (v && !reschedule && endDate === date) setEnd(addHours(v, r.est_hours || 2));
  }

  async function submit(e) {
    e.preventDefault();
    setErr(null);
    if (decision === 'approve') {
      if (!operatorId) return setErr('Choose an operator for this job.');
      if (!startISO || !endISO) return setErr('Fill in the date, start time and end time.');
      if (!(new Date(endISO) > new Date(startISO))) {
        return setErr(override ? 'The end must be after the start. For a job that runs past midnight, choose a later end date.'
          : 'The end time must be after the start time. For a job that runs past midnight, tick "Allow outside normal limits" and choose an end date.');
      }
      if (new Date(startISO) < Date.now() - 5 * 6e4) return setErr('That start time has already passed. Choose a later one.');
      if (beforeBack) return setErr(`This machine is down until ${fmtDateTime(backBy)}. Choose a time after that.`);
    } else if (!note.trim()) {
      return setErr('Add a note so the student knows what to do next.');
    }
    setBusy(true);
    try {
      await reviewRequest(r.id, decision === 'approve'
        ? { decision, note, operatorId, start: startISO, end: endISO, override, seenUpdatedAt: r.updated_at }
        : { decision, note, seenUpdatedAt: r.updated_at });
      onDone(decision === 'approve'
        ? `${r.ref_code} is scheduled for ${slotLabel(startISO, endISO)} with ${operatorName}.`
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
    <Dialog title={`${reschedule ? 'Reschedule' : 'Review'} ${r.ref_code}`} onClose={() => !busy && onClose()}>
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
            {hidden && <Notice kind="info">This machine has been taken out of service, so it cannot be booked. Return it to service on the Machines tab, or ask for changes or reject the request.</Notice>}
            {!hidden && down && (
              <Notice kind="info">
                {backBy
                  ? `This machine is down and should be back by ${fmtDateTime(backBy)}. Choose a time after that.`
                  : 'This machine is down with no back-by time, so it cannot be booked. Mark it available or add a back-by time on the Machines tab first.'}
              </Notice>
            )}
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
                <input type="date" value={date} min={today} onChange={(e) => onDateChange(e.target.value)} required />
              </label>
              <label className="field"><span>Start time</span>
                <input type="time" value={start} step="900" onChange={(e) => onStartChange(e.target.value)} required />
              </label>
              <label className="field"><span>End time</span>
                <input type="time" value={end} step="900" onChange={(e) => setEnd(e.target.value)} required />
              </label>
              {override && (
                <label className="field"><span>End date</span>
                  <input type="date" value={endDate} min={date || today} onChange={(e) => setEndDate(e.target.value)} required />
                </label>
              )}
            </div>
            <label className="field-check">
              <input type="checkbox" checked={override} onChange={(e) => onOverrideChange(e.target.checked)} />
              <span>Allow outside normal limits. Tick this for a slot outside workshop hours, on a closed day, or running past midnight.</span>
            </label>
            {outsideHours && !override && (
              <Notice kind="info">This slot looks to be outside workshop hours. Tick the box above if you mean it.</Notice>
            )}
            {beforeBack && <p className="ic-clash" role="alert">The machine is not due back until {fmtDateTime(backBy)}.</p>}
            {operatorClash && (
              <p className="ic-clash ic-clash-op" role="alert">
                {operatorName} already has {operatorClash.ref_code} at that time ({slotLabel(operatorClash.scheduled_start, operatorClash.scheduled_end)}). Choose another operator or time.
              </p>
            )}
            <div className="ic-day" aria-live="polite">
              <h3>Already booked on this machine, {date ? fmtDate(toISO(date, '12:00')) : 'that day'}{date && lastDay !== date ? ` to ${fmtDate(toISO(lastDay, '12:00'))}` : ''}</h3>
              {date && !dayBookings && <p className="ic-muted">Checking bookings</p>}
              {dayBookings?.error && <p className="ic-muted">Could not load bookings: {dayBookings.error}</p>}
              {dayBookings?.list?.length === 0 && <p className="ic-muted">Nothing else booked.</p>}
              {dayBookings?.list?.length > 0 && (
                <ul className="ic-booked">
                  {dayBookings.list.map((b) => (
                    <li key={b.id} className={clash === b ? 'is-clash' : undefined}>
                      <span className="ic-booked-time">{sameDay(b.range.start, b.range.end) ? `${fmtTime(b.range.start)} to ${fmtTime(b.range.end)}` : slotLabel(b.range.start, b.range.end)}</span>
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
          <textarea value={note} maxLength={2000} onChange={(e) => setNote(e.target.value)} required={decision !== 'approve'}
            placeholder={decision === 'changes' ? 'For example: Send a dimensioned drawing and change the material to mild steel.'
              : decision === 'reject' ? 'Say why this job cannot be done here.' : ''} />
        </label>

        {err && <Notice kind="error">{err}</Notice>}

        <div className="btn-row">
          <button type="submit" className={`btn btn-sm ${decision === 'reject' ? 'btn-danger' : 'btn-primary'}`} disabled={busy || (decision === 'approve' && blocked)}>
            {busy ? 'Saving' : submitLabel}
          </button>
          <button type="button" className="btn btn-quiet btn-sm" onClick={onClose} disabled={busy}>Cancel</button>
        </div>
      </form>
    </Dialog>
  );
}
