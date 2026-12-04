import { useCallback, useState } from 'react';
import Dialog from '../../components/Dialog.jsx';
import Notice from '../../components/Notice.jsx';
import { setStaffRole } from '../../lib/api.js';

export default function StaffPanel({ me, machines, operators, links, reload }) {
  const [msg, setMsg] = useState(null);
  const [busy, setBusy] = useState(false);
  const [removing, setRemoving] = useState(null);
  const closeConfirm = useCallback(() => setRemoving(null), []);

  const machinesOf = (id) => links
    .filter((l) => l.operator_id === id)
    .map((l) => machines.find((m) => m.id === l.machine_id))
    .filter(Boolean);

  async function onAdd(e) {
    e.preventDefault();
    const form = e.currentTarget;
    const email = new FormData(form).get('email').trim();
    setBusy(true); setMsg(null);
    try {
      const p = await setStaffRole(email, 'operator');
      setMsg({ kind: 'success', text: `${p?.full_name || email} is now a machine operator. Assign them to machines on the Machines tab.` });
      form.reset();
      reload();
    } catch (err) { setMsg({ kind: 'error', text: err.message }); }
    finally { setBusy(false); }
  }

  async function onRemove() {
    const o = removing;
    setBusy(true); setMsg(null);
    try {
      await setStaffRole(o.email, 'student');
      setMsg({ kind: 'success', text: `${o.full_name || o.email} is no longer an operator and was unassigned from all machines.` });
      setRemoving(null);
      reload();
    } catch (err) { setMsg({ kind: 'error', text: err.message }); setRemoving(null); }
    finally { setBusy(false); }
  }

  return (
    <div className="ic-staff">
      {msg && <Notice kind={msg.kind} onDismiss={() => setMsg(null)}>{msg.text}</Notice>}

      <section aria-labelledby="ic-ops-list">
        <h2 id="ic-ops-list" className="ic-h">Machine operators</h2>
        {!operators.length ? (
          <div className="empty">
            <h3>No operators yet</h3>
            <p>Add an operator by email with the form on this tab. They can then be assigned to machines and given jobs.</p>
          </div>
        ) : (
          <div className="table-wrap">
            <table className="data-table">
              <thead><tr><th scope="col">Name</th><th scope="col">Email</th><th scope="col">Machines</th><th scope="col"><span className="sr-only">Actions</span></th></tr></thead>
              <tbody>
                {operators.map((o) => {
                  const ms = machinesOf(o.id);
                  return (
                    <tr key={o.id}>
                      <td>{o.full_name || 'Name not given'}</td>
                      <td><a href={`mailto:${o.email}`}>{o.email}</a></td>
                      <td>{ms.length ? ms.map((m) => `${m.code} ${m.name}`).join(', ') : <span className="ic-muted">None yet</span>}</td>
                      <td className="ic-cell-act">
                        {o.id !== me.id && (
                          <button type="button" className="btn btn-quiet btn-sm" onClick={() => setRemoving(o)}>Remove operator role</button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="panel ic-add" aria-labelledby="ic-add-op">
        <h2 id="ic-add-op">Add an operator by email</h2>
        <p className="ic-muted">The person must first create an account on the student page with this email. Adding them here turns that account into an operator account.</p>
        <form onSubmit={onAdd} className="ic-inline">
          <label className="field"><span>Email</span>
            <input name="email" type="email" required autoComplete="off" placeholder="name@manipal.edu" />
          </label>
          <button className="btn btn-primary btn-sm" disabled={busy}>{busy ? 'Adding' : 'Add operator'}</button>
        </form>
      </section>

      {removing && (
        <Dialog title="Remove operator role" onClose={closeConfirm}>
          <p>
            {removing.full_name || removing.email} will go back to a student account and be unassigned from every machine.
            Jobs already scheduled with them keep their operator until you reschedule them.
          </p>
          <div className="btn-row">
            <button type="button" className="btn btn-danger btn-sm" onClick={onRemove} disabled={busy}>
              {busy ? 'Removing' : 'Remove operator role'}
            </button>
            <button type="button" className="btn btn-quiet btn-sm" onClick={closeConfirm}>Cancel</button>
          </div>
        </Dialog>
      )}
    </div>
  );
}
