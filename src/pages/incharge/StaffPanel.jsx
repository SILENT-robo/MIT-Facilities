import { useCallback, useState } from 'react';
import Dialog from '../../components/Dialog.jsx';
import Notice from '../../components/Notice.jsx';
import { setStaffRole } from '../../lib/api.js';

export default function StaffPanel({ me, faculty = [], machines, operators, links, reload }) {
  const [msg, setMsg] = useState(null);
  const [busy, setBusy] = useState(false);
  const [removing, setRemoving] = useState(null);
  const closeConfirm = useCallback(() => setRemoving(null), []);

  const machinesOf = (id) => links
    .filter((l) => l.operator_id === id)
    .map((l) => machines.find((m) => m.id === l.machine_id))
    .filter(Boolean);

  async function onAdd(e, role = 'operator') {
    e.preventDefault();
    const form = e.currentTarget;
    const email = new FormData(form).get('email').trim();
    setBusy(true); setMsg(null);
    try {
      const p = await setStaffRole(email, role);
      setMsg({ kind: 'success', text: role === 'faculty'
        ? `${p?.full_name || email} is now a faculty member and can be chosen as a guide.`
        : `${p?.full_name || email} is now a machine operator. Assign them to machines on the Machines tab.` });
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
      setMsg({ kind: 'success', text: o.role === 'faculty'
        ? `${o.full_name || o.email} is no longer a faculty member.`
        : `${o.full_name || o.email} is no longer an operator and was unassigned from all machines.` });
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
                          <button type="button" className="btn btn-quiet btn-sm" onClick={() => setRemoving({ ...o, role: 'operator' })}>Remove operator role</button>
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
        <form onSubmit={(e) => onAdd(e, 'operator')} className="ic-inline">
          <label className="field"><span>Email</span>
            <input name="email" type="email" required autoComplete="off" placeholder="name@manipal.edu" />
          </label>
          <button className="btn btn-primary btn-sm" disabled={busy}>{busy ? 'Adding' : 'Add operator'}</button>
        </form>
      </section>

      <section aria-labelledby="ic-fac-list" className="ic-fac">
        <h2 id="ic-fac-list" className="ic-h">Faculty</h2>
        {!faculty.length ? (
          <div className="empty">
            <h3>No faculty yet</h3>
            <p>Students pick a faculty guide who approves their request first. Add faculty by email below.</p>
          </div>
        ) : (
          <div className="table-wrap">
            <table className="data-table">
              <thead><tr><th scope="col">Name</th><th scope="col">Email</th><th scope="col">Department</th><th scope="col"><span className="sr-only">Actions</span></th></tr></thead>
              <tbody>
                {faculty.map((f) => (
                  <tr key={f.id}>
                    <td>{f.full_name || 'Name not given'}</td>
                    <td><a href={`mailto:${f.email}`}>{f.email}</a></td>
                    <td>{f.department || <span className="ic-muted">Not given</span>}</td>
                    <td className="ic-cell-act">
                      <button type="button" className="btn btn-quiet btn-sm" onClick={() => setRemoving({ ...f, role: 'faculty' })}>Remove faculty role</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="panel ic-add" aria-labelledby="ic-add-fac">
        <h2 id="ic-add-fac">Add a faculty member by email</h2>
        <p className="ic-muted">The person must first create an account on the student page with this email. Adding them here turns that account into a faculty account.</p>
        <form onSubmit={(e) => onAdd(e, 'faculty')} className="ic-inline">
          <label className="field"><span>Email</span>
            <input name="email" type="email" required autoComplete="off" placeholder="name@manipal.edu" />
          </label>
          <button className="btn btn-primary btn-sm" disabled={busy}>{busy ? 'Adding' : 'Add faculty member'}</button>
        </form>
      </section>

      {removing && (
        <Dialog title={removing.role === 'faculty' ? 'Remove faculty role' : 'Remove operator role'} onClose={closeConfirm}>
          {removing.role === 'faculty' ? (
            <p>
              {removing.full_name || removing.email} will go back to a student account and can no longer approve requests.
              Requests already waiting for them will need a different guide.
            </p>
          ) : (
            <p>
              {removing.full_name || removing.email} will go back to a student account and be unassigned from every machine.
              Jobs already scheduled with them keep their operator until you reschedule them.
            </p>
          )}
          <div className="btn-row">
            <button type="button" className="btn btn-danger btn-sm" onClick={onRemove} disabled={busy}>
              {busy ? 'Removing' : (removing.role === 'faculty' ? 'Remove faculty role' : 'Remove operator role')}
            </button>
            <button type="button" className="btn btn-quiet btn-sm" onClick={closeConfirm}>Cancel</button>
          </div>
        </Dialog>
      )}
    </div>
  );
}
