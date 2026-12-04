import { useState } from 'react';
import MachinePlate from '../../components/MachinePlate.jsx';
import Notice from '../../components/Notice.jsx';
import {
  addMachine, assignOperator, getMachineShopFacility, setMachineActive, setMachineStatus, unassignOperator,
} from '../../lib/api.js';
import { MACHINE_STATUS } from '../../lib/format.js';

export default function MachinesPanel({ machines, operators, links, reload }) {
  const [msg, setMsg] = useState(null);

  async function run(fn, success) {
    setMsg(null);
    try { await fn(); setMsg({ kind: 'success', text: success }); reload(); return true; }
    catch (e) { setMsg({ kind: 'error', text: e.message }); return false; }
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
          <MachineCard key={`${m.id}:${m.status}:${m.status_note || ""}`} m={m} operators={operators} links={links} run={run} />
        ))}
      </div>
      <AddMachine run={run} />
    </div>
  );
}

function MachineCard({ m, operators, links, run }) {
  const [status, setStatus] = useState(m.status);
  const [note, setNote] = useState(m.status_note || '');
  const [pick, setPick] = useState('');
  const [busy, setBusy] = useState(false);
  const assignedIds = new Set(links.filter((l) => l.machine_id === m.id).map((l) => l.operator_id));
  const assigned = operators.filter((o) => assignedIds.has(o.id));
  const free = operators.filter((o) => !assignedIds.has(o.id));
  const label = `${m.code} ${m.name}`;

  async function act(fn, text) {
    setBusy(true);
    const ok = await run(fn, text);
    setBusy(false);
    return ok;
  }

  return (
    <div className="ic-machine">
      <MachinePlate machine={m} showDescription={false} />
      {m.status_note && <p className="ic-machine-note">{m.status_note}</p>}

      <form className="ic-machine-status" onSubmit={(e) => {
        e.preventDefault();
        act(() => setMachineStatus(m.id, status, note), `${label} is now marked ${MACHINE_STATUS[status].label.toLowerCase()}.`);
      }}>
        <label className="field"><span>Status</span>
          <select value={status} onChange={(e) => setStatus(e.target.value)}>
            {Object.entries(MACHINE_STATUS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
          </select>
        </label>
        <label className="field"><span>Note (optional)</span>
          <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="For example: spindle bearing on order" />
        </label>
        <button className="btn btn-sm" disabled={busy || (status === m.status && note === (m.status_note || ''))}>Update status</button>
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
            onClick={() => act(() => setMachineActive(m.id, false), `${label} is out of service. Students can no longer book it.`)}>
            Take out of service
          </button>
        )}
      </div>
    </div>
  );
}

function AddMachine({ run }) {
  const [busy, setBusy] = useState(false);

  async function onSubmit(e) {
    e.preventDefault();
    const form = e.currentTarget;
    const f = new FormData(form);
    const code = f.get('code').trim().toUpperCase();
    const name = f.get('name').trim();
    setBusy(true);
    const ok = await run(async () => {
      const facility = await getMachineShopFacility();
      await addMachine({
        code, name,
        category: f.get('category').trim() || null,
        description: f.get('description').trim() || null,
        facility_id: facility.id,
      });
    }, `${code} ${name} was added.`);
    setBusy(false);
    if (ok) form.reset();
  }

  return (
    <section className="panel ic-add" aria-labelledby="ic-add-machine">
      <h2 id="ic-add-machine">Add a machine</h2>
      <form onSubmit={onSubmit}>
        <div className="field-row">
          <label className="field"><span>Code</span>
            <input name="code" required maxLength={20} placeholder="L-07" />
            <small>Short code stamped on the nameplate.</small>
          </label>
          <label className="field"><span>Name</span><input name="name" required placeholder="Centre lathe" /></label>
          <label className="field"><span>Category</span><input name="category" placeholder="Turning" /></label>
        </div>
        <label className="field"><span>Description (optional)</span>
          <textarea name="description" rows={3} placeholder="Swing, bed length, what it is good for" />
        </label>
        <button className="btn btn-primary btn-sm" disabled={busy}>{busy ? 'Adding' : 'Add machine'}</button>
      </form>
    </section>
  );
}
