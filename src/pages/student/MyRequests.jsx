import { useCallback, useState } from 'react';
import { cancelRequest, listFaculty, listMySlotOffers, listRequests, respondSlotOffer, resubmitRequest } from '../../lib/api.js';
import { fmtDate, fmtDateTime, todayISO } from '../../lib/format.js';
import { addDays } from '../../lib/availability.js';
import { useLiveQuery } from '../../hooks/useLiveQuery.js';
import { slotLabel } from '../../components/slots.js';
import StatusLamp, { toneOf } from '../../components/StatusLamp.jsx';
import Notice from '../../components/Notice.jsx';
import Dialog from '../../components/Dialog.jsx';
import FileDrop from '../../components/FileDrop.jsx';
import FileLink from '../../components/FileLink.jsx';
import FacultyPicker from './FacultyPicker.jsx';
import SeenNotice from './SeenNotice.jsx';
import { useGrowingList } from './useGrowingList.js';

const FINISHED = ['completed', 'rejected', 'cancelled', 'no_show'];
const CANCELLABLE = ['faculty_review', 'pending_approval', 'changes_requested', 'scheduled'];
const FINISHED_STEP = 50;

const slotStarted = (r) => r.status === 'scheduled' && r.scheduled_start && new Date(r.scheduled_start) <= new Date();

/** active: the live query for open requests, shared with the rest of the page. reload() refreshes those and the projects. */
export default function MyRequests({ studentId, active: activeQuery, rules, places, projects, reload: reloadPage, onChooseGuide }) {
  const ownRequests = { table: 'requests', filter: `student_id=eq.${studentId}` };
  const finishedQuery = useGrowingList(
    (limit) => listRequests({ studentId, statuses: FINISHED, limit }), FINISHED_STEP, [ownRequests], [studentId]);
  const offers = useLiveQuery(listMySlotOffers, ['slot_offers', 'requests'], [studentId]);
  const [tab, setTab] = useState('active');
  const [cancelling, setCancelling] = useState(null);
  const [resubmitting, setResubmitting] = useState(null);
  const [done, setDone] = useState(null);

  const active = activeQuery.data || [];
  const finished = finishedQuery.data || [];
  const list = tab === 'active' ? active : finished;
  const { data, error, loading } = tab === 'active' ? activeQuery : finishedQuery;
  const reload = () => Promise.all([reloadPage(), finishedQuery.reload(), offers.reload()]);
  const offerFor = (r) => offers.data?.find((o) => o.request_id === r.id && new Date(o.expires_at) > new Date());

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

      <SeenNotice note={done} onDismiss={() => setDone(null)} />
      {error && <Notice kind="error">{data ? `Could not refresh your requests just now, so they may be out of date: ${error}` : `Could not load your requests: ${error}. It will try again on its own in a minute.`}</Notice>}
      {offers.error && active.some((r) => r.status === 'scheduled') && <Notice kind="error">{`Could not check for earlier slots: ${offers.error}`}</Notice>}

      <div className="tabs" role="tablist" aria-label="Filter requests">
        <button type="button" role="tab" aria-selected={tab === 'active'} onClick={() => setTab('active')}>
          Active<span className="count">{active.length}</span>
        </button>
        <button type="button" role="tab" aria-selected={tab === 'finished'} onClick={() => setTab('finished')}>
          Finished<span className="count">{finished.length}{finishedQuery.hasMore ? '+' : ''}</span>
        </button>
      </div>

      {loading && <p className="loading">Loading your requests</p>}
      {!loading && !error && list.length === 0 && (
        tab === 'active' ? (
          <div className="empty">
            <h3>You have no open requests</h3>
            <p>Choose what you need under New request and send the details. It will show up here while it is reviewed and scheduled.</p>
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
            rules={rules}
            place={places.of(r.machine_id)}
            offer={offerFor(r)}
            project={projects?.find((p) => p.id === r.project_id)}
            onChooseGuide={onChooseGuide}
            onAnswered={(note) => { setDone(note); reload(); }}
            onCancel={() => setCancelling(r)}
            onResubmit={() => setResubmitting(r)}
          />
        ))}
      </div>
      {tab === 'finished' && finishedQuery.hasMore && (
        <button type="button" className="btn st-more" onClick={finishedQuery.showMore} disabled={finishedQuery.loadingMore}>
          {finishedQuery.loadingMore ? 'Loading' : 'Show more'}
        </button>
      )}

      {cancelling && (
        <CancelDialog
          request={cancelling}
          rules={rules}
          onClose={closeCancel}
          onDone={(msg) => { setCancelling(null); setDone({ text: msg }); reload(); }}
        />
      )}
      {resubmitting && (
        <ResubmitDialog
          request={resubmitting}
          place={places.of(resubmitting.machine_id)}
          rules={rules}
          onClose={closeResubmit}
          onDone={(msg) => { setResubmitting(null); setDone({ text: msg }); reload(); }}
        />
      )}
    </section>
  );
}

