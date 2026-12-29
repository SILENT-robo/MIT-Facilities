import { useState } from 'react';
import BackByFields from '../../components/BackByFields.jsx';
import ConfirmDialog from '../../components/ConfirmDialog.jsx';
import MachinePlate from '../../components/MachinePlate.jsx';
import Notice from '../../components/Notice.jsx';
import {
  addMachine, assignOperator, listRequests, setMachineActive, setMachineNeedsOperator, setMachineStatus, unassignOperator,
} from '../../lib/api.js';
import { useLiveQuery } from '../../hooks/useLiveQuery.js';
import { MACHINE_STATUS } from '../../lib/format.js';
import { backByISO, backByParts, placeNoun } from '../../components/slots.js';

// "In use" is not a choice: it follows the jobs.
const CHOICES = ['available', 'maintenance', 'out_of_service'];
const jobs = (n) => `${n} booked ${n === 1 ? 'job' : 'jobs'}`;

export default function MachinesPanel({ machines, facilities, operators, links, reload }) {
  const [msg, setMsg] = useState(null);
  // Only used to say how many jobs a change would send back.
  const booked = useLiveQuery(() => listRequests({ statuses: ['scheduled'] }), ['requests']);

  // Throws on failure, so the error can be shown next to the button that was pressed.
  async function run(fn, success) {
    setMsg(null);
    const result = await fn();
    setMsg({ kind: 'success', text: typeof success === 'function' ? success(result) : success });
    await Promise.all([reload(), booked.reload()]);
  }

  return (
    <div>
      {msg && <Notice kind={msg.kind} onDismiss={() => setMsg(null)}>{msg.text}</Notice>}
      {!machines.length && (
        <div className="empty">
          <h3>Nothing to book yet</h3>
          <p>Add the first machine or room with the form below. Students can book it once it is listed.</p>
        </div>
      )}
      <div className="ic-machine-grid">
        {machines.map((m) => (
          <MachineCard key={`${m.id}:${m.status}:${m.status_note || ''}:${m.down_until || ''}`} m={m} showFacility={facilities.length > 1}
            booked={booked.data && booked.data.filter((r) => r.machine_id === m.id)}
            operators={operators} links={links} run={run} />
        ))}
      </div>
      {facilities.length > 0 && <AddMachine run={run} facilities={facilities} />}
    </div>
  );
}

