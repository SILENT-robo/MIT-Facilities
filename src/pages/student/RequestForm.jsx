import { useRef, useState } from 'react';
import { submitRequest } from '../../lib/api.js';
import { fmtDate, todayISO } from '../../lib/format.js';
import { addDays, rulesAt } from '../../lib/availability.js';
import MachinePlate from '../../components/MachinePlate.jsx';
import Notice from '../../components/Notice.jsx';
import MachineSchedule from './MachineSchedule.jsx';
import FileDrop from '../../components/FileDrop.jsx';
import SeenNotice from '../../components/SeenNotice.jsx';
import FacilityChoice, { FacilityRules } from './FacilityChoice.jsx';
import { isPaused, lostConnection, machinesInUse, plural, sendProblem } from '../../lib/projects.js';
import { isDown } from '../../components/slots.js';

// The facility stays chosen for as long as the browser tab is open.
const FACILITY_KEY = 'mit-facility';
const remembered = () => { try { return sessionStorage.getItem(FACILITY_KEY); } catch { return null; } };
const remember = (id) => { try { sessionStorage.setItem(FACILITY_KEY, id); } catch { /* only a convenience */ } };

/**
 * projects: the student's projects, null until loaded. ownOpen: their open requests on any project.
 * onSent runs after every try, so a request that was saved without a reply shows up in the list.
 */
