import { useCallback, useState } from 'react';
import RoleGate from '../../components/RoleGate.jsx';
import Notice from '../../components/Notice.jsx';
import { useLiveQuery } from '../../hooks/useLiveQuery.js';
import { listRequests, listMachines, listOperators, listMachineOperators, listFaculty } from '../../lib/api.js';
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

export default function InchargePage({ session, profile }) {
  return (
    <RoleGate
      session={session}
      profile={profile}
      roles={['incharge', 'admin']}
      heading="Workshop in-charge"
      intro="Sign in with your staff account to review requests, schedule machine time and assign operators. Staff accounts are set up by the admin."
    >
      {(me) => <Workbench me={me} />}
    </RoleGate>
  );
}

async function loadAll() {
  const [requests, machines, operators, links, faculty] = await Promise.all([
    listRequests(), listMachines(), listOperators(), listMachineOperators(), listFaculty(),
  ]);
  return { requests, machines, operators, links, faculty };
}

const TABS = [
  { id: 'review', label: 'Requests to review' },
  { id: 'calendar', label: 'Calendar' },
  { id: 'schedule', label: 'Schedule' },
  { id: 'machines', label: 'Machines' },
  { id: 'operators', label: 'Operators' },
];

function Workbench({ me }) {
  const [tab, setTab] = useState('review');
  const [reviewing, setReviewing] = useState(null); // { request, mode }
  const [done, setDone] = useState(null);
  const { data, error, loading, reload } = useLiveQuery(
    loadAll, ['requests', 'machines', 'bookings', 'machine_operators'],
  );

  const requests = data?.requests || [];
  const machines = data?.machines || [];
  const operators = data?.operators || [];
  const links = data?.links || [];
  const faculty = data?.faculty || [];
  const waitingFaculty = requests.filter((r) => r.status === 'faculty_review').length;

  const toReview = requests
    .filter((r) => REVIEW.includes(r.status))
    .sort((a, b) => new Date(a.created_at) - new Date(b.created_at));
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
          {loading ? 'Loading the workshop' : (
            <>
              <strong>{toReview.length}</strong> {toReview.length === 1 ? 'request is' : 'requests are'} waiting for review,{' '}
              <strong>{jobsToday}</strong> {jobsToday === 1 ? 'job is' : 'jobs are'} on the schedule today and{' '}
              <strong>{down}</strong> {down === 1 ? 'machine is' : 'machines are'} down.
            </>
          )}
        </p>
      </div>

      {error && <Notice kind="error">{error}</Notice>}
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
        {loading ? <p className="loading">Loading</p> : (
          <>
            {tab === 'review' && (
              <ReviewQueue requests={toReview} waitingFaculty={waitingFaculty} onReview={(r) => setReviewing({ request: r, mode: 'approve' })} />
            )}
            {tab === 'calendar' && (
              <Calendar requests={requests} machines={machines} onReschedule={(r) => setReviewing({ request: r, mode: 'approve', reschedule: true })} />
            )}
            {tab === 'schedule' && (
              <Schedule requests={requests} onReschedule={(r) => setReviewing({ request: r, mode: 'approve', reschedule: true })} />
            )}
            {tab === 'machines' && (
              <MachinesPanel machines={machines} operators={operators} links={links} reload={reload} />
            )}
            {tab === 'operators' && (
              <StaffPanel me={me} faculty={faculty} machines={machines} operators={operators} links={links} reload={reload} />
            )}
          </>
        )}
      </div>

      {reviewing && (
        <ReviewDialog
          request={reviewing.request}
          reschedule={!!reviewing.reschedule}
          requests={requests}
          operators={operators}
          links={links}
          onClose={closeReview}
          onDone={onReviewed}
        />
      )}
    </div>
  );
}