/** When a request that was sent back and left alone is cancelled by the portal. */
const staleOn = (r, rules) => new Date(new Date(r.updated_at).getTime() + rules.stale_days * 864e5);

/** What to do once it is completed: a part to pick up, a lab session that is over, or a room booking. */
function finishedText(r, { facility, room, profile }) {
  if (room) return `This booking finished on ${fmtDate(r.completed_at)}.`;
  if (profile(r.machine).key !== 'workshop') return `Finished ${fmtDate(r.completed_at)}. Your session is done.`;
  return `Finished ${fmtDate(r.completed_at)}. Collect your part ${facility && facility.slug !== 'machine-shop' ? `at ${facility.name}${facility.location_text ? `, ${facility.location_text}` : ''}` : 'from the machine shop'}.`;
}

function RequestCard({ r, rules, place, offer, project, onChooseGuide, onAnswered, onCancel, onResubmit }) {
  const scheduled = r.scheduled_start && ['scheduled', 'in_progress', 'completed', 'no_show'].includes(r.status);
  const guideName = r.guide?.full_name || r.faculty_guide;
  const canCancel = CANCELLABLE.includes(r.status) && !slotStarted(r);
  const operatorName = r.operator?.full_name || r.operator?.email;
  const needsGuide = r.status === 'changes_requested' && project?.needs_guide;
  const projectTitle = project?.title || r.project?.title;
  return (
    <article className={`job ${toneOf(r.status)}`} aria-labelledby={`st-job-${r.id}`}>
      <div className="st-job-main">
        <span className="job-ref">{r.ref_code}</span>
        <h3 className="job-title" id={`st-job-${r.id}`}>{r.title}</h3>
        <div className="job-meta">
          {projectTitle && <span>Project {projectTitle}</span>}
          {r.machine && <span>{r.machine.code} {r.machine.name}</span>}
          <span>Sent {fmtDate(r.created_at)}</span>
          {r.preferred_date && <span>Preferred {fmtDate(r.preferred_date)}</span>}
          {guideName && <span>Guide {guideName}</span>}
          {r.quantity && <span>{place.profile(r.machine).quantity.label} {r.quantity}</span>}
        </div>
        {r.file_url && <p className="st-slot-line"><strong>File:</strong> <FileLink r={r} /></p>}
        {scheduled && (
          <p className="st-slot-line">
            <strong>{place.room ? 'Booked:' : 'Machine time:'}</strong> {slotLabel(r.scheduled_start, r.scheduled_end)}
            {operatorName ? `, with ${operatorName}` : r.operator_id ? ', operator assigned' : ''}
            {!r.operator_id && !place.room && place.selfService && ['scheduled', 'in_progress'].includes(r.status) && '. No operator needed.'}
          </p>
        )}
        {offer && r.status === 'scheduled' && <SlotOffer key={offer.id} r={r} offer={offer} onAnswered={onAnswered} />}
        {r.status === 'changes_requested' && (
          <p className="st-slot-line">
            {needsGuide ? 'The project needs a new faculty guide before you can send this again. ' : ''}
            If you do not send your changes by {fmtDate(staleOn(r, rules))}, this request is cancelled automatically.
          </p>
        )}
        {r.status === 'completed' && (
          <p className="st-slot-line">{finishedText(r, place)}</p>
        )}
        {r.late_cancel && (
          <p className="st-slot-line"><strong>Cancelled late:</strong> too close to the start of the slot.</p>
        )}
        {slotStarted(r) && (
          <p className="st-slot-line">{r.operator_id
            ? 'Your slot has started. If you cannot come, speak to the operator or the workshop in-charge.'
            : new Date(r.scheduled_end) <= new Date()
              ? 'Your slot is over. This moves to Finished on its own about a day later.'
              : 'Your slot has started. If you cannot come, tell the in-charge.'}</p>
        )}
        {r.status === 'no_show' && (
          <p className="st-slot-line">Marked as a no-show on {fmtDate(r.no_show_at)}. After {rules.no_show_limit} missed slots within {rules.no_show_window_days} days, new requests are paused for {rules.no_show_pause_days} days, for you and for the project. Cancel early if you cannot make a slot.</p>
        )}
        {r.faculty_note && <p className="job-note"><strong>Faculty guide:</strong> {r.faculty_note}</p>}
        {r.incharge_note && <p className="job-note"><strong>In-charge:</strong> {r.incharge_note}</p>}
        {r.operator_note && <p className="job-note"><strong>Operator:</strong> {r.operator_note}</p>}
      </div>
      <div className="st-job-status"><StatusLamp status={r.status} /></div>
      {canCancel && (
        <div className="job-actions btn-row">
          {needsGuide && (
            <button type="button" className="btn btn-primary btn-sm" onClick={() => onChooseGuide(project.id)}>
              {project.created_by === r.student_id ? 'Choose a new guide' : 'Go to the project'}
            </button>
          )}
          {r.status === 'changes_requested' && !needsGuide && (
            <button type="button" className="btn btn-primary btn-sm" onClick={onResubmit}>Update and resubmit</button>
          )}
          <button type="button" className="btn btn-danger btn-sm" onClick={onCancel}>Cancel request</button>
        </div>
      )}
    </article>
  );
}

