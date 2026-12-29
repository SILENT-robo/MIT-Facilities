import { useState } from 'react';
import BackByFields from '../../components/BackByFields.jsx';
import Dialog from '../../components/Dialog.jsx';
import MachinePlate from '../../components/MachinePlate.jsx';
import Notice from '../../components/Notice.jsx';
import {
  addMachine, assignOperator, listRequests, setMachineActive, setMachineStatus, unassignOperator,
} from '../../lib/api.js';
import { useLiveQuery } from '../../hooks/useLiveQuery.js';
import { MACHINE_STATUS } from '../../lib/format.js';
import { backByISO, backByParts } from '../../components/slots.js';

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
          <h3>No machines yet</h3>
          <p>Add the first machine with the form below. Students can book it once it is listed.</p>
        </div>
      )}
      <div className="ic-machine-grid">
        {machines.map((m) => (
          <MachineCard key={`${m.id}:${m.status}:${m.status_note || ''}:${m.down_until || ''}`} m={m}
            booked={booked.data && booked.data.filter((r) => r.machine_id === m.id)}
            operators={operators} links={links} run={run} />
        ))}
      </div>
      {facilities.length > 0 && <AddMachine run={run} facilities={facilities} />}
    </div>
  );
}

function MachineCard({ m, booked, operators, links, run }) {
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
      {m.status_note && <p className="ic-machine-note">{m.status_note}</p>}

      {err && !confirming && <Notice kind="error" onDismiss={() => setErr(null)}>{err}</Notice>}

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
        <Dialog title={`Take ${label} out of service?`} onClose={() => { if (!busy) { setConfirming(false); setErr(null); } }}>
          <p>Students will no longer be able to request it, and nobody can be scheduled on it until you return it to service.</p>
          <p>
            {!booked ? 'Any booked jobs lose their slots and go back to the review list. The students are told.' : booked.length
              ? `${jobs(booked.length)} will lose ${booked.length === 1 ? 'its slot and go' : 'their slots and go'} back to the review list. The students are told.`
              : 'It has no booked jobs, so no one loses a slot.'}
          </p>
          <Notice kind="error">{err}</Notice>
          <div className="btn-row">
            <button type="button" className="btn btn-danger btn-sm" disabled={busy}
              onClick={async () => {
                if (await act(() => setMachineActive(m.id, false), `${label} is out of service. Students can no longer request it.`)) setConfirming(false);
              }}>
              {busy ? 'Saving' : 'Take out of service'}
            </button>
            <button type="button" className="btn btn-quiet btn-sm" disabled={busy} onClick={() => { setConfirming(false); setErr(null); }}>Cancel</button>
          </div>
        </Dialog>
      )}
    </div>
  );
}

function AddMachine({ run, facilities }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(null);

  async function onSubmit(e) {
    e.preventDefault();
    const form = e.currentTarget;
    const f = new FormData(form);
    const code = f.get('code').trim().toUpperCase();
    const name = f.get('name').trim();
    setBusy(true); setErr(null);
    try {
      await run(async () => {
        await addMachine({
          code, name,
          category: f.get('category').trim() || null,
          description: f.get('description').trim() || null,
          facility_id: f.get('facility') || facilities[0].id,
        });
      }, `${code} ${name} was added.`);
      form.reset();
    } catch (e2) { setErr(e2.message); }
    finally { setBusy(false); }
  }

  return (
    <section className="panel ic-add" aria-labelledby="ic-add-machine">
      <h2 id="ic-add-machine">Add a machine</h2>
      <Notice kind="error">{err}</Notice>
      <form onSubmit={onSubmit}>
        {facilities.length > 1 && (
          <label className="field"><span>Facility</span>
            <select name="facility" defaultValue={facilities[0].id}>
              {facilities.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
            </select>
          </label>
        )}
        <div className="field-row">
          <label className="field"><span>Code</span>
            <input name="code" required maxLength={20} placeholder="L-07" />
            <small>Short code stamped on the nameplate.</small>
          </label>
          <label className="field"><span>Name</span><input name="name" required maxLength={120} placeholder="Centre lathe" /></label>
          <label className="field"><span>Category</span><input name="category" maxLength={80} placeholder="Turning" /></label>
        </div>
        <label className="field"><span>Description (optional)</span>
          <textarea name="description" rows={3} maxLength={1000} placeholder="Swing, bed length, what it is good for" />
        </label>
        <button className="btn btn-primary btn-sm" disabled={busy}>{busy ? 'Adding' : 'Add machine'}</button>
      </form>
    </section>
  );
}
