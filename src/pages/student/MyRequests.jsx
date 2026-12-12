import { useCallback, useState } from 'react';
import { cancelRequest, resubmitRequest } from '../../lib/api.js';
import { fmtDate, fmtSlot, todayISO } from '../../lib/format.js';
import StatusLamp, { toneOf } from '../../components/StatusLamp.jsx';
import Notice from '../../components/Notice.jsx';
import Dialog from '../../components/Dialog.jsx';
import FileDrop from '../../components/FileDrop.jsx';
import FileLink from '../../components/FileLink.jsx';
import { requestProfile } from '../../lib/requestProfiles.js';

const FINISHED = ['completed', 'rejected', 'cancelled', 'no_show'];
const CANCELLABLE = ['faculty_review', 'pending_approval', 'changes_requested', 'scheduled'];

export default function MyRequests({ data, error, loading, reload }) {
  const [tab, setTab] = useState('active');
  const [cancelling, setCancelling] = useState(null);
  const [resubmitting, setResubmitting] = useState(null);
  const [done, setDone] = useState(null);

  const all = data || [];
  const active = all.filter((r) => !FINISHED.includes(r.status));
  const finished = all.filter((r) => FINISHED.includes(r.status));
  const list = tab === 'active' ? active : finished;

  const closeCancel = useCallback(() => setCancelling(null), []);
  const closeResubmit = useCallback(() => setResubmitting(null), []);

  return (
    <section aria-labelledby="st-mine-h">
      <div className="section-head">
        <div>
          <h2 id="st-mine-h">My requests</h2>
          <p>Updates appear here as soon as your faculty guide, the in-charge or the operator acts on a job.</p>
        </div>
      </div>

      {done && <Notice kind="success" onDismiss={() => setDone(null)}>{done}</Notice>}
      {error && <Notice kind="error">{`Could not load your requests: ${error}. Reload the page to try again.`}</Notice>}

      <div className="tabs" role="tablist" aria-label="Filter requests">
        <button type="button" role="tab" aria-selected={tab === 'active'} onClick={() => setTab('active')}>
          Active<span className="count">{active.length}</span>
        </button>
        <button type="button" role="tab" aria-selected={tab === 'finished'} onClick={() => setTab('finished')}>
          Finished<span className="count">{finished.length}</span>
        </button>
      </div>

      {loading && <p className="loading">Loading your requests</p>}
      {!loading && !error && list.length === 0 && (
        tab === 'active' ? (
          <div className="empty">
            <h3>You have no open requests</h3>
            <p>Choose a machine under New request and send the details of the part you need. It will show up here while it is reviewed and made.</p>
          </div>
        ) : (
          <div className="empty">
            <h3>Nothing finished yet</h3>
            <p>Completed, rejected and cancelled requests move here so you keep a record of them.</p>
          </div>
        )
      )}

      <div className="st-jobs">
        {list.map((r) => (
          <RequestCard
            key={r.id}
            r={r}
            onCancel={() => setCancelling(r)}
            onResubmit={() => setResubmitting(r)}
          />
        ))}
      </div>

      {cancelling && (
        <CancelDialog
          request={cancelling}
          onClose={closeCancel}
          onDone={(msg) => { setCancelling(null); setDone(msg); reload(); }}
        />
      )}
      {resubmitting && (
        <ResubmitDialog
          request={resubmitting}
          onClose={closeResubmit}
          onDone={(msg) => { setResubmitting(null); setDone(msg); reload(); }}
        />
      )}
    </section>
  );
}

function RequestCard({ r, onCancel, onResubmit }) {
  const scheduled = r.scheduled_start && ['scheduled', 'in_progress', 'completed', 'no_show'].includes(r.status);
  const guideName = r.guide?.full_name || r.faculty_guide;
  const operatorName = r.operator?.full_name || r.operator?.email;
  return (
    <article className={`job ${toneOf(r.status)}`} aria-labelledby={`st-job-${r.id}`}>
      <div className="st-job-main">
        <span className="job-ref">{r.ref_code}</span>
        <h3 className="job-title" id={`st-job-${r.id}`}>{r.title}</h3>
        <div className="job-meta">
          {r.machine && <span>{r.machine.code} {r.machine.name}</span>}
          <span>Sent {fmtDate(r.created_at)}</span>
          {r.preferred_date && <span>Preferred {fmtDate(r.preferred_date)}</span>}
          {guideName && <span>Guide {guideName}</span>}
          {r.quantity && <span>{requestProfile(r.machine).quantity.label} {r.quantity}</span>}
        </div>
        {r.file_url && <p className="st-slot-line"><strong>File:</strong> <FileLink r={r} /></p>}
        {scheduled && (
          <p className="st-slot-line">
            <strong>Machine time:</strong> {fmtSlot(r.scheduled_start, r.scheduled_end)}
            {operatorName ? `, with ${operatorName}` : r.operator_id ? ', operator assigned' : ''}
          </p>
        )}
        {r.status === 'completed' && (
          <p className="st-slot-line">Finished {fmtDate(r.completed_at)}. Collect your part from the machine shop.</p>
        )}
        {r.status === 'no_show' && (
          <p className="st-slot-line">Marked as a no-show on {fmtDate(r.no_show_at)}. Repeated no-shows move your future requests down the queue, so cancel early if you cannot make a slot.</p>
        )}
        {r.faculty_note && <p className="job-note"><strong>Faculty guide:</strong> {r.faculty_note}</p>}
        {r.incharge_note && <p className="job-note"><strong>In-charge:</strong> {r.incharge_note}</p>}
        {r.operator_note && <p className="job-note"><strong>Operator:</strong> {r.operator_note}</p>}
      </div>
      <div className="st-job-status"><StatusLamp status={r.status} /></div>
      {(CANCELLABLE.includes(r.status)) && (
        <div className="job-actions btn-row">
          {r.status === 'changes_requested' && (
            <button type="button" className="btn btn-primary btn-sm" onClick={onResubmit}>Update and resubmit</button>
          )}
          <button type="button" className="btn btn-danger btn-sm" onClick={onCancel}>Cancel request</button>
        </div>
      )}
    </article>
  );
}