/** An earlier slot the student may move to. Answering is final, so both slots are spelled out. */
function SlotOffer({ r, offer, onAnswered }) {
  const [busy, setBusy] = useState(null); // 'take' | 'keep'
  const [error, setError] = useState(null);
  const now = slotLabel(r.scheduled_start, r.scheduled_end);
  const earlier = slotLabel(offer.starts_at, offer.ends_at);

  async function answer(take) {
    setBusy(take ? 'take' : 'keep'); setError(null);
    try {
      const result = await respondSlotOffer(offer.id, take);
      onAnswered(result === 'accepted' ? { text: `${r.ref_code} is moved to ${earlier}.` }
        : result === 'declined' ? { text: `${r.ref_code} stays at ${now}.` }
          : { kind: 'info', text: `That earlier slot is no longer free. ${r.ref_code} has not been moved. Its current slot is shown below.` });
    } catch (err) {
      setError({ kind: 'error', text: `Your answer was not saved: ${err.message}. Try again.` });
      setBusy(null);
    }
  }

  return (
    <section className="st-offer" aria-label={`Earlier slot for ${r.ref_code}`}>
      <h4>An earlier slot is free</h4>
      <p><strong>{earlier}</strong>, instead of {now}.</p>
      <p>You can take it until {fmtDateTime(offer.expires_at)}. If you take it, you give up your current slot. If you do nothing, you keep your current slot.</p>
      <SeenNotice note={error} />
      <div className="btn-row">
        <button type="button" className="btn btn-primary btn-sm" onClick={() => answer(true)} disabled={!!busy}>{busy === 'take' ? 'Moving' : 'Take this slot'}</button>
        <button type="button" className="btn btn-sm" onClick={() => answer(false)} disabled={!!busy}>{busy === 'keep' ? 'Saving' : 'Keep my slot'}</button>
      </div>
    </section>
  );
}

function CancelDialog({ request, rules, onClose, onDone }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const late = request.status === 'scheduled' && request.scheduled_start
    && new Date(request.scheduled_start) - Date.now() < rules.late_cancel_hours * 36e5;
  async function confirm() {
    setBusy(true); setError(null);
    try {
      await cancelRequest(request.id);
      onDone(`Request ${request.ref_code} cancelled.`);
    } catch (err) {
      setError({ kind: 'error', text: `It was not cancelled: ${err.message}. Reload the page to see its latest status.` });
      setBusy(false);
    }
  }
  return (
    <Dialog title={`Cancel request ${request.ref_code}?`} onClose={() => !busy && onClose()}>
      <p>
        {request.title} will be withdrawn
        {request.status === 'scheduled' ? ' and its booked time released' : ''}. You cannot undo this; you would need to send a new request.
      </p>
      {late && (
        <Notice kind="info">Your slot is less than {rules.late_cancel_hours} hours away, so this will be recorded as a late cancellation.</Notice>
      )}
      <SeenNotice note={error} />
      <div className="btn-row">
        <button type="button" className="btn btn-quiet" onClick={onClose} disabled={busy}>Keep request</button>
        <button type="button" className="btn btn-danger" onClick={confirm} disabled={busy}>{busy ? 'Cancelling' : 'Cancel request'}</button>
      </div>
    </Dialog>
  );
}

