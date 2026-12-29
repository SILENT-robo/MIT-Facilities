import { useCallback, useState } from 'react';
import RoleGate from '../../components/RoleGate.jsx';
import { TwoStepGate } from '../../components/TwoStep.jsx';
import Notice from '../../components/Notice.jsx';
import { useLiveQuery } from '../../hooks/useLiveQuery.js';
import { listRequests, listMachines, listOperators, listMachineOperators, listFaculty, markNoShow } from '../../lib/api.js';
import UsageLog from '../../components/UsageLog.jsx';
import Dialog from '../../components/Dialog.jsx';
import { todayISO } from '../../lib/format.js';
import { istDate } from './time.js';
import ReviewQueue from './ReviewQueue.jsx';
import ReviewDialog from './ReviewDialog.jsx';
import Calendar from './Calendar.jsx';
import Schedule from './Schedule.jsx';
import MachinesPanel from './MachinesPanel.jsx';
import StaffPanel from './StaffPanel.jsx';
import './InchargePage.css';

const REVIEW = ['pending_approval'];
const ACTIVE = ['scheduled', 'in_progress'];
// Students with this many no-shows drop to the bottom of the review queue.
export const NO_SHOW_LIMIT = 2;

export default function InchargePage({ session, profile }) {
  return (
    <RoleGate
      session={session}
      profile={profile}
      roles={['incharge', 'admin']}
      heading="Workshop in-charge"
      intro="Sign in with your staff account to review requests, schedule machine time and assign operators. Staff accounts are set up by the admin."
    >
      {(me) => <TwoStepGate key={me.id}><Workbench me={me} /></TwoStepGate>}
    </RoleGate>
  );
}

async function loadAll() {
  const [requests, machines, links] = await Promise.all([listRequests(), listMachines(), listMachineOperators()]);
  return { requests, machines, links };
}
async function loadPeople() {
  const [operators, faculty] = await Promise.all([listOperators(), listFaculty()]);
  return { operators, faculty };
}

const TABS = [
  { id: 'review', label: 'Requests to review' },
  { id: 'calendar', label: 'Calendar' },
  { id: 'schedule', label: 'Schedule' },
  { id: 'machines', label: 'Machines' },
  { id: 'operators', label: 'Operators' },
  { id: 'usage', label: 'Usage log' },
];

