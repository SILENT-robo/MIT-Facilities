import { useState } from 'react';
import Notice from '../../components/Notice.jsx';
import StatusLamp, { toneOf } from '../../components/StatusLamp.jsx';
import { slotLabel, whyNotStart } from '../../components/slots.js';
import { useBookingRules } from '../../hooks/useBookingRules.js';
import { useLiveQuery } from '../../hooks/useLiveQuery.js';
import { useNow } from '../../hooks/useNow.js';
import { countScheduledFrom, listRecentlyFinished, listRequests } from '../../lib/api.js';
import { fmtDate, fmtDateTime, fmtTime, todayISO } from '../../lib/format.js';
import { useReloadOn } from './useReloadOn.js';
import { dayLabel, istDate, shiftDate, toISO } from './time.js';

const RUNNING_OVER_MS = 36e5; // a job may run an hour past its end before it is flagged

/** A slot has gone by without a start, or a job is still running long after its end. */
function isOverdue(r, now) {
  if (!r.scheduled_end) return false;
  const over = now - new Date(r.scheduled_end);
  // Rooms and self-service machines have no operator to start them. They finish on their own.
  if (r.status === 'scheduled') return over >= 0 && Boolean(r.operator_id);
  return r.status === 'in_progress' && over > RUNNING_OVER_MS;
}

/**
 * onReschedule, onNoShow, onComplete and onStop open a dialog. onStart(job) starts it at once.
 * startingId: the job being started, so nothing else is pressed meanwhile.
 */
export default function Schedule({ version, machines, startingId, onReschedule, onNoShow, onStart, onComplete, onStop }) {
  const now = useNow();
  const rules = useBookingRules();
  const today = todayISO();
  const horizon = shiftDate(today, 14);
  const { data, error, reload } = useLiveQuery(async () => {
    const from = toISO(horizon, '00:00');
    const [scheduled, running, later] = await Promise.all([
      listRequests({ statuses: ['scheduled'], slotTo: from }), // no start date: old slots nobody dealt with must show
      listRequests({ statuses: ['in_progress'] }),
      countScheduledFrom(from),
    ]);
    return { jobs: [...running, ...scheduled], later };
  }, ['requests'], [horizon]);
  useReloadOn(version, reload);

  const jobs = [...(data?.jobs || [])].sort((a, b) => new Date(a.scheduled_start || 0) - new Date(b.scheduled_start || 0));
  const overdue = jobs.filter((r) => isOverdue(r, now));
  const days = new Map();
  for (const r of jobs) {
    if (isOverdue(r, now)) continue;
    const key = r.scheduled_start ? istDate(r.scheduled_start) : today;
    if (!days.has(key)) days.set(key, []);
    days.get(key).push(r);
  }
  const later = data?.later || 0;
  const row = (r, late) => (
    <SlotRow key={r.id} r={r} late={late} now={now} rules={rules} machine={machines.find((m) => m.id === r.machine_id)}
      startingId={startingId} act={{ onReschedule, onNoShow, onStart, onComplete, onStop }} />
  );

  return (
    <div>
      <p className="ic-muted ic-lead">
        Scheduled and running jobs for the next 14 days.
        {later > 0 && ` ${later} more ${later === 1 ? 'job is' : 'jobs are'} booked further ahead.`}
      </p>
      {error && <Notice kind="error">{data ? `Could not refresh the schedule just now, so it may be out of date: ${error}` : `Could not load the schedule: ${error}`}</Notice>}
      {!data && !error && <p className="loading">Loading the schedule</p>}

      {data && !jobs.length && (
        <div className="empty">
          <h3>No jobs on the schedule</h3>
          <p>Approve a request on the Requests to review tab to give it a slot.</p>
        </div>
      )}

      {overdue.length > 0 && (
        <section className="ic-day-group" aria-labelledby="ic-overdue">
          <h2 id="ic-overdue" className="is-past">Overdue <span className="count">{overdue.length}</span></h2>
          <p className="ic-muted ic-overdue-note">These slots have ended but the job was never started, or it is still running more than an hour later.</p>
          <ul className="ic-slots">{overdue.map((r) => row(r, true))}</ul>
        </section>
      )}

      {[...days.entries()].map(([day, list]) => (
        <section key={day} className="ic-day-group" aria-labelledby={`ic-day-${day}`}>
          <h2 id={`ic-day-${day}`}>{dayLabel(day, today)}</h2>
          <ul className="ic-slots">{list.map((r) => row(r, false))}</ul>
        </section>
      ))}

      <Finished />
    </div>
  );
}

