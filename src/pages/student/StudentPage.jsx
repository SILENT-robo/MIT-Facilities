import { useState } from 'react';
import RoleGate from '../../components/RoleGate.jsx';
import { getMyPause, listMyProjects, listRequests } from '../../lib/api.js';
import { useLiveQuery } from '../../hooks/useLiveQuery.js';
import { useBookingRules } from '../../hooks/useBookingRules.js';
import ProfileDetails from './ProfileDetails.jsx';
import HowItWorks from './HowItWorks.jsx';
import MyProjects from './MyProjects.jsx';
import RequestForm from './RequestForm.jsx';
import MyRequests from './MyRequests.jsx';
import MyGroups from './MyGroups.jsx';
import { usePlaces } from '../../hooks/usePlaces.js';
import { OPEN_STATUSES } from '../../lib/projects.js';
import './StudentPage.css';

export default function StudentPage({ session, profile, refreshProfile }) {
  return (
    <RoleGate
      session={session}
      profile={profile}
      roles={['student']}
      allowSignUp
      heading="Get a part made in the machine shop"
      intro="Sign in with your college email to send a job to the MIT Workshop machine shop and follow it until your part is ready. New here? Create an account first."
    >
      {(p) => <StudentHome key={p.id} profile={p} refreshProfile={refreshProfile} />}
    </RoleGate>
  );
}

async function loadProjects() {
  const [projects, pausedUntil] = await Promise.all([listMyProjects(), getMyPause()]);
  return { projects, pausedUntil };
}

function StudentHome({ profile, refreshProfile }) {
  const rules = useBookingRules();
  const places = usePlaces();
  const isRoom = (machineId) => places.of(machineId).room;
  const roomsOpen = places.facilities.some((f) => f.active && f.kind === 'room');
  const ownRequests = { table: 'requests', filter: `student_id=eq.${profile.id}` };
  const active = useLiveQuery(
    () => listRequests({ studentId: profile.id, statuses: OPEN_STATUSES }), [ownRequests], [profile.id]);
  // A teammate's request does not reach this student live (they may not read it), so
  // the shared numbers can be up to a minute old. The database has the last word.
  const mine = useLiveQuery(loadProjects, ['projects', 'project_members', ownRequests], [profile.id]);
  const [editingDetails, setEditingDetails] = useState(false);
  const [starting, setStarting] = useState(false);
  const [guideFor, setGuideFor] = useState(null);
  const missingDetails = !profile.reg_no;

  const projects = mine.data?.projects || null;
  const ownOpen = active.data || [];
  const reload = () => Promise.all([active.reload(), mine.reload()]);

  function startProject() {
    setStarting(true);
    document.getElementById('st-projects')?.scrollIntoView({ block: 'start' });
  }
  function chooseGuide(projectId) {
    const card = document.getElementById(`project-${projectId}`);
    card?.scrollIntoView({ block: 'start' });
    card?.focus({ preventScroll: true });
    setGuideFor(projectId);
  }

  return (
    <div className="st-page">
      <div className="page-intro st-intro">
        <h1>Your machine shop requests</h1>
        <p>Choose a machine or lab station, tell the in-charge what you need, and track the request here until it is done.</p>
      </div>

      {(missingDetails || editingDetails) ? (
        <ProfileDetails
          profile={profile}
          required={missingDetails}
          onSaved={async () => { await refreshProfile(); setEditingDetails(false); }}
          onCancel={missingDetails ? null : () => setEditingDetails(false)}
        />
      ) : (
        <p className="st-whoami">
          Requests go in as {profile.full_name || profile.email}, {profile.reg_no}{profile.department ? `, ${profile.department}` : ''}{profile.class_name ? `, ${profile.class_name}` : ''}.{' '}
          <button type="button" className="st-link" onClick={() => setEditingDetails(true)}>Edit your details</button>
        </p>
      )}

      {!missingDetails && !editingDetails && !profile.class_name && (
        <p className="st-whoami">Add your class and division so your faculty can put you in a project group.{' '}
          <button type="button" className="st-link" onClick={() => setEditingDetails(true)}>Add your class</button>
        </p>
      )}

      <MyGroups profileId={profile.id} />

      <HowItWorks rooms={roomsOpen} />

      <MyProjects profile={profile} rules={rules} isRoom={isRoom} projects={projects} error={mine.error} loading={mine.loading} reload={reload} ownOpen={ownOpen}
        starting={starting} setStarting={setStarting} guideFor={guideFor} setGuideFor={setGuideFor} />

      <RequestForm onSent={reload} missingDetails={missingDetails} studentEmail={profile.email} rules={rules} places={places}
        projects={projects} projectsError={mine.error} pausedUntil={mine.data?.pausedUntil} ownOpen={ownOpen}
        onStartProject={startProject} onChooseGuide={chooseGuide} />

      <MyRequests studentId={profile.id} active={active} rules={rules} places={places} projects={projects} reload={reload} onChooseGuide={chooseGuide} />
    </div>
  );
}
