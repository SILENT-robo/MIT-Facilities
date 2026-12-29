import { useState } from 'react';
import ConfirmDialog from '../../components/ConfirmDialog.jsx';
import Dialog from '../../components/Dialog.jsx';
import Notice from '../../components/Notice.jsx';
import SeenNotice from '../../components/SeenNotice.jsx';
import { useBookingRules } from '../../hooks/useBookingRules.js';
import { addFacilityIncharge, removeFacilityIncharge, saveFacility } from '../../lib/api.js';
import { DAYS, hoursText, openText } from '../../lib/availability.js';
import { plural } from '../../lib/projects.js';

const KINDS = [
  { id: 'workshop', label: 'Workshop' },
  { id: 'lab', label: 'Lab' },
  { id: 'printing', label: '3D printing' },
  { id: 'room', label: 'Rooms and halls' },
];
const WEEK = [1, 2, 3, 4, 5, 6, 0]; // Monday first
const nameOf = (x) => x.profile?.full_name || x.profile?.email || 'Name not available';

/** Saving replaces every field, so everything the facility has now is sent back with the change. */
const detailsOf = (f) => ({
  name: f.name, kind: f.kind, description: f.description || '', rules: f.rules || '', location_text: f.location_text || '',
  open_time: f.open_time || '', close_time: f.close_time || '', closed_weekdays: f.closed_weekdays || null,
});

/** The places students can book. The head in-charge sees all of them; anyone else sees the ones they run. */
export default function FacilitiesPanel({ me, head, facilities, incharges, machines, reload }) {
  const rules = useBookingRules();
  const [msg, setMsg] = useState(null);
  const [ask, setAsk] = useState(null); // { what: 'edit' | 'add' | 'open' | 'close' | 'remove', f, person }
  const close = () => setAsk(null);
  async function finish(text) { setAsk(null); setMsg({ text }); await reload(); }

  const f = ask?.f;
  const places = f ? machines.filter((m) => m.facility_id === f.id && m.active !== false).length : 0;
  const isLast = ask?.what === 'remove' && incharges.filter((x) => x.profile_id === ask.person.profile_id).length <= 1;

  return (
    <div className="ic-facs">
      <div className="ic-act-head">
        <h2 className="ic-h">Facilities</h2>
        {head && <button type="button" className="btn btn-primary btn-sm" onClick={() => { setMsg(null); setAsk({ what: 'add' }); }}>Add a facility</button>}
      </div>
      <p className="ic-muted">Each facility has its own machines or rooms, opening hours and rules. Students can only send requests to the ones that are open to them.</p>
      <SeenNotice note={msg} onDismiss={() => setMsg(null)} />
      {!facilities.length && <div className="empty"><h3>No facilities yet</h3><p>{head ? 'Add the first one with the button above.' : 'You are not in charge of a facility right now.'}</p></div>}
      {facilities.map((x) => (
        <FacilityCard key={x.id} f={x} me={me} head={head} rules={rules}
          machines={machines.filter((m) => m.facility_id === x.id)} incharges={incharges.filter((i) => i.facility_id === x.id)}
          onAsk={(what, person) => { setMsg(null); setAsk({ what, f: x, person }); }} reload={reload} />
      ))}

      {(ask?.what === 'edit' || ask?.what === 'add') && <FacilityForm f={f} rules={rules} onClose={close} onDone={finish} />}

      {ask?.what === 'open' && (
        <ConfirmDialog title={`Open ${f.name} to students?`} tone="primary" confirmFirst size="sm" confirmLabel="Open to students" busyLabel="Opening" onClose={close}
          onConfirm={async () => { await saveFacility(f.id, { name: f.name, active: true }); await finish(`${f.name} is open. Students can send requests now.`); }}>
          {!places && (
            <Notice kind="info">{f.kind === 'room' ? 'It has no rooms' : 'It has no machines'} that can be booked yet, so students would find nothing to choose. Add {f.kind === 'room' ? 'a room' : 'a machine'} on the Machines tab first.</Notice>
          )}
          <p>Students will see it on their page and can send requests for {places ? plural(places, f.kind === 'room' ? 'room' : 'machine') : 'anything you add'}. It is open {openText(rules, f)}.</p>
        </ConfirmDialog>
      )}
      {ask?.what === 'close' && (
        <ConfirmDialog title={`Close ${f.name} to students?`} confirmFirst size="sm" confirmLabel="Close to students" busyLabel="Closing" onClose={close}
          onConfirm={async () => { await saveFacility(f.id, { name: f.name, active: false }); await finish(`${f.name} is closed to students. Bookings already made still stand.`); }}>
          <p>Students will not be able to send new requests here. Requests already sent and slots already booked stay as they are, and you can open it again at any time.</p>
        </ConfirmDialog>
      )}
      {ask?.what === 'remove' && (
        <ConfirmDialog title={`Remove ${nameOf(ask.person)} from ${f.name}?`} confirmFirst size="sm" confirmLabel="Remove in-charge" busyLabel="Removing" onClose={close}
          onConfirm={async () => {
            await removeFacilityIncharge(f.id, ask.person.profile_id);
            await finish(isLast ? `${nameOf(ask.person)} no longer runs ${f.name} and has a student account again.` : `${nameOf(ask.person)} no longer runs ${f.name}.`);
          }}>
          <p>They will no longer be able to review requests or change anything at {f.name}.</p>
          {isLast && <Notice kind="info">This is the only facility they run. Their account will go back to being a student account. To undo this, add them again here.</Notice>}
        </ConfirmDialog>
      )}
    </div>
  );
}