function ResubmitDialog({ request, place, rules, onClose, onDone }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const minDate = todayISO();
  const maxDate = addDays(minDate, rules.booking_horizon_days);
  const fail = (text) => setError({ kind: 'error', text });
  // The guide lost their faculty access, so the student has to name someone else. Only for requests
  // from before projects: on a project, the new guide is chosen on the project.
  const lostGuide = !request.project_id && !request.guide_id && !request.guide_email;
  const [guide, setGuide] = useState(null);
  const prefDefault = request.preferred_date && request.preferred_date >= minDate && request.preferred_date <= maxDate ? request.preferred_date : '';
  const initialFile = request.file_url ? { url: request.file_url, name: request.file_name } : null;
  const [file, setFile] = useState(initialFile);
  const [uploading, setUploading] = useState(false);
  const [fileInvalid, setFileInvalid] = useState(false);
  const prof = place.profile(request.machine);

  async function onSubmit(e) {
    e.preventDefault();
    if (busy || uploading || fileInvalid) return;
    const f = new FormData(e.currentTarget);
    const preferredDate = f.get('preferredDate');
    if (preferredDate && preferredDate < minDate) { fail('Your preferred date is in the past. Pick today or a later date.'); return; }
    if (preferredDate && preferredDate > maxDate) { fail(`Choose a preferred date within the next ${rules.booking_horizon_days} days, up to ${fmtDate(maxDate)}.`); return; }
    if (lostGuide && !guide) { fail('Choose your faculty guide before sending this again.'); return; }
    setBusy(true); setError(null);
    try {
      await resubmitRequest(request.id, {
        quantity: f.get('quantity'),
        purpose: f.get('purpose'),
        material: f.get('material'),
        preferredDate,
        estHours: f.get('estHours'),
        file: file?.url === initialFile?.url ? undefined : file,
        guideEmail: lostGuide ? guide.email : undefined,
      });
      const name = lostGuide ? guide.name : request.guide?.full_name || request.faculty_guide;
      onDone(`Request ${request.ref_code} sent to ${name || 'your faculty guide'} for approval. After that it goes to the ${place.room ? 'in-charge' : 'workshop in-charge'}.`);
    } catch (err) {
      fail(`It was not resubmitted: ${err.message}. Fix this and try again.`);
      setBusy(false);
    }
  }

  return (
    <Dialog title={`Update ${request.ref_code}`} onClose={() => !busy && onClose()}>
      {request.faculty_note && (
        <p className="job-note"><strong>Your faculty guide wrote:</strong> {request.faculty_note}</p>
      )}
      {request.incharge_note && (
        <p className="job-note"><strong>The in-charge wrote:</strong> {request.incharge_note}</p>
      )}
      <form onSubmit={onSubmit} className="st-dialog-form">
        {lostGuide && <NewGuideField value={guide} onChange={setGuide} disabled={busy} />}
        <label className="field"><span>{prof.purposeLabel}</span>
          <textarea name="purpose" required maxLength={5000} defaultValue={request.purpose || ''} />
        </label>
        {prof.detail && (
          <label className="field"><span>{prof.detail.label}</span>
            <input name="material" maxLength={500} defaultValue={request.material || ''} placeholder={prof.detail.placeholder} />
          </label>
        )}
        <label className="field"><span>{prof.quantity.label}</span>
          <input name="quantity" type="number" min="1" max={prof.quantity.max} step="1" inputMode="numeric" defaultValue={request.quantity ?? ''} />
        </label>
        <FileDrop value={file} onChange={setFile} onBusyChange={setUploading} onInvalidChange={setFileInvalid}
          label={prof.file.label} what={prof.file.what} accept={prof.file.accept} />
        <div className="field-row">
          <label className="field"><span>Preferred date</span>
            <input name="preferredDate" type="date" min={minDate} max={maxDate} defaultValue={prefDefault} />
          </label>
          <label className="field"><span>{prof.hoursLabel}</span>
            <input name="estHours" type="number" min="0.5" max="99" step="0.5" inputMode="decimal" defaultValue={request.est_hours ?? ''} />
          </label>
        </div>
        <p className="st-muted">Your faculty guide approves the changes first, then the request goes to the {place.room ? 'in-charge' : 'workshop in-charge'}.</p>
        <SeenNotice note={error} />
        {fileInvalid && <p className="st-hint" role="status">Fix or clear the file link above to send this.</p>}
        <div className="btn-row">
          <button className="btn btn-primary" disabled={busy || uploading || fileInvalid}>{busy ? 'Sending' : uploading ? 'Uploading file' : 'Resubmit request'}</button>
          <button type="button" className="btn btn-quiet" onClick={onClose} disabled={busy}>Close without changes</button>
        </div>
      </form>
    </Dialog>
  );
}

/** Shown only when the request no longer has a guide who can approve it. */
function NewGuideField({ value, onChange, disabled }) {
  const { data: faculty, loading, error } = useLiveQuery(listFaculty, ['profiles']);
  return (
    <div className="field">
      <span>Choose a new faculty guide</span>
      <small>Your earlier guide can no longer approve this request, so choose someone else.</small>
      <FacultyPicker accounts={faculty} accountsLoading={loading} value={value?.key || null} onChange={onChange} disabled={disabled} />
      {error && !faculty && <Notice kind="error">{`Could not check who is on the portal: ${error}. You can still choose from the list.`}</Notice>}
    </div>
  );
}
