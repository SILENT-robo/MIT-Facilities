import { useCallback, useState } from 'react';
import RoleGate from '../../components/RoleGate.jsx';
import { TwoStepGate, TwoStepSettings } from '../../components/TwoStep.jsx';
import Notice from '../../components/Notice.jsx';
import { useBookingRules } from '../../hooks/useBookingRules.js';
import { useLiveQuery } from '../../hooks/useLiveQuery.js';
import {
  amHeadIncharge, listFacilities, listFacilityIncharges, listFaculty, listHeadIncharges, listMachineOperators, listMachines,
  listNoShowStudents, listOperators, listRequests, markNoShow, operatorUpdateJob,
} from '../../lib/api.js';
import UsageLog from '../../components/UsageLog.jsx';
import { CompleteDialog, NoShowDialog, StopDialog } from '../../components/JobDialogs.jsx';
import { isDown } from '../../components/slots.js';
import { todayISO } from '../../lib/format.js';
import { shiftDate, toISO } from './time.js';
import ActivityLog from './ActivityLog.jsx';
import ReviewQueue from './ReviewQueue.jsx';
import ReviewDialog from './ReviewDialog.jsx';
import RulesPanel from './RulesPanel.jsx';
import FacilitiesPanel from './FacilitiesPanel.jsx';
import Calendar from './Calendar.jsx';
import Schedule from './Schedule.jsx';
import MachinesPanel from './MachinesPanel.jsx';
import StaffPanel from './StaffPanel.jsx';
import './InchargePage.css';

const ACTIVE = ['scheduled', 'in_progress'];
const BOOKED = ['scheduled', 'in_progress', 'completed', 'no_show'];

export default function InchargePage({ session, profile, refreshProfile }) {
  return (
    <RoleGate
      session={session}
      profile={profile}
      roles={['incharge', 'admin']}
      heading="Workshop in-charge"
      intro="Sign in with your staff account to review requests, schedule machine time and assign operators. Staff accounts are set up by the admin."
    >
      {(me) => <TwoStepGate key={me.id}><Workbench me={me} refreshProfile={refreshProfile} /></TwoStepGate>}
    </RoleGate>
  );
}

/** Machines and who runs what. Someone in charge of certain facilities only works with those. */
async function loadSetup(meId) {
  const [machines, links, facilities, incharges, head] = await Promise.all([
    listMachines(), listMachineOperators(), listFacilities(), listFacilityIncharges(), amHeadIncharge(),
  ]);
  const mine = new Set(incharges.filter((x) => x.profile_id === meId).map((x) => x.facility_id));
  const myFacilities = head ? facilities : facilities.filter((f) => mine.has(f.id));
  const ids = new Set(myFacilities.map((f) => f.id));
  return { head, links, incharges, facilities: myFacilities, machines: machines.filter((m) => ids.has(m.facility_id))
    // Carried along so that rooms are worded as rooms.
    .map((m) => ({ ...m, facility: myFacilities.find((f) => f.id === m.facility_id) })) };
}
async function loadPeople() {
  const [operators, faculty, heads] = await Promise.all([listOperators(), listFaculty(), listHeadIncharges()]);
  return { operators, faculty, heads };
}
/** What the queue and the line at the top need, and nothing else. */
async function loadQueue(today) {
  const [open, noShowStudents, todays] = await Promise.all([
    listRequests({ statuses: ['pending_approval', 'faculty_review'] }),
    listNoShowStudents(),
    listRequests({ statuses: ACTIVE, slotFrom: toISO(today, '00:00'), slotTo: toISO(shiftDate(today, 1), '00:00') }),
  ]);
  return { open, noShowStudents, jobsToday: todays.length };
}

// headOnly: the database lets only the head in-charge use these.
const TABS = [
  { id: 'review', label: 'Requests to review' },
  { id: 'calendar', label: 'Calendar' },
  { id: 'schedule', label: 'Schedule' },
  { id: 'machines', label: 'Machines' },
  { id: 'facilities', label: 'Facilities' },
  { id: 'staff', label: 'Staff', headOnly: true },
  { id: 'signin', label: 'Your sign-in', headOnly: false, notHead: true },
  { id: 'usage', label: 'Usage log' },
  { id: 'rules', label: 'Rules', headOnly: true },
  { id: 'activity', label: 'Activity', headOnly: true },
];