function CancelDialog({ request, onClose, onDone }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  async function confirm() {
    setBusy(true); setError(null);
    try {
      await cancelRequest(request.id);
      onDone(`Request ${request.ref_code} cancelled.`);
    } catch (err) {
      setError(`It was not cancelled: ${err.message}. Reload the page to see its latest status.`);
      setBusy(false);
    }
  }
  return (
    <Dialog title={`Cancel request ${request.ref_code}?`} onClose={onClose}>
      <p>
        {request.title} will be withdrawn
        {request.status === 'scheduled' ? ' and its booked machine time released' : ''}. You cannot undo this; you would need to send a new request.
      </p>
      <Notice kind="error">{error}</Notice>
      <div className="btn-row">
        <button type="button" className="btn btn-quiet" onClick={onClose}>Keep request</button>
        <button type="button" className="btn btn-danger" onClick={confirm} disabled={busy}>{busy ? 'Cancelling' : 'Cancel request'}</button>
      </div>
    </Dialog>
  );
}

function ResubmitDialog({ request, onClose, onDone }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const minDate = todayISO();
  const prefDefault = request.preferred_date && request.preferred_date >= minDate ? request.preferred_date : '';
  const initialFile = request.file_url ? { url: request.file_url, name: request.file_name } : null;
  const [file, setFile] = useState(initialFile);
  const [uploading, setUploading] = useState(false);
  const prof = requestProfile(request.machine);

  async function onSubmit(e) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const preferredDate = f.get('preferredDate');
    if (preferredDate && preferredDate < minDate) { setError('Your preferred date is in the past. Pick today or a later date.'); return; }
    if (uploading) { setError('Wait for your file to finish uploading.'); return; }
    setBusy(true); setError(null);
    try {
      await resubmitRequest(request.id, {
        purpose: f.get('purpose'),
        material: f.get('material'),
        preferredDate,
        estHours: f.get('estHours'),
        file: file?.url === initialFile?.url ? undefined : file,
      });
      onDone(`Request ${request.ref_code} sent back to the workshop in-charge.`);
    } catch (err) {
      setError(`It was not resubmitted: ${err.message}. Fix this and try again.`);
      setBusy(false);
    }
  }

  return (
    <Dialog title={`Update ${request.ref_code}`} onClose={onClose}>
      {request.incharge_note && (
        <p className="job-note"><strong>The in-charge asked:</strong> {request.incharge_note}</p>
      )}
      <Notice kind="error">{error}</Notice>
      <form onSubmit={onSubmit} className="st-dialog-form">
        <label className="field"><span>{prof.purposeLabel}</span>
          <textarea name="purpose" required defaultValue={request.purpose || ''} />
        </label>
        <label className="field"><span>{prof.detail.label}</span>
          <input name="material" defaultValue={request.material || ''} placeholder={prof.detail.placeholder} />
        </label>
        <FileDrop value={file} onChange={setFile} onBusyChange={setUploading}
          label={prof.file.label} what={prof.file.what} accept={prof.file.accept} />
        <div className="field-row">
          <label className="field"><span>Preferred date</span>
            <input name="preferredDate" type="date" min={minDate} defaultValue={prefDefault} />
          </label>
          <label className="field"><span>{prof.hoursLabel}</span>
            <input name="estHours" type="number" min="0.5" max="99" step="0.5" inputMode="decimal" defaultValue={request.est_hours ?? ''} />
          </label>
        </div>
        <div className="btn-row">
          <button className="btn btn-primary" disabled={busy || uploading}>{busy ? 'Sending' : 'Resubmit request'}</button>
          <button type="button" className="btn btn-quiet" onClick={onClose}>Close without changes</button>
        </div>
      </form>
    </Dialog>
  );
}