export default function RequestForm({
  onSent, missingDetails, studentEmail, rules, places, projects, projectsError, pausedUntil, ownOpen, onStartProject, onChooseGuide,
}) {
  const { machines, facilities, loading, error: loadError } = places;
  const [facilityId, setFacilityId] = useState(remembered);
  const [selectedId, setSelectedId] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [sent, setSent] = useState(null);
  const [prefDate, setPrefDate] = useState('');
  const [prefLevel, setPrefLevel] = useState(null);
  const [file, setFile] = useState(null);
  const [uploading, setUploading] = useState(false);
  const [formKey, setFormKey] = useState(0);
  const formRef = useRef(null);
  const listRef = useRef(null);
  const [fileInvalid, setFileInvalid] = useState(false);
  const [projectId, setProjectId] = useState('');
  const [safety, setSafety] = useState(false);
  const attempt = useRef(null); // { key, content } of the last try that did not succeed

  const active = (machines || []).filter((m) => m.active !== false && places.of(m.id).facility?.active);
  const open = facilities.filter((f) => active.some((m) => m.facility_id === f.id));
  const choosing = open.length > 1;
  const facility = choosing ? open.find((f) => f.id === facilityId) || null : open[0] || null;
  const listed = active.filter((m) => m.facility_id === facility?.id);
  const groups = groupBy(listed, (m) => m.category || (facility?.kind === 'room' ? 'Rooms' : 'Other machines'));
  // Looked up in the full list, so the form (and what was typed) stays if the machine goes down meanwhile.
  const selected = (machines || []).find((m) => m.id === selectedId) || null;
  const place = places.of(selectedId); // the selected one's facility, which may not be the one being looked at above
  const selectedDown = selected && (selected.active === false || isDown(selected) || !place.facility?.active);
  const prof = place.profile(selected);
  const noun = place.room ? 'room' : 'machine';
  const incharge = place.room ? 'in-charge' : 'workshop in-charge';
  const isRoom = (id) => places.of(id).room;
  const minDate = todayISO();
  const maxDate = addDays(minDate, rules.booking_horizon_days);

  const openProjects = (projects || []).filter((p) => p.status !== 'closed' && p.my_status !== 'invited');
  const usable = openProjects.filter((p) => !p.needs_guide);
  // With only one to choose from, choose it. A project the student picked is never swapped for another.
  const project = projectId ? openProjects.find((p) => p.id === projectId) || null : usable.length === 1 ? usable[0] : null;
  const problem = selected && sendProblem({ project, joined: openProjects, machine: selected, ownOpen, pausedUntil, rules, isRoom });
  const fail = (text) => setError({ kind: 'error', text });

  function chooseFacility(f) {
    setFacilityId(f.id);
    remember(f.id);
  }

  function choose(m) {
    if (busy) return;
    setSent(null); setError(null);
    // Everything typed so far is kept when switching machines. The safety tick is about one machine, so it is not.
    if (m.id !== selectedId) setSafety(false);
    setSelectedId(m.id);
    // Bring the form into view on small screens once a machine is picked.
    requestAnimationFrame(() => formRef.current?.scrollIntoView({ block: 'start' }));
  }

  async function onSubmit(e) {
    e.preventDefault();
    if (busy || uploading || fileInvalid) return;
    if (!selected) { fail('Choose a machine above before sending your request.'); return; }
    const form = e.currentTarget;
    const f = new FormData(form);
    const preferredDate = f.get('preferredDate');
    if (missingDetails) {
      fail('Save your registration number under Complete your details at the top of this page, then press Send request again. What you typed here is kept.'); return;
    }
    if (selectedDown) { fail(`${selected.code} ${selected.name} is not taking requests right now. Choose another ${noun} above. What you typed is kept.`); return; }
    if (!projects) { fail('Your projects have not loaded yet. Wait a moment, then press Send request again. What you typed is kept.'); return; }
    if (!project) { fail(openProjects.length ? 'Choose a project before sending your request.' : 'Start a project before sending your request. What you typed is kept.'); return; }
    if (project.needs_guide) { fail(`${project.title} needs a new faculty guide before it can send requests.`); return; }
    if (preferredDate && preferredDate < minDate) {
      fail('Your preferred date is in the past. Pick today or a later date.'); return;
    }
    if (preferredDate && preferredDate > maxDate) {
      fail(`Choose a preferred date within the next ${rules.booking_horizon_days} days, up to ${fmtDate(maxDate)}.`); return;
    }
    if (prof.safety && !safety) {
      fail('Confirm that you have completed the safety induction before sending your request.'); return;
    }
    const request = {
      projectId: project.id,
      machineId: selected.id,
      title: f.get('title'),
      purpose: f.get('purpose'),
      material: f.get('material'),
      quantity: f.get('quantity'),
      preferredDate,
      estHours: f.get('estHours'),
      fileUrl: file?.url,
      fileName: file?.name,
      safetyConfirmed: Boolean(prof.safety && safety),
    };
    // Trying the same form again reuses its key, so it cannot be saved twice. Changed content gets a new key,
    // because the old one could bring back the request as it was before the change.
    const content = JSON.stringify(request);
    if (attempt.current?.content !== content) attempt.current = { key: crypto.randomUUID(), content };
    setBusy(true); setError(null); setSent(null);
    try {
      const row = await submitRequest({ ...request, clientKey: attempt.current.key });
      attempt.current = null;
      const guideName = project.guide_name || project.guide_email || 'your faculty guide';
      setSent({ text: `Request ${row?.ref_code || ''} for ${selected.code} ${selected.name} is sent to ${guideName} for approval. ${project.guide_id ? '' : 'They are not on the portal yet, so they will see it when they sign up with their college email. '}You can follow it under My requests below.` });
      form.reset();
      setSelectedId(null);
      setPrefDate('');
      setFile(null);
      setFileInvalid(false);
      setSafety(false);
      setProjectId('');
      setFormKey((k) => k + 1);
    } catch (err) {
      fail(lostConnection(err)
        ? 'We could not reach the portal, so your request may not have been sent. Check your connection and press Send request again. It will not be sent twice.'
        : `Your request was not sent: ${err.message}. Fix this and press Send request again.`);
    } finally { setBusy(false); onSent?.(); }
  }

  return (
    <section aria-labelledby="st-new-h" ref={listRef}>
      <div className="section-head">
        <div>
          <h2 id="st-new-h">New request</h2>
          <p>Choose the machine{open.some((f) => f.kind === 'room') ? ', lab station or room' : ' or lab station'} you need. The form below changes to fit it. Anything under maintenance or out of service cannot take new requests right now.</p>
        </div>
      </div>

      {isPaused(pausedUntil) && (
        <Notice kind="info">{sendProblem({ ownOpen, pausedUntil, rules })}</Notice>
      )}
      {projects && openProjects.length === 0 && !missingDetails && (
        <Notice kind="info">You need a project before you can send a request. <button type="button" className="st-link" onClick={onStartProject}>Start a project</button></Notice>
      )}
      {loadError && <Notice kind="error">{`Could not load the machine list: ${loadError}. Reload the page to try again.`}</Notice>}
      {loading && <p className="loading">Loading machines</p>}
      {!loading && !loadError && active.length === 0 && (
        <div className="empty">
          <h3>Nothing can be booked right now</h3>
          <p>No facility is open for requests at the moment. Check back later or write to the workshop.</p>
        </div>
      )}

      {choosing && <FacilityChoice facilities={open} chosen={facility} rules={rules} onChoose={chooseFacility} disabled={busy} />}

      {Object.entries(groups).map(([cat, list]) => (
        <div key={cat} className="st-group">
          <h3 className="st-group-title">{cat}</h3>
          <div className="plate-grid">
            {list.map((m) => (
              isDown(m)
                ? <MachinePlate key={m.id} machine={m}>{m.status_note && <span className="st-plate-note">{m.status_note}</span>}</MachinePlate>
                : <MachinePlate key={m.id} machine={m} onSelect={choose} selected={m.id === selectedId} />
            ))}
          </div>
        </div>
      ))}

      <div ref={formRef} className="st-form-anchor">
        {selected && (
          <div className="st-compose">
            <MachineSchedule machine={selected} rules={rulesAt(rules, place.facility)} selectedDate={prefDate} onSelectDate={setPrefDate} onLevel={setPrefLevel} />
            <form key={formKey} className="panel st-form" onSubmit={onSubmit} aria-labelledby="st-form-h">
              <h3 id="st-form-h">{place.room ? 'Book' : 'Request time on'} {selected.code} {selected.name}</h3>
              {choosing && place.facility && <p className="st-muted">At {place.facility.name}{place.facility.location_text ? `, ${place.facility.location_text}` : ''}.</p>}
              {missingDetails && (
                <Notice kind="info">Save your registration number under Complete your details above before you send this. The in-charge needs it to know who is asking.</Notice>
              )}
              {selectedDown && (
                <Notice kind="info">{selected.code} {selected.name} has just stopped taking requests. Choose another {noun} above. What you typed is kept.</Notice>
              )}

              {openProjects.length > 0 ? (
                <label className="field"><span>Project</span>
                  <select value={project?.id || ''} onChange={(e) => setProjectId(e.target.value)} required disabled={busy}>
                    <option value="">Choose a project</option>
                    {openProjects.map((p) => <option key={p.id} value={p.id}>{p.title}{p.needs_guide ? ' (needs a new guide)' : ''}</option>)}
                  </select>
                  {project && !project.needs_guide && (
                    <small>{project.guide_name || project.guide_email} approves the request first, then it goes to the {incharge}. {!place.room && <>Your team has open requests for {machinesInUse(project, isRoom)} of {plural(rules.max_open_machines, 'machine')} and {Number(project.hours_this_week)} of {Number(rules.weekly_hours)} hours booked this week.</>}</small>
                  )}
                </label>
              ) : projects ? (
                <Notice kind="info">You need a project before you can send this. What you type here is kept. <button type="button" className="st-link" onClick={onStartProject}>Start a project</button></Notice>
              ) : projectsError ? (
                <Notice kind="error">{`Could not load your projects: ${projectsError}. It will try again on its own in a minute.`}</Notice>
              ) : <p className="st-muted">Loading your projects</p>}
              {project?.needs_guide && (
                <Notice kind="info">{project.title} needs a new faculty guide before it can send requests. <button type="button" className="st-link" onClick={() => onChooseGuide(project.id)}>Go to the project</button></Notice>
              )}
              {problem && !project?.needs_guide && <Notice kind="info">{problem}</Notice>}

              <label className="field"><span>{prof.titleLabel || 'Job title'}</span>
                <input name="title" required maxLength={120} placeholder={prof.titlePlaceholder} />
              </label>
              <label className="field"><span>{prof.purposeLabel}</span>
                <small>{prof.purposeHint}</small>
                <textarea name="purpose" required maxLength={4900} />
              </label>
              <FileDrop value={file} onChange={setFile} onBusyChange={setUploading} onInvalidChange={setFileInvalid} hintEmail={studentEmail}
                label={prof.file.label} what={prof.file.what} accept={prof.file.accept} />
              <div className="field-row">
                {/* Hidden, not removed, for a room: what was typed is still there if they go back to a machine. */}
                <label className="field" style={prof.detail ? undefined : { display: 'none' }}><span>{prof.detail?.label}</span>
                  <input name="material" maxLength={500} placeholder={prof.detail?.placeholder} disabled={!prof.detail} />
                </label>
                <label className="field"><span>{prof.quantity.label}</span>
                  <input name="quantity" type="number" min="1" max={prof.quantity.max} step="1" inputMode="numeric" defaultValue="1" />
                </label>
              </div>
              <div className="field-row">
                <label className="field"><span>Preferred date</span>
                  <input name="preferredDate" type="date" min={minDate} max={maxDate} value={prefDate} onChange={(e) => setPrefDate(e.target.value)} />
                </label>
                <label className="field"><span>{prof.hoursLabel}</span>
                  <input name="estHours" type="number" min="0.5" max="99" step="0.5" inputMode="decimal" placeholder="e.g. 2" />
                  {!place.room && <small>Up to {Number(rules.weekly_hours)} machine hours can be booked in one week for a project, and for you across all your projects.</small>}
                </label>
              </div>
              {prof.safety && (
                <label className="field-check">
                  <input type="checkbox" required checked={safety} onChange={(e) => setSafety(e.target.checked)} />
                  <span>{prof.safety}</span>
                </label>
              )}
              {prefLevel === 'busy' && prefDate && (
                <Notice kind="info">{selected.code} is busy on that day. A green day is more likely to get a slot sooner. You can still send this date.</Notice>
              )}
              {prefLevel === 'closed' && prefDate && (
                <Notice kind="info">{place.facility?.name || selected.code} is closed on that day. Choose another date, or send it and let the in-charge suggest one.</Notice>
              )}
              {choosing && <FacilityRules facility={place.facility} />}
              <SeenNotice note={error} />
              {fileInvalid && <p className="st-hint" role="status">Fix or clear the file link above to send your request.</p>}
              <div className="btn-row">
                <button className="btn btn-primary" disabled={busy || uploading || fileInvalid || selectedDown}>{busy ? 'Sending' : uploading ? 'Uploading file' : 'Send request'}</button>
                <button type="button" className="btn btn-quiet" disabled={busy} onClick={() => listRef.current?.scrollIntoView({ block: 'start' })}>Choose a different {noun}</button>
              </div>
            </form>
          </div>
        )}
        <SeenNotice note={sent} onDismiss={() => setSent(null)} />
        {!selected && !loading && listed.length > 0 && !sent && (
          <p className="st-hint">Select a {facility.kind === 'room' ? 'room' : 'machine'} to open the request form and see when it is already booked.</p>
        )}
      </div>
    </section>
  );
}

function groupBy(list, fn) {
  return list.reduce((acc, x) => { (acc[fn(x)] ||= []).push(x); return acc; }, {});
}
