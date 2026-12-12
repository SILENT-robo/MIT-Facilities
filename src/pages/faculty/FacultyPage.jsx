import { useState } from 'react';
import RoleGate from '../../components/RoleGate.jsx';
import Notice from '../../components/Notice.jsx';
import { listRequests } from '../../lib/api.js';
import { useLiveQuery } from '../../hooks/useLiveQuery.js';
import RequestCard from './RequestCard.jsx';
import FacultyReviewDialog from './FacultyReviewDialog.jsx';
import ClassGroups from './ClassGroups.jsx';
import UsageLog from '../../components/UsageLog.jsx';
import FacultyDirectory from './FacultyDirectory.jsx';
import './FacultyPage.css';

const TABS = [
  { id: 'waiting', label: 'Waiting for you',
    pick: (r) => r.status === 'faculty_review',
    empty: ['Nothing waiting for you', 'Requests from your students appear here when they name you as their guide.'] },
  { id: 'sent', label: 'Sent back',
    pick: (r) => r.status === 'changes_requested' && !!r.faculty_note,
    empty: ['Nothing sent back', 'Requests you ask the student to change appear here. When the student resubmits, they return to Waiting for you.'] },
  { id: 'approved', label: 'Approved by you',
    pick: (r) => r.status !== 'faculty_review' && !!r.faculty_reviewed_at && r.status !== 'rejected' && r.status !== 'changes_requested',
    empty: ['Nothing approved yet', 'Requests you approve appear here with their current status, so you can follow them through scheduling to completion.'] },
  { id: 'rejected', label: 'Rejected',
    pick: (r) => r.status === 'rejected',
    empty: ['Nothing rejected', 'Requests you reject appear here with your note.'] },
  { id: 'groups', label: 'Class groups' },
  { id: 'usage', label: 'Usage log' },
  { id: 'directory', label: 'Faculty directory' },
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
        {(me) => <Desk me={me} />}
      </RoleGate>
      {/* Everyone can look people up; signed-in faculty find it as a tab instead. */}
      {session !== undefined && !isFaculty && <FacultyDirectory />}
    </>
  );
}

function Desk({ me }) {
  const { data, error, loading } = useLiveQuery(() => listRequests({ guideId: me.id }), ['requests'], [me.id]);
  const [tab, setTab] = useState('waiting');
  const [reviewing, setReviewing] = useState(null);
  const [done, setDone] = useState(null);

  const all = data || [];
  const current = TABS.find((t) => t.id === tab);
  const rows = current.pick ? all.filter(current.pick) : [];
  const waiting = all.filter(TABS[0].pick).length;

  return (
    <div className="fa">
      <div className="page-intro">
        <h1>Faculty guide</h1>
        <p aria-live="polite">
          {loading ? 'Loading your requests'
            : waiting === 0 ? 'No requests are waiting for you.'
              : waiting === 1 ? '1 request is waiting for you.'
                : `${waiting} requests are waiting for you.`}
        </p>
      </div>

      <div className="fa-notices">
        {done && <Notice onDismiss={() => setDone(null)}>{done}</Notice>}
        {error && <Notice kind="error">{error}</Notice>}
      </div>

      <div className="tabs" role="tablist" aria-label="Faculty sections">
        {TABS.map((t) => (
          <button key={t.id} type="button" role="tab" id={`fa-tab-${t.id}`} aria-selected={tab === t.id}
            aria-controls="fa-panel" onClick={() => setTab(t.id)}>
            {t.label}
            {t.id === 'waiting' && <span className="count">{waiting}</span>}
          </button>
        ))}
      </div>

      <div id="fa-panel" role="tabpanel" aria-labelledby={`fa-tab-${tab}`}>
        {tab === 'groups' ? <ClassGroups me={me} />
          : tab === 'directory' ? <FacultyDirectory />
          : tab === 'usage' ? <UsageLog requests={all} scopeLabel={`students guided by ${me.full_name || me.email}`} />
          : loading && !data ? <p className="loading">Loading</p>
          : rows.length === 0 ? (
            <div className="empty"><h3>{current.empty[0]}</h3><p>{current.empty[1]}</p></div>
          ) : rows.map((r) => (
            <RequestCard key={r.id} r={r} onReview={tab === 'waiting' ? setReviewing : null} />
          ))}
      </div>

      {reviewing && (
        <FacultyReviewDialog request={reviewing} onClose={() => setReviewing(null)}
          onDone={(msg) => { setReviewing(null); setDone(msg); }} />
      )}
    </div>
  );
}