function FacilityCard({ f, me, head, rules, machines, incharges, onAsk, reload }) {
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState(null);
  const room = f.kind === 'room';
  const inService = machines.filter((m) => m.active !== false).length;
  const ownHours = f.open_time || f.closed_weekdays;

  async function add(e) {
    e.preventDefault();
    const form = e.currentTarget;
    const email = new FormData(form).get('email').trim();
    setBusy(true); setNote(null);
    try {
      await addFacilityIncharge(f.id, email);
      setNote({ kind: 'success', text: `${email} now runs ${f.name}. They see it on the Workshop in-charge page.` });
      form.reset();
      await reload();
    } catch (err) { setNote({ kind: 'error', text: err.message }); }
    finally { setBusy(false); }
  }

  return (
    <section className={`job ic-facility ${f.active ? 'tone-ok' : 'tone-muted'}`} aria-labelledby={`ic-fac-${f.id}`}>
      <div className="ic-job-body">
        <div className="ic-job-top">
          <h3 className="job-title" id={`ic-fac-${f.id}`}>{f.name}</h3>
          <span className={`lamp ${f.active ? 'tone-ok' : 'tone-muted'}`}>{f.active ? 'Open to students' : 'Closed to students'}</span>
        </div>
        <dl className="ic-facts">
          <div><dt>Kind</dt><dd>{KINDS.find((k) => k.id === f.kind)?.label || f.kind}</dd></div>
          <div><dt>{room ? 'Rooms' : 'Machines'} in service</dt><dd>{inService} of {machines.length}</dd></div>
          <div><dt>Opening hours{ownHours ? '' : ' (general)'}</dt><dd>{openText(rules, f)}</dd></div>
          <div><dt>Location</dt><dd>{f.location_text || 'Not given'}</dd></div>
        </dl>
        {f.description && <p className="ic-purpose">{f.description}</p>}
        {f.rules && <details className="ic-fac-rules"><summary>Rules shown to students</summary><p className="ic-purpose">{f.rules}</p></details>}
        <div className="ic-machine-ops ic-fac-people">
          <h4>In-charges</h4>
          {note && <Notice kind={note.kind} onDismiss={() => setNote(null)}>{note.text}</Notice>}
          {incharges.length ? (
            <ul>
              {incharges.map((x) => (
                <li key={x.profile_id}>
                  <span>{nameOf(x)}{x.profile?.full_name && x.profile?.email ? `, ${x.profile.email}` : ''}{x.profile_id === me.id ? ' (you)' : ''}</span>
                  {head && <button type="button" className="btn btn-quiet btn-sm" disabled={busy} aria-label={`Remove ${nameOf(x)} from ${f.name}`} onClick={() => onAsk('remove', x)}>Remove</button>}
                </li>
              ))}
            </ul>
          ) : <p className="ic-muted">Nobody of its own. The head in-charge runs it.</p>}
          {head && (
            <form className="ic-inline" onSubmit={add}>
              <label className="field"><span>Add an in-charge by email</span>
                <input name="email" type="email" required autoComplete="off" placeholder="name@manipal.edu" />
                <small>They need a confirmed account first. They will run only the facilities you add them to.</small>
              </label>
              <button className="btn btn-sm" disabled={busy}>{busy ? 'Adding' : 'Add in-charge'}</button>
            </form>
          )}
        </div>
      </div>
      <div className="job-actions btn-row">
        <button type="button" className="btn btn-sm" onClick={() => onAsk('edit')} aria-label={`Edit ${f.name}`}>Edit details</button>
        {head && (f.active
          ? <button type="button" className="btn btn-danger btn-sm" onClick={() => onAsk('close')} aria-label={`Close ${f.name} to students`}>Close to students</button>
          : <button type="button" className="btn btn-primary btn-sm" onClick={() => onAsk('open')} aria-label={`Open ${f.name} to students`}>Open to students</button>)}
      </div>
    </section>
  );
}

