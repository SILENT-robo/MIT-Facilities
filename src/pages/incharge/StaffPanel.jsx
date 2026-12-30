import { useState } from 'react';
import ConfirmDialog from '../../components/ConfirmDialog.jsx';
import Notice from '../../components/Notice.jsx';
import { TwoStepSettings } from '../../components/TwoStep.jsx';
import { setHeadIncharge, setStaffRole, setStudentRegNo } from '../../lib/api.js';

export default function StaffPanel({ me, heads = [], refreshProfile, faculty = [], machines, operators, links, reload }) {
  const [msg, setMsg] = useState(null); // { where, kind, text }, shown next to the form it belongs to
  const [busy, setBusy] = useState(false);
  const [removing, setRemoving] = useState(null);
  const [head, setHead] = useState(null); // { on, email, name, form } while asking to add or remove a head in-charge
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

  /** Throws on failure, so the dialog shows it. */
  async function onRemove() {
    const o = removing;
    setMsg(null);
    await setStaffRole(o.email, 'student');
    setMsg({ where: o.role, kind: 'success', text: o.role === 'faculty'
      ? `${o.full_name || o.email} is no longer a faculty member. Projects and requests waiting for them went back to the students.`
      : `${o.full_name || o.email} is no longer an operator and was unassigned from all machines. Any jobs booked with them are back on the review list.` });
    setRemoving(null);
    await reload();
  }

  /** Throws on failure, so the dialog shows it. */
  async function saveHead() {
    const { on, email, name, form } = head;
    await setHeadIncharge(email, on);
    form?.reset();
    setHead(null);
    setMsg({ where: 'head', kind: 'success', text: on ? `${name} is now a head in-charge.` : `${name} is no longer a head in-charge.` });
    // Giving up your own role changes what this page may show.
    if (!on && email === me.email) await refreshProfile?.();
    await reload();
  }

  async function onFixRegNo(e) {
    e.preventDefault();
    const form = e.currentTarget;
    const f = new FormData(form);
    const email = f.get('email').trim();
    const regNo = f.get('reg_no').trim();
    setBusy(true); setMsg(null);
    try {
      await setStudentRegNo(email, regNo);
      setMsg({ where: 'reg', kind: 'success', text: regNo
        ? `The registration number for ${email} is now ${regNo.replace(/\s/g, '').toUpperCase()}.`
        : `${email} no longer has a registration number, so its owner can use it on another account.` });
      form.reset();
      await reload();
    } catch (err) { setMsg({ where: 'reg', kind: 'error', text: err.message }); }
    finally { setBusy(false); }
  }

  return (
    <div className="ic-staff">
      <section aria-labelledby="ic-heads">
        <h2 id="ic-heads" className="ic-h">Head in-charge</h2>
        <p className="ic-muted">A head in-charge runs every facility and manages staff, limits and the activity log. To put someone in charge of one facility only, use the Facilities tab.</p>
        {noteFor('head')}
        <div className="table-wrap">
          <table className="data-table">
            <thead><tr><th scope="col">Name</th><th scope="col">Email</th><th scope="col"><span className="sr-only">Actions</span></th></tr></thead>
            <tbody>
              {heads.map((h) => (
                <tr key={h.id}>
                  <td>{h.full_name || 'Name not given'}{h.id === me.id ? ' (you)' : ''}</td>
                  <td><a href={`mailto:${h.email}`}>{h.email}</a></td>
                  <td className="ic-cell-act">
                    <button type="button" className="btn btn-quiet btn-sm" aria-label={`Remove ${h.full_name || h.email} as head in-charge`}
                      onClick={() => { setMsg(null); setHead({ on: false, email: h.email, name: h.full_name || h.email }); }}>Remove</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <form className="ic-inline" onSubmit={(e) => {
          e.preventDefault();
          const email = new FormData(e.currentTarget).get('email').trim();
          setMsg(null); setHead({ on: true, email, name: email, form: e.currentTarget });
        }}>
          <label className="field"><span>Add a head in-charge by email</span>
            <input name="email" type="email" required autoComplete="off" placeholder="name@manipal.edu" />
            <small>They need a confirmed account first.</small>
          </label>
          <button className="btn btn-sm">Add head in-charge</button>
        </form>
      </section>

      <section aria-labelledby="ic-ops-list" className="ic-fac">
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
        <p className="ic-muted">Students can set their number once, and teammates use it to invite them to projects. If it is wrong, check their ID card and correct it here. If a staff account holds a number it no longer needs, leave the box blank to free it.</p>
        {noteFor('reg')}
        <form onSubmit={onFixRegNo} className="ic-inline">
          <label className="field"><span>Email of the account</span>
            <input name="email" type="email" required autoComplete="off" placeholder="name@learner.manipal.edu" />
          </label>
          <label className="field"><span>Correct registration number</span>
            <input name="reg_no" minLength={4} maxLength={20} autoComplete="off" placeholder="e.g. 220911123" />
            <small>Blank is allowed for staff accounts only.</small>
          </label>
          <button className="btn btn-primary btn-sm" disabled={busy}>{busy ? 'Saving' : 'Save number'}</button>
        </form>
      </section>

      <TwoStepSettings heading="Your sign-in" />

      {head && (
        <ConfirmDialog title={head.on ? `Make ${head.name} a head in-charge?` : `Remove ${head.name} as head in-charge?`} confirmFirst size="sm"
          tone={head.on ? 'primary' : 'danger'} confirmLabel={head.on ? 'Make head in-charge' : 'Remove head in-charge'} busyLabel="Saving"
          blocked={!head.on && heads.length <= 1 ? 'There must always be a head in-charge. Add another one first.' : null}
          problem={(m) => m} onClose={() => setHead(null)} onConfirm={saveHead}>
          {head.on ? (
            <p>They will run every facility, and can add and remove staff, change the limits, see the activity log and remove other head in-charges, including you. If this is a student account, it becomes a staff account.</p>
          ) : heads.length > 1 && (
            <p>{head.email === me.email ? 'You' : 'They'} will no longer manage staff, limits or every facility. {head.email === me.email ? 'You keep' : 'They keep'} any facility {head.email === me.email ? 'you were' : 'they were'} put in charge of on the Facilities tab. With none, the account goes back to being a student account.</p>
          )}
        </ConfirmDialog>
      )}

      {removing && (
        <ConfirmDialog title={removing.role === 'faculty' ? 'Remove faculty role' : 'Remove operator role'} confirmFirst size="sm"
          confirmLabel={removing.role === 'faculty' ? 'Remove faculty role' : 'Remove operator role'} busyLabel="Removing"
          problem={(m) => m} onClose={() => setRemoving(null)} onConfirm={onRemove}>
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
        </ConfirmDialog>
      )}
    </div>
  );
}