function MachineCard({ m, showFacility, booked, operators, links, run }) {
  const current = CHOICES.includes(m.status) ? m.status : 'available';
  const [status, setStatus] = useState(current);
  const [backBy, setBackBy] = useState(() => backByParts(m.down_until));
  const [err, setErr] = useState(null);
  const [confirming, setConfirming] = useState(false);
  const [note, setNote] = useState(m.status_note || '');
  const [pick, setPick] = useState('');
  const [busy, setBusy] = useState(false);
  const assignedIds = new Set(links.filter((l) => l.machine_id === m.id).map((l) => l.operator_id));
  const assigned = operators.filter((o) => assignedIds.has(o.id));
  const free = operators.filter((o) => !assignedIds.has(o.id));
  const label = `${m.code} ${m.name}`;
  const noun = placeNoun(m);

  const goingDown = status !== 'available';
  const before = backByParts(m.down_until);
  const unchanged = status === current && note === (m.status_note || '')
    && (!goingDown || (backBy.date === before.date && backBy.time === before.time));

  async function act(fn, text) {
    setBusy(true); setErr(null);
    try { await run(fn, text); return true; }
    catch (e) { setErr(e.message); return false; }
    finally { setBusy(false); }
  }

  function updateStatus(e) {
    e.preventDefault();
    let until = null;
    if (goingDown) {
      try { until = backByISO(backBy); } catch (problem) { setErr(problem.message); return; }
    }
    act(() => setMachineStatus(m.id, status, note, until),
      (row) => `${label} is now marked ${MACHINE_STATUS[row?.status || status].label.toLowerCase()}.`);
  }

  // How many booked jobs the database will send back if this is saved as typed.
  let until = null;
  try { until = backByISO(backBy); } catch { /* the form says so when it is saved */ }
  const affected = (booked || []).filter((r) => !until || new Date(r.scheduled_start) < new Date(until)).length;
  const effect = !booked ? 'Booked jobs in that time go back to the review list for a new slot.' : !affected ? `No booked jobs ${until ? 'before then ' : ''}are affected.`
    : `${jobs(affected)}${until ? ' before then' : ''} will go back to the review list for a new slot.${until ? '' : ' Add a time to keep the jobs booked after it.'}`;

  return (
    <div className="ic-machine">
      <MachinePlate machine={m} showDescription={false} />
      {showFacility && <p className="ic-machine-note">{m.facility?.name}{m.facility?.active === false ? ', closed to students' : ''}</p>}
      {m.status_note && <p className="ic-machine-note">{m.status_note}</p>}

      {err && <Notice kind="error" onDismiss={() => setErr(null)}>{err}</Notice>}

      <form className="ic-machine-status" onSubmit={updateStatus}>
        <label className="field"><span>Status</span>
          <select value={status} onChange={(e) => setStatus(e.target.value)}>
            {CHOICES.map((k) => <option key={k} value={k}>{MACHINE_STATUS[k].label}</option>)}
          </select>
        </label>
        <label className="field"><span>Note (optional)</span>
          <input value={note} maxLength={300} onChange={(e) => setNote(e.target.value)} placeholder="For example: spindle bearing on order" />
        </label>
        {goingDown && <BackByFields value={backBy} onChange={setBackBy}>{effect}</BackByFields>}
        <button className="btn btn-sm" disabled={busy || unchanged}>{busy ? 'Saving' : 'Update status'}</button>
      </form>

      <div className="ic-machine-ops">
        <label className="field-check ic-switch">
          <input type="checkbox" role="switch" checked={m.needs_operator !== false} disabled={busy}
            onChange={(e) => {
              const needs = e.target.checked;
              act(() => setMachineNeedsOperator(m.id, needs), needs ? `${label} now needs an operator for every booking.` : `${label} can now be booked without an operator.`);
            }} />
          <span>Needs an operator. {m.needs_operator === false ? `Bookings of this ${noun} are made without one and finish on their own.` : 'Every booking gets one, who starts and finishes the job.'}</span>
        </label>
        <h4>Operators</h4>
        {assigned.length ? (
          <ul>
            {assigned.map((o) => (
              <li key={o.id}>
                <span>{o.full_name || o.email}</span>
                <button type="button" className="btn btn-quiet btn-sm" disabled={busy}
                  aria-label={`Unassign ${o.full_name || o.email} from ${label}`}
                  onClick={() => act(() => unassignOperator(m.id, o.id), `${o.full_name || o.email} no longer runs ${label}.`)}>
                  Unassign
                </button>
              </li>
            ))}
          </ul>
        ) : <p className="ic-muted">No operator assigned.</p>}
        {free.length > 0 && (
          <form className="ic-inline" onSubmit={async (e) => {
            e.preventDefault();
            if (!pick) return;
            const o = operators.find((x) => x.id === pick);
            if (await act(() => assignOperator(m.id, pick), `${o?.full_name || o?.email} now runs ${label}.`)) setPick('');
          }}>
            <label className="field"><span>Assign an operator</span>
              <select value={pick} onChange={(e) => setPick(e.target.value)}>
                <option value="">Choose an operator</option>
                {free.map((o) => <option key={o.id} value={o.id}>{o.full_name || o.email}</option>)}
              </select>
            </label>
            <button className="btn btn-sm" disabled={busy || !pick}>Assign</button>
          </form>
        )}
      </div>

      <div className="ic-machine-foot">
        {m.active === false ? (
          <button type="button" className="btn btn-sm" disabled={busy}
            onClick={() => act(() => setMachineActive(m.id, true), `${label} is back in service and bookable.`)}>
            Return to service
          </button>
        ) : (
          <button type="button" className="btn btn-danger btn-sm" disabled={busy}
            onClick={() => { setErr(null); setConfirming(true); }}>
            Take out of service
          </button>
        )}
      </div>

      {confirming && (
        <ConfirmDialog title={`Take ${label} out of service?`} confirmFirst size="sm" confirmLabel="Take out of service" problem={(x) => x}
          onClose={() => setConfirming(false)}
          onConfirm={async () => {
            await run(() => setMachineActive(m.id, false), `${label} is out of service. Students can no longer request it.`);
            setConfirming(false);
          }}>
          <p>Students will no longer be able to request this {noun}, and nobody can be scheduled {noun === 'room' ? 'in' : 'on'} it until you return it to service.</p>
          <p>
            {!booked ? 'Any booked jobs lose their slots and go back to the review list. The students are told.' : booked.length
              ? `${jobs(booked.length)} will lose ${booked.length === 1 ? 'its slot and go' : 'their slots and go'} back to the review list. The students are told.`
              : 'It has no booked jobs, so no one loses a slot.'}
          </p>
        </ConfirmDialog>
      )}
    </div>
  );
}