function Workbench({ me }) {
  const [tab, setTab] = useState('review');
  const [reviewing, setReviewing] = useState(null); // { request, mode }
  const [done, setDone] = useState(null);
  const work = useLiveQuery(loadAll, ['requests', 'machines', 'bookings', 'machine_operators']);
  // On its own channel: if live updates are not switched on for profiles, the rest must still get theirs.
  const people = useLiveQuery(loadPeople, ['profiles']);
  const data = work.data && people.data ? { ...work.data, ...people.data } : null;
  const error = work.error || people.error;
  const loading = !data && !error;
  const reload = () => Promise.all([work.reload(), people.reload()]);

  const requests = data?.requests || [];
  const machines = data?.machines || [];
  const operators = data?.operators || [];
  const links = data?.links || [];
  const faculty = data?.faculty || [];
  const waitingFaculty = requests
    .filter((r) => r.status === 'faculty_review')
    .sort((a, b) => new Date(a.updated_at) - new Date(b.updated_at));

  const noShows = new Map();
  requests.forEach((r) => r.status === 'no_show' && noShows.set(r.student_id, (noShows.get(r.student_id) || 0) + 1));
  const penalised = (r) => (noShows.get(r.student_id) || 0) >= NO_SHOW_LIMIT;
  // Oldest first, but students with repeated no-shows wait behind everyone else.
  const toReview = requests
    .filter((r) => REVIEW.includes(r.status))
    .sort((a, b) => (penalised(a) - penalised(b)) || (new Date(a.created_at) - new Date(b.created_at)));
  const [noShowing, setNoShowing] = useState(null);
  const [noShowBusy, setNoShowBusy] = useState(false);
  const [noShowErr, setNoShowErr] = useState(null);

  async function confirmNoShow(e) {
    e.preventDefault();
    const note = new FormData(e.currentTarget).get('note');
    setNoShowBusy(true); setNoShowErr(null);
    try {
      await markNoShow(noShowing.id, note);
      setDone(`${noShowing.ref_code} marked as a no-show. The student and their faculty guide have been told.`);
      setNoShowing(null);
      reload();
    } catch (err) { setNoShowErr(err.message); }
    finally { setNoShowBusy(false); }
  }
  const today = todayISO();
  const jobsToday = requests.filter((r) => ACTIVE.includes(r.status) && r.scheduled_start && istDate(r.scheduled_start) === today).length;
  const down = machines.filter((m) => m.active === false || m.status === 'maintenance' || m.status === 'out_of_service').length;

  // Stable so the shared Dialog does not re-run its focus effect on every live refresh.
  const closeReview = useCallback(() => setReviewing(null), []);

  function onReviewed(text) {
    setReviewing(null);
    setDone(text);
    reload();
  }

  return (
    <div className="ic">
      <div className="page-intro ic-intro">
        <h1>Workshop in-charge</h1>
        <p className="ic-glance" aria-live="polite">
          {loading ? 'Loading the workshop' : !data ? 'The workshop could not be loaded.' : (
            <>
              <strong>{toReview.length}</strong> {toReview.length === 1 ? 'request is' : 'requests are'} waiting for review,{' '}
              <strong>{jobsToday}</strong> {jobsToday === 1 ? 'job is' : 'jobs are'} on the schedule today and{' '}
              <strong>{down}</strong> {down === 1 ? 'machine is' : 'machines are'} down.
            </>
          )}
        </p>
      </div>

      {error && (
        <Notice kind="error">{data ? `Could not refresh just now, so this may be out of date: ${error}` : `Could not load the workshop: ${error}. It will try again on its own in a minute.`}</Notice>
      )}
      <Notice onDismiss={() => setDone(null)}>{done}</Notice>

      <div className="tabs" role="tablist" aria-label="In-charge sections">
        {TABS.map((t) => (
          <button
            key={t.id} type="button" role="tab" id={`ic-tab-${t.id}`}
            aria-selected={tab === t.id} aria-controls={`ic-panel-${t.id}`}
            onClick={() => setTab(t.id)}
          >
            {t.label}
            {t.id === 'review' && <span className="count">{toReview.length}</span>}
          </button>
        ))}
      </div>

      <div role="tabpanel" id={`ic-panel-${tab}`} aria-labelledby={`ic-tab-${tab}`}>
        {loading ? <p className="loading">Loading</p> : data && (
          <>
            {tab === 'review' && (
              <ReviewQueue requests={toReview} noShows={noShows} limit={NO_SHOW_LIMIT} waitingFaculty={waitingFaculty} faculty={faculty} onGuideChanged={(text) => { setDone(text); reload(); }} onReview={(r) => setReviewing({ request: r, mode: 'approve' })} />
            )}
            {tab === 'calendar' && (
              <Calendar requests={requests} machines={machines} onReschedule={(r) => setReviewing({ request: r, mode: 'approve', reschedule: true })} />
            )}
            {tab === 'schedule' && (
              <Schedule requests={requests} onReschedule={(r) => setReviewing({ request: r, mode: 'approve', reschedule: true })} onNoShow={(r) => { setNoShowErr(null); setNoShowing(r); }} />
            )}
            {tab === 'machines' && (
              <MachinesPanel machines={machines} requests={requests} operators={operators} links={links} reload={reload} />
            )}
            {tab === 'operators' && (
              <StaffPanel me={me} faculty={faculty} machines={machines} operators={operators} links={links} reload={reload} />
            )}
            {tab === 'usage' && <UsageLog requests={requests} scopeLabel="all machines" />}
          </>
        )}
      </div>

      {noShowing && (
        <Dialog title={`Mark ${noShowing.ref_code} as a no-show?`} onClose={() => !noShowBusy && setNoShowing(null)}>
          <p>{noShowing.student?.full_name || 'The student'} did not come for the slot. Their slot is freed, they and their faculty guide are told, and the no-show counts against them. After {NO_SHOW_LIMIT} no-shows, their requests wait behind everyone else's.</p>
          <Notice kind="error">{noShowErr}</Notice>
          <form onSubmit={confirmNoShow}>
            <label className="field"><span>Note (optional)</span><input name="note" maxLength={2000} placeholder="e.g. Waited 20 minutes, no reply on phone" /></label>
            <div className="btn-row">
              <button className="btn btn-danger" disabled={noShowBusy}>{noShowBusy ? 'Saving' : 'Mark as no-show'}</button>
              <button type="button" className="btn btn-quiet" onClick={() => setNoShowing(null)} disabled={noShowBusy}>Cancel</button>
            </div>
          </form>
        </Dialog>
      )}

      {reviewing && (
        <ReviewDialog
          request={reviewing.request}
          reschedule={!!reviewing.reschedule}
          requests={requests}
          machines={machines}
          operators={operators}
          links={links}
          onClose={closeReview}
          onDone={onReviewed}
        />
      )}
    </div>
  );
}
