import { useRef, useState } from 'react';
import { listFaculty, listMachines, submitRequest } from '../../lib/api.js';
import { fmtDate, todayISO } from '../../lib/format.js';
import { addDays } from '../../lib/availability.js';
import { useLiveQuery } from '../../hooks/useLiveQuery.js';
import MachinePlate from '../../components/MachinePlate.jsx';
import Notice from '../../components/Notice.jsx';
import MachineSchedule from './MachineSchedule.jsx';
import FileDrop from '../../components/FileDrop.jsx';
import FacultyPicker from './FacultyPicker.jsx';
import { requestProfile, SAFETY_LINE } from '../../lib/requestProfiles.js';
import { isDown } from '../../components/slots.js';

// The database refuses preferred dates further ahead than this.
const MAX_DAYS_AHEAD = 30;

export default function RequestForm({ onSent, missingDetails, studentEmail }) {
  const { data: machines, loading, error: loadError } = useLiveQuery(listMachines, ['machines']);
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
  const { data: faculty, loading: facLoading, error: facError } = useLiveQuery(listFaculty, ['profiles']);
  const [guide, setGuide] = useState(null);

  const active = (machines || []).filter((m) => m.active !== false);
  const groups = groupBy(active, (m) => m.category || 'Other machines');
  // Looked up in the full list, so the form (and what was typed) stays if the machine goes down meanwhile.
  const selected = (machines || []).find((m) => m.id === selectedId) || null;
  const selectedDown = selected && (selected.active === false || isDown(selected));
  const prof = requestProfile(selected);
  const minDate = todayISO();
  const maxDate = addDays(minDate, MAX_DAYS_AHEAD);

  function choose(m) {
    if (busy) return;
    setSent(null); setError(null);
    // Everything typed so far is kept when switching machines.
    setSelectedId(m.id);
    // Bring the form into view on small screens once a machine is picked.
    requestAnimationFrame(() => formRef.current?.scrollIntoView({ block: 'start' }));
  }

  async function onSubmit(e) {
    e.preventDefault();
    if (!selected) { setError('Choose a machine above before sending your request.'); return; }
    const form = e.currentTarget;
    const f = new FormData(form);
    const preferredDate = f.get('preferredDate');
    if (missingDetails) {
      setError('Save your registration number under Complete your details at the top of this page, then press Send request again. What you typed here is kept.'); return;
    }
    if (selectedDown) { setError(`${selected.code} ${selected.name} is not taking requests right now. Choose another machine above. What you typed is kept.`); return; }
    if (!guide) { setError('Choose your faculty guide before sending your request.'); return; }
    if (uploading) { setError('Wait for your file to finish uploading, then press Send request.'); return; }
    if (preferredDate && preferredDate < minDate) {
      setError('Your preferred date is in the past. Pick today or a later date.'); return;
    }
    if (preferredDate && preferredDate > maxDate) {
      setError(`Choose a preferred date within the next ${MAX_DAYS_AHEAD} days, up to ${fmtDate(maxDate)}.`); return;
    }
    if (prof.safety && !f.get('safety')) {
      setError('Confirm that you have completed the safety induction before sending your request.'); return;
    }
    const purpose = prof.safety ? `${String(f.get('purpose')).trim()}\n\n${SAFETY_LINE}` : f.get('purpose');
    setBusy(true); setError(null); setSent(null);
    try {
      const row = await submitRequest({
        machineId: selected.id,
        title: f.get('title'),
        purpose,
        material: f.get('material'),
        quantity: f.get('quantity'),
        guideId: guide.accountId,
        guideEmail: guide.email,
        preferredDate,
        estHours: f.get('estHours'),
        fileUrl: file?.url,
        fileName: file?.name,
      });
      setSent({ ref: row?.ref_code, guide: guide?.name || guide?.email, guideWaiting: !guide.accountId, machine: `${selected.code} ${selected.name}` });
      form.reset();
      setSelectedId(null);
      setPrefDate('');
      setFile(null);
      setGuide(null);
      setFormKey((k) => k + 1);
      onSent?.();
    } catch (err) {
      setError(`Your request was not sent: ${err.message}. Fix this and press Send request again.`);
    } finally { setBusy(false); }
  }

  return (
    <section aria-labelledby="st-new-h" ref={listRef}>
      <div className="section-head">
        <div>
          <h2 id="st-new-h">New request</h2>
          <p>Choose the machine or lab station you need. The form below changes to fit it. Anything under maintenance or out of service cannot take new requests right now.</p>
        </div>
      </div>

      {sent && (
        <Notice kind="success" onDismiss={() => setSent(null)}>
          Request {sent.ref || ''} sent to {sent.guide || 'your faculty guide'} for approval. {sent.guideWaiting && 'They are not on the portal yet, so they will see it as soon as they sign up with their manipal.edu email. '}You can follow it under My requests below.
        </Notice>
      )}
      {loadError && <Notice kind="error">{`Could not load the machine list: ${loadError}. Reload the page to try again.`}</Notice>}
      {loading && <p className="loading">Loading machines</p>}
      {!loading && !loadError && active.length === 0 && (
        <div className="empty">
          <h3>No machines are listed yet</h3>
          <p>The workshop in-charge has not added any machines. Check back later or write to the workshop.</p>
        </div>
      )}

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
            <MachineSchedule machine={selected} selectedDate={prefDate} onSelectDate={setPrefDate} onLevel={setPrefLevel} />
            <form key={formKey} className="panel st-form" onSubmit={onSubmit} aria-labelledby="st-form-h">
              <h3 id="st-form-h">Request time on {selected.code} {selected.name}</h3>
              {missingDetails && (
                <Notice kind="info">Save your registration number under Complete your details above before you send this. The in-charge needs it to know whose job it is.</Notice>
              )}
              {selectedDown && (
                <Notice kind="info">{selected.code} {selected.name} has just stopped taking requests. Choose another machine above. What you typed is kept.</Notice>
              )}
              <Notice kind="error">{error}</Notice>

              <label className="field"><span>Job title</span>
                <input name="title" required maxLength={120} placeholder={prof.titlePlaceholder} />
              </label>
              <label className="field"><span>{prof.purposeLabel}</span>
                <small>{prof.purposeHint}</small>
                <textarea name="purpose" required maxLength={4900} />
              </label>
              <FileDrop value={file} onChange={setFile} onBusyChange={setUploading} hintEmail={studentEmail}
                label={prof.file.label} what={prof.file.what} accept={prof.file.accept} />
              <div className="field-row">
                <label className="field"><span>{prof.detail.label}</span>
                  <input name="material" maxLength={500} placeholder={prof.detail.placeholder} />
                </label>
                <label className="field"><span>{prof.quantity.label}</span>
                  <input name="quantity" type="number" min="1" max={prof.quantity.max} step="1" inputMode="numeric" defaultValue="1" />
                </label>
              </div>
              <div className="field">
                <span id="guide-label">Faculty guide</span>
                <small>Your guide approves the request first, then it goes to the workshop in-charge.</small>
                <FacultyPicker accounts={faculty} accountsLoading={facLoading} value={guide?.key || null}
                  onChange={setGuide}
                  disabled={busy || (!!facError && !faculty)} />
              </div>
              {facError && !faculty && <Notice kind="error">{`Could not load the faculty list: ${facError}. Reload the page to try again.`}</Notice>}
              <div className="field-row">
                <label className="field"><span>Preferred date</span>
                  <input name="preferredDate" type="date" min={minDate} max={maxDate} value={prefDate} onChange={(e) => setPrefDate(e.target.value)} />
                </label>
                <label className="field"><span>{prof.hoursLabel}</span>
                  <input name="estHours" type="number" min="0.5" max="99" step="0.5" inputMode="decimal" placeholder="e.g. 2" />
                </label>
              </div>
              {prof.safety && (
                <label className="field-check">
                  <input type="checkbox" name="safety" required />
                  <span>{prof.safety}</span>
                </label>
              )}
              {prefLevel === 'busy' && prefDate && (
                <Notice kind="info">{selected.code} is busy on that day. A green day is more likely to get a slot sooner. You can still send this date.</Notice>
              )}
              <div className="btn-row">
                <button className="btn btn-primary" disabled={busy || uploading || selectedDown || (!!facError && !faculty)}>{busy ? 'Sending' : uploading ? 'Uploading file' : 'Send request'}</button>
                <button type="button" className="btn btn-quiet" disabled={busy} onClick={() => listRef.current?.scrollIntoView({ block: 'start' })}>Choose a different machine</button>
              </div>
            </form>
          </div>
        )}
        {!selected && !loading && active.length > 0 && !sent && (
          <p className="st-hint">Select a machine to open the request form and see when it is already booked.</p>
        )}
      </div>
    </section>
  );
}

function groupBy(list, fn) {
  return list.reduce((acc, x) => { (acc[fn(x)] ||= []).push(x); return acc; }, {});
}