/** f missing: a new facility. */
function FacilityForm({ f, rules, onClose, onDone }) {
  const [v, setV] = useState(() => (f ? detailsOf(f) : { name: '', kind: 'lab', description: '', rules: '', location_text: '', open_time: '', close_time: '', closed_weekdays: null }));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const field = (key) => ({ value: v[key], onChange: (e) => setV((old) => ({ ...old, [key]: e.target.value })) });
  const fail = (text) => setError({ kind: 'error', text });
  const general = rules.closed_weekdays || [0];

  async function submit(e) {
    e.preventDefault();
    if (busy) return;
    if (!v.name.trim()) { fail('Give the facility a name.'); return; }
    if (Boolean(v.open_time) !== Boolean(v.close_time)) { fail('Fill in both the opening and the closing time, or leave both blank to use the general hours.'); return; }
    if (v.open_time && v.close_time.slice(0, 5) <= v.open_time.slice(0, 5)) { fail('The closing time must be after the opening time.'); return; }
    if (v.closed_weekdays?.length === 7) { fail('It cannot be closed every day. Close it to students instead.'); return; }
    setBusy(true); setError(null);
    try {
      const row = await saveFacility(f?.id, f ? changesTo(f, v) : v);
      await onDone(f ? `${row.name} is saved.` : `${row.name} is added and closed to students. Add its ${v.kind === 'room' ? 'rooms' : 'machines'} on the Machines tab, then open it here.`);
    } catch (err) { fail(`It was not saved. ${err.message}`); setBusy(false); }
  }

  function toggleDay(d, on) {
    setV((old) => ({ ...old, closed_weekdays: on ? [...old.closed_weekdays, d] : old.closed_weekdays.filter((x) => x !== d) }));
  }

  return (
    <Dialog title={f ? `Edit ${f.name}` : 'Add a facility'} onClose={() => !busy && onClose()}>
      <form onSubmit={submit} noValidate>
        <label className="field"><span>Name</span><input {...field('name')} required maxLength={120} placeholder="e.g. Robotics Lab" /></label>
        <label className="field"><span>Kind</span>
          <select {...field('kind')}>{KINDS.map((k) => <option key={k.id} value={k.id}>{k.label}</option>)}</select>
          <small>This decides what students are asked for when they send a request.</small>
        </label>
        <label className="field"><span>Location (optional)</span><input {...field('location_text')} maxLength={300} placeholder="e.g. AB5, ground floor" /></label>
        <label className="field"><span>Description (optional)</span><textarea {...field('description')} maxLength={1000} rows={3} /></label>
        <label className="field"><span>Rules for students (optional)</span><textarea {...field('rules')} maxLength={5000} rows={4} placeholder="One rule on each line" /></label>
        <div className="field-row">
          <label className="field"><span>Opens at</span><input type="time" {...field('open_time')} /></label>
          <label className="field"><span>Closes at</span><input type="time" {...field('close_time')} /></label>
        </div>
        <p className="ic-muted">Leave both blank to use the general hours, {hoursText(rules)}.</p>
        <label className="field-check">
          <input type="checkbox" checked={!v.closed_weekdays} onChange={(e) => setV((old) => ({ ...old, closed_weekdays: e.target.checked ? null : [...general] }))} />
          <span>Use the general closed days ({general.map((d) => DAYS[d]).join(', ') || 'none'})</span>
        </label>
        {v.closed_weekdays && (
          <fieldset className="ic-days">
            <legend>Closed on</legend>
            {WEEK.map((d) => (
              <label key={d} className="ic-check"><input type="checkbox" checked={v.closed_weekdays.includes(d)} onChange={(e) => toggleDay(d, e.target.checked)} />{DAYS[d]}</label>
            ))}
          </fieldset>
        )}
        <SeenNotice note={error} />
        <div className="btn-row">
          <button className="btn btn-primary btn-sm" disabled={busy}>{busy ? 'Saving' : f ? 'Save details' : 'Add facility'}</button>
          <button type="button" className="btn btn-quiet btn-sm" onClick={onClose} disabled={busy}>Cancel</button>
        </div>
      </form>
    </Dialog>
  );
}

/** Only what was changed here, so saving an old page does not undo someone else's edit. Opening hours go as a pair. */
function changesTo(f, v) {
  const was = detailsOf(f);
  const out = { name: v.name };
  for (const k of Object.keys(v)) if (JSON.stringify(v[k]) !== JSON.stringify(was[k])) out[k] = v[k];
  if ('open_time' in out || 'close_time' in out) { out.open_time = v.open_time; out.close_time = v.close_time; }
  return out;
}