function AddMachine({ run, facilities }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(null);
  const [facilityId, setFacilityId] = useState(facilities[0].id);
  const facility = facilities.find((f) => f.id === facilityId) || facilities[0];
  const room = facility.kind === 'room';
  const noun = room ? 'room' : 'machine';
  const [needs, setNeeds] = useState(null); // null: not touched, so rooms start without an operator
  const needsOperator = needs ?? !room;

  async function onSubmit(e) {
    e.preventDefault();
    const form = e.currentTarget;
    const f = new FormData(form);
    const code = f.get('code').trim().toUpperCase();
    const name = f.get('name').trim();
    if (!code || !name) { setErr('Fill in both the code and the name.'); return; }
    setBusy(true); setErr(null);
    let switchProblem = null;
    try {
      await run(async () => {
        const row = await addMachine({
          code, name,
          category: f.get('category').trim() || null,
          description: f.get('description').trim() || null,
          facility_id: facility.id,
        });
        if (needsOperator) return;
        // The new one is saved already, so a failure here must not look as if nothing was added.
        try { await setMachineNeedsOperator(row.id, false); } catch (e2) { switchProblem = e2.message; }
      }, `${code} ${name} was added to ${facility.name}.${facility.active === false ? ' That facility is still closed to students.' : ''}`);
      form.reset(); setNeeds(null);
      if (switchProblem) setErr(`${code} was added, but it still needs an operator: ${switchProblem} Use the switch on its card.`);
    } catch (e2) { setErr(e2.message); }
    finally { setBusy(false); }
  }

  return (
    <section className="panel ic-add" aria-labelledby="ic-add-machine">
      <h2 id="ic-add-machine">Add a {noun}</h2>
      <Notice kind="error">{err}</Notice>
      <form onSubmit={onSubmit}>
        {facilities.length > 1 && (
          <label className="field"><span>Facility</span>
            <select value={facility.id} onChange={(e) => { setFacilityId(e.target.value); setNeeds(null); }}>
              {facilities.map((f) => <option key={f.id} value={f.id}>{f.name}{f.active === false ? ' (closed to students)' : ''}</option>)}
            </select>
          </label>
        )}
        <div className="field-row">
          <label className="field"><span>Code</span>
            <input name="code" required maxLength={20} placeholder={room ? 'HALL-2' : 'L-07'} />
            <small>{room ? 'Short code for the room.' : 'Short code stamped on the nameplate.'}</small>
          </label>
          <label className="field"><span>Name</span><input name="name" required maxLength={120} placeholder={room ? 'Seminar hall 2' : 'Centre lathe'} /></label>
          <label className="field"><span>Category</span><input name="category" maxLength={80} placeholder={room ? 'Seminar halls' : 'Turning'} /></label>
        </div>
        <label className="field"><span>Description (optional)</span>
          <textarea name="description" rows={3} maxLength={1000} placeholder={room ? 'Seats, projector, sound system' : 'Swing, bed length, what it is good for'} />
        </label>
        <label className="field-check">
          <input type="checkbox" checked={needsOperator} onChange={(e) => setNeeds(e.target.checked)} />
          <span>Needs an operator for every booking</span>
        </label>
        <button className="btn btn-primary btn-sm" disabled={busy}>{busy ? 'Adding' : `Add ${noun}`}</button>
      </form>
    </section>
  );
}
