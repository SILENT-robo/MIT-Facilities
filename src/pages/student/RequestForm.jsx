import { useRef, useState } from 'react';
import { listFaculty, listMachines, submitRequest } from '../../lib/api.js';
import { todayISO } from '../../lib/format.js';
import { useLiveQuery } from '../../hooks/useLiveQuery.js';
import MachinePlate from '../../components/MachinePlate.jsx';
import Notice from '../../components/Notice.jsx';
import MachineSchedule from './MachineSchedule.jsx';
import FileDrop from '../../components/FileDrop.jsx';

const isDown = (m) => m.status === 'maintenance' || m.status === 'out_of_service';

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
  const { data: faculty, loading: facLoading, error: facError } = useLiveQuery(listFaculty, ['profiles']);
  const noFaculty = !facLoading && !facError && (faculty || []).length === 0;

  const active = (machines || []).filter((m) => m.active !== false);
  const groups = groupBy(active, (m) => m.category || 'Other machines');
  const selected = active.find((m) => m.id === selectedId) || null;
  const selectedDown = selected && isDown(selected);

  function choose(m) {
    setSent(null); setError(null);
    setSelectedId((cur) => (cur === m.id ? null : m.id));
    setPrefDate('');
    setFile(null);
    // Bring the form into view on small screens once a machine is picked.
    requestAnimationFrame(() => formRef.current?.scrollIntoView({ block: 'start' }));
  }

  async function onSubmit(e) {
    e.preventDefault();
    if (!selected) { setError('Choose a machine above before sending your request.'); return; }
    const form = e.currentTarget;
    const f = new FormData(form);
    const preferredDate = f.get('preferredDate');
    const guideId = f.get('guideId');
    if (!guideId) { setError('Choose your faculty guide before sending your request.'); return; }
    if (uploading) { setError('Wait for your file to finish uploading, then press Send request.'); return; }
    if (preferredDate && preferredDate < todayISO()) {
      setError('Your preferred date is in the past. Pick today or a later date.'); return;
    }
    setBusy(true); setError(null); setSent(null);
    try {
      const row = await submitRequest({
        machineId: selected.id,
        title: f.get('title'),
        purpose: f.get('purpose'),
        material: f.get('material'),
        quantity: f.get('quantity'),
        guideId,
        preferredDate,
        estHours: f.get('estHours'),
        fileUrl: file?.url,
        fileName: file?.name,
      });
      const g = (faculty || []).find((x) => x.id === guideId);
      setSent({ ref: row?.ref_code, guide: g?.full_name || g?.email, machine: `${selected.code} ${selected.name}` });
      form.reset();
      setSelectedId(null);
      setPrefDate('');
      setFile(null);
      setFormKey((k) => k + 1);
      onSent?.();
    } catch (err) {
      setError(`Your request was not sent: ${err.message}. Fix this and press Send request again.`);
    } finally { setBusy(false); }
  }

  return (
    <section aria-labelledby="st-new-h">
      <div className="section-head">
        <div>
          <h2 id="st-new-h">New request</h2>
          <p>Choose the machine your part needs. Machines under maintenance or out of service cannot take new jobs right now.</p>
        </div>
      </div>

      {sent && (
        <Notice kind="success" onDismiss={() => setSent(null)}>
          Request {sent.ref || ''} sent to {sent.guide || 'your faculty guide'} for approval. You can follow it under My requests below.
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
        {selected && !selectedDown && (
          <div className="st-compose">
            <MachineSchedule machine={selected} selectedDate={prefDate} onSelectDate={setPrefDate} onLevel={setPrefLevel} />
            <form key={formKey} className="panel st-form" onSubmit={onSubmit} aria-labelledby="st-form-h">
              <h3 id="st-form-h">Request time on {selected.code} {selected.name}</h3>
              {missingDetails && (
                <Notice kind="info">Add your registration number in Complete your details above so the in-charge knows whose job this is.</Notice>
              )}
              <Notice kind="error">{error}</Notice>

              <label className="field"><span>Job title</span>
                <input name="title" required maxLength={120} placeholder="e.g. Shaft for final-year project gearbox" />
              </label>
              <label className="field"><span>What you need made</span>
                <small>Describe the part, sizes and tolerances. Mention if you will bring a drawing.</small>
                <textarea name="purpose" required />
              </label>
              <FileDrop value={file} onChange={setFile} onBusyChange={setUploading} hintEmail={studentEmail} />
              <div className="field-row">
                <label className="field"><span>Material</span>
                  <input name="material" placeholder="e.g. Mild steel bar, 40 mm" />
                </label>
                <label className="field"><span>Quantity</span>
                  <input name="quantity" type="number" min="1" step="1" inputMode="numeric" defaultValue="1" />
                </label>
              </div>
              <label className="field"><span>Faculty guide</span>
                <small>Your guide approves the request first, then it goes to the workshop in-charge.</small>
                <select name="guideId" required defaultValue="" disabled={noFaculty || !!facError}>
                  <option value="" disabled>{facLoading ? 'Loading faculty' : 'Choose your faculty guide'}</option>
                  {(faculty || []).map((x) => (
                    <option key={x.id} value={x.id}>{x.full_name || x.email}{x.department ? `, ${x.department}` : ''}</option>
                  ))}
                </select>
              </label>
              {noFaculty && <Notice kind="error">No faculty accounts exist yet, so a request cannot be sent. Ask your faculty guide to sign up on the faculty page, then reload.</Notice>}
              {facError && <Notice kind="error">{`Could not load the faculty list: ${facError}. Reload the page to try again.`}</Notice>}
              <div className="field-row">
                <label className="field"><span>Preferred date</span>
                  <input name="preferredDate" type="date" min={todayISO()} value={prefDate} onChange={(e) => setPrefDate(e.target.value)} />
                </label>
                <label className="field"><span>Estimated machine hours</span>
                  <input name="estHours" type="number" min="0.5" max="99" step="0.5" inputMode="decimal" placeholder="e.g. 2" />
                </label>
              </div>
              {prefLevel === 'busy' && prefDate && (
                <Notice kind="info">{selected.code} is busy on that day. A green day is more likely to get a slot sooner. You can still send this date.</Notice>
              )}
              <div className="btn-row">
                <button className="btn btn-primary" disabled={busy || uploading || noFaculty || !!facError}>{busy ? 'Sending' : uploading ? 'Uploading file' : 'Send request'}</button>
                <button type="button" className="btn btn-quiet" onClick={() => { setSelectedId(null); setError(null); }}>Choose a different machine</button>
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
