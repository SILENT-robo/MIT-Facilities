import { useCallback, useState } from 'react';
import RoleGate from '../../components/RoleGate.jsx';
import Notice from '../../components/Notice.jsx';
import { TwoStepGate, TwoStepSettings } from '../../components/TwoStep.jsx';
import { listMyProjects, listRequests } from '../../lib/api.js';
import { addDays, keyToDate } from '../../lib/availability.js';
import { todayISO } from '../../lib/format.js';
import { useBookingRules } from '../../hooks/useBookingRules.js';
import { useLiveQuery } from '../../hooks/useLiveQuery.js';
import SeenNotice from '../../components/SeenNotice.jsx';
import { usePlaces } from '../../hooks/usePlaces.js';
import { useGrowingList } from '../../hooks/useGrowingList.js';
import FacultyProjects from './FacultyProjects.jsx';
import RequestCard from './RequestCard.jsx';
import FacultyReviewDialog from './FacultyReviewDialog.jsx';
import ClassGroups from './ClassGroups.jsx';
import UsageLog from '../../components/UsageLog.jsx';
import FacultyDirectory from './FacultyDirectory.jsx';
import './FacultyPage.css';

// Requests that still need the guide or the student are always loaded in full; the rest is history.
const OPEN = ['faculty_review', 'changes_requested'];
const HISTORY = ['pending_approval', 'approved', 'scheduled', 'in_progress', 'completed', 'no_show', 'cancelled', 'rejected'];
const HISTORY_STEP = 200;

const TABS = [
  { id: 'waiting', label: 'Waiting for you',
    pick: (r) => r.status === 'faculty_review',
    empty: ['Nothing waiting for you', 'Requests from your students appear here when they name you as their guide.'] },
  { id: 'projects', label: 'Projects' },
  { id: 'sent', label: 'Sent back',
    pick: (r) => r.status === 'changes_requested' && !!r.faculty_note,
    empty: ['Nothing sent back', 'Requests you ask the student to change appear here. When the student resubmits, they return to Waiting for you.'] },
  { id: 'approved', label: 'Approved by you', history: true,
    pick: (r) => r.status !== 'faculty_review' && !!r.faculty_reviewed_at && r.status !== 'rejected' && r.status !== 'changes_requested',
    empty: ['Nothing approved yet', 'Requests you approve appear here with their current status, so you can follow them through scheduling to completion.'] },
  { id: 'rejected', label: 'Rejected', history: true,
    pick: (r) => r.status === 'rejected',
    empty: ['Nothing rejected', 'Requests you reject appear here with your note.'] },
  { id: 'groups', label: 'Class groups' },
  { id: 'usage', label: 'Usage log' },
  { id: 'directory', label: 'Faculty directory' },
  { id: 'signin', label: 'Your sign-in' },
];

export default function FacultyPage({ session, profile }) {
  const isFaculty = profile?.role === 'faculty';
  return (
    <>
      <RoleGate
        session={session} profile={profile} roles={['faculty']}
        heading="Faculty guide"
        intro="Sign in to review requests from the students you guide. School of Mechanical Engineering faculty can create an account with their @manipal.edu email and get faculty access automatically. Others can ask the workshop in-charge."
        allowSignUp emailPlaceholder="you@manipal.edu"
      >
        {(me) => <TwoStepGate key={me.id}><Desk me={me} /></TwoStepGate>}
      </RoleGate>
      {/* Everyone can look people up; signed-in faculty find it as a tab instead. */}
      {session !== undefined && !isFaculty && <FacultyDirectory />}
    </>
  );
}