function Workbench({ me, refreshProfile }) {
  const [tab, setTab] = useState('review');
  const [reviewing, setReviewing] = useState(null); // { request, reschedule }
  const [done, setDone] = useState(null);
  const rules = useBookingRules();
  const today = todayISO();
  const setup = useLiveQuery(() => loadSetup(me.id), ['machines', 'machine_operators', 'facilities'], [me.id]);
  const queue = useLiveQuery(() => loadQueue(today), ['requests'], [today]);
  const people = useLiveQuery(loadPeople, ['profiles']);
  const data = setup.data && people.data ? { ...setup.data, ...people.data } : null;
  const error = setup.error || people.error || queue.error;
  const loading = (!data || !queue.data) && !error;
  const [version, setVersion] = useState(0); // goes up after every change made here
  const reload = () => { setVersion((n) => n + 1); return Promise.all([setup.reload(), people.reload(), queue.reload()]); };

  const machines = data?.machines || [];
  const open = queue.data?.open || [];
  const waitingFaculty = open
    .filter((r) => r.status === 'faculty_review')
    .sort((a, b) => new Date(a.updated_at) - new Date(b.updated_at));

  const noShows = new Map();
  (queue.data?.noShowStudents || []).forEach((id) => noShows.set(id, (noShows.get(id) || 0) + 1));
  const penalised = (r) => (noShows.get(r.student_id) || 0) >= rules.no_show_limit;
  // Oldest first, but students with repeated no-shows wait behind everyone else.
  const toReview = open
    .filter((r) => r.status === 'pending_approval')
    .sort((a, b) => (penalised(a) - penalised(b)) || (new Date(a.created_at) - new Date(b.created_at)));
  const [asking, setAsking] = useState(null); // { what: 'complete' | 'stop' | 'noShow', job }
  const [startingId, setStartingId] = useState(null);
  const [startErr, setStartErr] = useState(null);

  async function startJob(job) {
    setStartingId(job.id); setStartErr(null); setDone(null);
    try {
      await operatorUpdateJob(job.id, 'start');
      setDone(`${job.ref_code} started.`);
      await reload();
    } catch (e) { setStartErr(`Could not start ${job.ref_code}: ${e.message}`); }
    finally { setStartingId(null); }
  }
  // These throw on failure, and the dialog shows why.
  const finish = (text) => { setAsking(null); setStartErr(null); setDone(text); reload(); };
  const completeJob = async (job, note) => { await operatorUpdateJob(job.id, 'complete', note); finish(`${job.ref_code} marked complete. The student can see it is ready.`); };
  const stopJob = async (job, note) => { await operatorUpdateJob(job.id, 'stop', note); finish(`${job.ref_code} stopped. It is back on the review list for a new slot.`); };
  const noShow = async (job, note) => { await markNoShow(job.id, note); finish(`${job.ref_code} marked as a no-show. The student and their faculty guide have been told.`); };
  const closeAsking = () => setAsking(null);

  const jobsToday = queue.data?.jobsToday || 0;
  // Machines hidden from students (a lab that is not open, say) are not down.
  const down = machines.filter((m) => m.active !== false && isDown(m)).length;

  // Stable so the shared Dialog does not re-run its focus effect on every live refresh.
  const closeReview = useCallback(() => setReviewing(null), []);
  const reschedule = (r) => setReviewing({ request: r, reschedule: true });

  function onReviewed(text) {
    setReviewing(null);
    setDone(text);
    reload();
  }

  const tabs = TABS.filter((t) => (data?.head ? !t.notHead : !t.headOnly && (!t.notHead || data)));

  return (
    <div className="ic">
      <div className="page-intro ic-intro">
        <h1>Workshop in-charge</h1>
        <p className="ic-glance" aria-live="polite">
          {loading ? 'Loading the workshop' : !data || !queue.data ? 'The workshop could not be loaded.' : (
            <>
              <strong>{toReview.length}</strong> {toReview.length === 1 ? 'request is' : 'requests are'} waiting for review,{' '}
              <strong>{jobsToday}</strong> {jobsToday === 1 ? 'job is' : 'jobs are'} on the schedule today and{' '}
              <strong>{down}</strong> {down === 1 ? 'machine is' : 'machines are'} down.
            </>
          )}
        </p>
      </div>

      {error && (
        <Notice kind="error">{data && queue.data ? `Could not refresh just now, so this may be out of date: ${error}` : `Could not load the workshop: ${error}. It will try again on its own in a minute.`}</Notice>
      )}
      <Notice onDismiss={() => setDone(null)}>{done}</Notice>
      <Notice kind="error" onDismiss={() => setStartErr(null)}>{startErr}</Notice>

      <div className="tabs" role="tablist" aria-label="In-charge sections">
        {tabs.map((t) => (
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
            {tab === 'review' && queue.data && (
              <ReviewQueue requests={toReview} noShows={noShows} waitingFaculty={waitingFaculty} faculty={data.faculty} onGuideChanged={(text) => { setDone(text); reload(); }} onReview={(r) => setReviewing({ request: r })} />
            )}
            {tab === 'calendar' && (
              <Calendar version={version} machines={machines} facilities={data.facilities} onReschedule={reschedule} />
            )}
            {tab === 'schedule' && (
              <Schedule version={version} machines={machines} startingId={startingId} onReschedule={reschedule} onStart={startJob}
                onNoShow={(job) => setAsking({ what: 'noShow', job })} onComplete={(job) => setAsking({ what: 'complete', job })} onStop={(job) => setAsking({ what: 'stop', job })} />
            )}
            {tab === 'machines' && (
              <MachinesPanel machines={machines} facilities={data.facilities} operators={data.operators} links={data.links} reload={reload} />
            )}
            {tab === 'facilities' && (
              <FacilitiesPanel me={me} head={data.head} facilities={data.facilities} incharges={data.incharges} machines={machines} reload={reload} />
            )}
            {tab === 'staff' && (
              <StaffPanel me={me} heads={data.heads} refreshProfile={refreshProfile} faculty={data.faculty} machines={machines} operators={data.operators} links={data.links} reload={reload} />
            )}
            {tab === 'signin' && <TwoStepSettings heading="Your sign-in" />}
            {tab === 'usage' && <UsageTab scopeLabel={data.head ? 'all facilities' : data.facilities.map((f) => f.name).join(', ')} />}
            {tab === 'rules' && <RulesPanel />}
            {tab === 'activity' && <ActivityLog />}
          </>
        )}
      </div>

      {asking?.what === 'complete' && <CompleteDialog size="sm" job={asking.job} onClose={closeAsking} onConfirm={completeJob} />}
      {asking?.what === 'stop' && <StopDialog size="sm" job={asking.job} onClose={closeAsking} onConfirm={stopJob} />}
      {asking?.what === 'noShow' && <NoShowDialog size="sm" job={asking.job} onClose={closeAsking} onConfirm={noShow} />}

      {reviewing && data && (
        <ReviewDialog
          request={reviewing.request}
          reschedule={!!reviewing.reschedule}
          facilities={data.facilities}
          machines={machines}
          operators={data.operators}
          links={data.links}
          onClose={closeReview}
          onDone={onReviewed}
        />
      )}
    </div>
  );
}

/** Loads only the dates the usage log shows. */
function UsageTab({ scopeLabel }) {
  const [range, setRange] = useState(null);
  const { data, error } = useLiveQuery(
    async () => (range ? listRequests({ statuses: BOOKED, slotFrom: toISO(range.from, '00:00'), slotTo: toISO(shiftDate(range.to, 1), '00:00') }) : null),
    ['requests'], [range?.from, range?.to],
  );
  return (
    <>
      {error && <Notice kind="error">{data ? `Could not refresh the usage log just now, so it may be out of date: ${error}` : `Could not load the usage log: ${error}. It will try again on its own in a minute.`}</Notice>}
      <UsageLog requests={data || []} loading={!data} onRangeChange={setRange} scopeLabel={scopeLabel} />
    </>
  );
}