function SlotRow({ r, late, now, rules, machine, startingId, act }) {
  const start = r.scheduled_start ? new Date(r.scheduled_start) : null;
  const noShowFrom = start && new Date(start.getTime() + rules.no_show_grace_minutes * 6e4);
  const scheduled = r.status === 'scheduled';
  const running = r.status === 'in_progress';
  // Bookings without an operator are not started or stopped by anyone.
  const cannotStart = scheduled && r.operator_id ? whyNotStart(start, machine, now, rules.early_start_minutes, 'Mark it available on the Machines tab first.') : null;
  const canStart = scheduled && r.operator_id && !cannotStart;
  const busy = Boolean(startingId);
  const operator = r.operator?.full_name || r.operator?.email;
  const sameDay = start && istDate(r.scheduled_start) === istDate(r.scheduled_end);
  let note = null;
  if (late) note = scheduled ? 'Not started. Start it now, give it a new slot, or mark a no-show.' : `Still running. Check with ${operator || 'the operator'}, then complete or stop it.`;
  else if (scheduled && r.operator_id && start && start <= now && cannotStart) note = cannotStart;
  else if (scheduled && !r.operator_id && now >= new Date(r.scheduled_end)) note = 'Ended. It is marked complete by itself after a day.';
  else if (scheduled && start && start <= now && now < noShowFrom) note = `Can be marked as a no-show from ${fmtTime(noShowFrom)}.`;
  return (
    <li className={`ic-slot-row ${late ? 'tone-stop' : toneOf(r.status)}`}>
      <span className="ic-slot-time">
        {!start ? 'No slot' : late || !sameDay ? slotLabel(r.scheduled_start, r.scheduled_end) : `${fmtTime(r.scheduled_start)} to ${fmtTime(r.scheduled_end)}`}
      </span>
      <span className="ic-slot-machine">
        <strong>{r.machine?.code}</strong> {r.machine?.name}
      </span>
      <span className="ic-slot-job">
        <span className="job-ref">{r.ref_code}</span> {r.title}
        <span className="ic-muted ic-slot-people">
          Student {r.student?.full_name || r.student?.email || 'unknown'}, {operator ? `operator ${operator}` : 'no operator'}
        </span>
        {note && <span className={`ic-slot-people${late ? ' ic-late-note' : ' ic-muted'}`}>{note}</span>}
      </span>
      <StatusLamp status={r.status} />
      <span className="ic-slot-act">
        {canStart && (
          <button type="button" className="btn btn-sm" onClick={() => act.onStart(r)} disabled={busy} aria-label={`Start ${r.ref_code}`}>{startingId === r.id ? 'Starting' : 'Start'}</button>
        )}
        {running && <button type="button" className="btn btn-sm" onClick={() => act.onComplete(r)} disabled={busy} aria-label={`Complete ${r.ref_code}`}>Complete</button>}
        {running && <button type="button" className="btn btn-sm btn-danger" onClick={() => act.onStop(r)} disabled={busy} aria-label={`Stop ${r.ref_code}`}>Stop</button>}
        {scheduled && <button type="button" className="btn btn-sm" disabled={busy} onClick={() => act.onReschedule(r)} aria-label={`Reschedule ${r.ref_code}`}>Reschedule</button>}
        {scheduled && noShowFrom && now >= noShowFrom && (
          <button type="button" className="btn btn-sm btn-danger" disabled={busy} onClick={() => act.onNoShow(r)} aria-label={`Mark ${r.ref_code} as a no-show`}>No-show</button>
        )}
      </span>
    </li>
  );
}

/** Loaded only when opened. */
function Finished() {
  const [open, setOpen] = useState(false);
  return (
    <details className="ic-finished" onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary>Recently finished</summary>
      {open && <FinishedTable />}
    </details>
  );
}

function FinishedTable() {
  const { data, error } = useLiveQuery(() => listRecentlyFinished({ limit: 20 }), ['requests']);
  if (!data) return error ? <Notice kind="error">{`Could not load the finished jobs: ${error}`}</Notice> : <p className="loading">Loading</p>;
  if (!data.length) return <p className="ic-muted">Nothing has finished yet.</p>;
  return (
    <div className="table-wrap">
      <table className="data-table">
        <thead>
          <tr><th scope="col">Job</th><th scope="col">Machine or room</th><th scope="col">Student</th><th scope="col">Outcome</th><th scope="col">Updated</th></tr>
        </thead>
        <tbody>
          {data.map((r) => (
            <tr key={r.id}>
              <td><span className="job-ref">{r.ref_code}</span> {r.title}</td>
              <td>{r.machine?.code}</td>
              <td>{r.student?.full_name || r.student?.email}</td>
              <td><StatusLamp status={r.status} /></td>
              <td>{r.completed_at ? fmtDateTime(r.completed_at) : fmtDate(r.updated_at)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
