import { useCallback, useState } from 'react';
import Dialog from '../../components/Dialog.jsx';
import Notice from '../../components/Notice.jsx';
import { TwoStepSettings } from '../../components/TwoStep.jsx';
import { setStaffRole, setStudentRegNo } from '../../lib/api.js';

export default function StaffPanel({ me, faculty = [], machines, operators, links, reload }) {
  const [msg, setMsg] = useState(null); // { where, kind, text }, shown next to the form it belongs to
  const [busy, setBusy] = useState(false);
  const [removing, setRemoving] = useState(null);
  const [removeErr, setRemoveErr] = useState(null);
  const closeConfirm = useCallback(() => { setRemoving(null); setRemoveErr(null); }, []);
  const noteFor = (where) => msg?.where === where && <Notice kind={msg.kind} onDismiss={() => setMsg(null)}>{msg.text}</Notice>;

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
      setMsg({ where: `add-${role}`, kind: 'success', text: role === 'faculty'
        ? `${p?.full_name || email} is now a faculty member and can be chosen as a guide.`
        : `${p?.full_name || email} is now a machine operator. Assign them to machines on the Machines tab.` });
      form.reset();
      await reload();
    } catch (err) { setMsg({ where: `add-${role}`, kind: 'error', text: err.message }); }
    finally { setBusy(false); }
  }

  async function onRemove() {
    const o = removing;
    setBusy(true); setMsg(null); setRemoveErr(null);
    try {
      await setStaffRole(o.email, 'student');
      setMsg({ where: o.role, kind: 'success', text: o.role === 'faculty'
        ? `${o.full_name || o.email} is no longer a faculty member. Projects and requests waiting for them went back to the students.`
        : `${o.full_name || o.email} is no longer an operator and was unassigned from all machines. Any jobs booked with them are back on the review list.` });
      setRemoving(null);
      await reload();
    } catch (err) { setRemoveErr(err.message); }
    finally { setBusy(false); }
  }

  async function onFixRegNo(e) {
    e.preventDefault();
    const form = e.currentTarget;
    const f = new FormData(form);
    const email = f.get('email').trim();
    const regNo = f.get('reg_no').trim();
    if (!email || !regNo) { setMsg({ where: 'reg', kind: 'error', text: 'Fill in both the email and the registration number.' }); return; }
    setBusy(true); setMsg(null);
    try {
      await setStudentRegNo(email, regNo);
      setMsg({ where: 'reg', kind: 'success', text: `The registration number for ${email} is now ${regNo.replace(/\s/g, '').toUpperCase()}.` });
      form.reset();
      await reload();
    } catch (err) { setMsg({ where: 'reg', kind: 'error', text: err.message }); }
    finally { setBusy(false); }
  }

  return (
    <div className="ic-staff">
      <section aria-labelledby="ic-ops-list">
        <h2 id="ic-ops-list" className="ic-h">Machine operators</h2>
        {noteFor('operator')}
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
        {noteFor('add-operator')}
        <form onSubmit={(e) => onAdd(e, 'operator')} className="ic-inline">
          <label className="field"><span>Email</span>
            <input name="email" type="email" required autoComplete="off" placeholder="name@manipal.edu" />
          </label>
          <button className="btn btn-primary btn-sm" disabled={busy}>{busy ? 'Adding' : 'Add operator'}</button>
        </form>
      </section>

      <section aria-labelledby="ic-fac-list" className="ic-fac">
        <h2 id="ic-fac-list" className="ic-h">Faculty</h2>
        {noteFor('faculty')}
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
        {noteFor('add-faculty')}
        <form onSubmit={(e) => onAdd(e, 'faculty')} className="ic-inline">
          <label className="field"><span>Email</span>
            <input name="email" type="email" required autoComplete="off" placeholder="name@manipal.edu" />
          </label>
          <button className="btn btn-primary btn-sm" disabled={busy}>{busy ? 'Adding' : 'Add faculty member'}</button>
        </form>
      </section>

      <section className="panel ic-add" aria-labelledby="ic-reg-no">
        <h2 id="ic-reg-no">Correct a registration number</h2>
        <p className="ic-muted">Students can set their number once, and teammates use it to add them to projects. If it is wrong, check their ID card and correct it here.</p>
        {noteFor('reg')}
        <form onSubmit={onFixRegNo} className="ic-inline">
          <label className="field"><span>Student's email</span>
            <input name="email" type="email" required autoComplete="off" placeholder="name@learner.manipal.edu" />
          </label>
          <label className="field"><span>Correct registration number</span>
            <input name="reg_no" required minLength={4} maxLength={20} autoComplete="off" placeholder="e.g. 220911123" />
          </label>
          <button className="btn btn-primary btn-sm" disabled={busy}>{busy ? 'Saving' : 'Save number'}</button>
        </form>
      </section>

      <TwoStepSettings heading="Your sign-in" />

      {removing && (
        <Dialog title={removing.role === 'faculty' ? 'Remove faculty role' : 'Remove operator role'} onClose={() => !busy && closeConfirm()}>
          {removing.role === 'faculty' ? (
            <p>
              {removing.full_name || removing.email} will go back to a student account and can no longer approve requests.
              Their projects need a new guide, and requests waiting for them go back to the students.
              They will not get faculty access back automatically. To undo this, add them again on this tab.
            </p>
          ) : (
            <p>
              {removing.full_name || removing.email} will go back to a student account and be unassigned from every machine.
              Their booked jobs lose their slots and go back to the review list to be rescheduled.
            </p>
          )}
          <Notice kind="error">{removeErr}</Notice>
          <div className="btn-row">
            <button type="button" className="btn btn-danger btn-sm" onClick={onRemove} disabled={busy}>
              {busy ? 'Removing' : (removing.role === 'faculty' ? 'Remove faculty role' : 'Remove operator role')}
            </button>
            <button type="button" className="btn btn-quiet btn-sm" onClick={closeConfirm} disabled={busy}>Cancel</button>
          </div>
        </Dialog>
      )}
    </div>
  );
}