function Desk({ me }) {
  const rules = useBookingRules();
  const places = usePlaces(); // only for wording: whether a request is for a room
  const guided = { table: 'requests', filter: `guide_id=eq.${me.id}` };
  const open = useLiveQuery(() => listRequests({ guideId: me.id, statuses: OPEN }), [guided], [me.id]);
  const history = useGrowingList((limit) => listRequests({ guideId: me.id, statuses: HISTORY, limit }), HISTORY_STEP, [guided], [me.id]);
  const projects = useLiveQuery(listMyProjects, ['projects', 'project_members', guided], [me.id]);
  const [tab, setTab] = useState('waiting');
  const [reviewing, setReviewing] = useState(null);
  const [done, setDone] = useState(null);

  const current = TABS.find((t) => t.id === tab);
  const { data, error, loading } = current.history ? history : open;
  const rows = current.pick ? (data || []).filter(current.pick) : [];
  const waiting = (open.data || []).filter(TABS[0].pick).length;
  const toConfirm = (projects.data || []).filter((p) => p.status === 'pending').length;
  const projectOf = (r) => projects.data?.find((p) => p.id === r.project_id);
  const reload = () => Promise.all([open.reload(), history.reload(), projects.reload()]);
  const closeReview = useCallback(() => setReviewing(null), []);

  return (
    <div className="fa">
      <div className="page-intro">
        <h1>Faculty guide</h1>
        <p aria-live="polite">
          {!open.data ? (open.error ? 'Your requests could not be loaded.' : 'Loading your requests')
            : waiting === 0 ? 'No requests are waiting for you.'
              : waiting === 1 ? '1 request is waiting for you.'
                : `${waiting} requests are waiting for you.`}
          {toConfirm > 0 && ` ${toConfirm === 1 ? '1 project is' : `${toConfirm} projects are`} waiting for you to confirm.`}
        </p>
      </div>

      <div className="fa-notices">
        <SeenNotice note={done} onDismiss={() => setDone(null)} />
        {current.pick && error && <Notice kind="error">{data ? `Could not refresh the requests just now, so they may be out of date: ${error}` : `Could not load the requests: ${error}. It will try again on its own in a minute.`}</Notice>}
        {projects.error && <Notice kind="error">{projects.data ? `Could not refresh the projects just now, so they may be out of date: ${projects.error}` : `Could not load the projects: ${projects.error}. It will try again on its own in a minute.`}</Notice>}
      </div>

      <div className="tabs" role="tablist" aria-label="Faculty sections">
        {TABS.map((t) => (
          <button key={t.id} type="button" role="tab" id={`fa-tab-${t.id}`} aria-selected={tab === t.id}
            aria-controls="fa-panel" onClick={() => setTab(t.id)}>
            {t.label}
            {t.id === 'waiting' && <span className="count">{waiting}</span>}
            {t.id === 'projects' && <span className="count">{toConfirm}</span>}
          </button>
        ))}
      </div>

      <div id="fa-panel" role="tabpanel" aria-labelledby={`fa-tab-${tab}`}>
        {tab === 'groups' ? <ClassGroups me={me} />
          : tab === 'directory' ? <FacultyDirectory />
          : tab === 'projects' ? <FacultyProjects projects={projects.data} loading={projects.loading} rules={rules} isRoom={(id) => places.of(id).room} reload={reload} />
          : tab === 'signin' ? <TwoStepSettings heading="Your sign-in" />
          : tab === 'usage' ? <FacultyUsage me={me} guided={guided} />
          : !data ? (loading && <p className="loading">Loading</p>)
          : rows.length === 0 ? (
            <div className="empty"><h3>{current.empty[0]}</h3><p>{current.empty[1]}</p></div>
          ) : rows.map((r) => (
            <RequestCard key={r.id} r={r} place={places.of(r.machine_id)} project={projectOf(r)} rules={rules} onReview={tab === 'waiting' ? setReviewing : null} />
          ))}
        {current.history && history.hasMore && (
          <div className="fa-more">
            <button type="button" className="btn" onClick={history.showMore} disabled={history.loadingMore}>{history.loadingMore ? 'Loading' : 'Show more'}</button>
            <p className="fa-sub">Only your most recent {history.data.length} requests have been searched so far.</p>
          </div>
        )}
      </div>

      {reviewing && (
        <FacultyReviewDialog request={reviewing} place={places.of(reviewing.machine_id)} project={projectOf(reviewing)} rules={rules} onClose={closeReview}
          onDone={(text) => { setReviewing(null); setDone({ text }); reload(); }} />
      )}
    </div>
  );
}

/** Loads only the bookings between the dates chosen in the log, both days included. */
function FacultyUsage({ me, guided }) {
  const today = todayISO();
  const [range, setRange] = useState({ from: addDays(today, -90), to: addDays(today, 30) }); // what the log opens with
  const { data, error, loading } = useLiveQuery(() => listRequests({
    guideId: me.id,
    slotFrom: keyToDate(range.from).toISOString(),
    slotTo: keyToDate(addDays(range.to, 1)).toISOString(),
  }), [guided], [me.id, range.from, range.to]);
  return (
    <>
      {error && <Notice kind="error">{data ? `Could not refresh the bookings just now: ${error}` : `Could not load the bookings: ${error}. It will try again on its own in a minute.`}</Notice>}
      <UsageLog requests={data || []} loading={loading || (!data && !!error)} onRangeChange={setRange} scopeLabel={`students guided by ${me.full_name || me.email}`} />
    </>
  );
}
