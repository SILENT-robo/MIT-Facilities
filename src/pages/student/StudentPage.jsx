import { useState } from 'react';
import RoleGate from '../../components/RoleGate.jsx';
import { listRequests } from '../../lib/api.js';
import { useLiveQuery } from '../../hooks/useLiveQuery.js';
import ProfileDetails from './ProfileDetails.jsx';
import HowItWorks from './HowItWorks.jsx';
import RequestForm from './RequestForm.jsx';
import MyRequests from './MyRequests.jsx';
import MyGroups from './MyGroups.jsx';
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
      {(p) => <StudentHome profile={p} refreshProfile={refreshProfile} />}
    </RoleGate>
  );
}

function StudentHome({ profile, refreshProfile }) {
  const requests = useLiveQuery(
    () => listRequests({ studentId: profile.id }),
    ['requests', 'bookings'],
    [profile.id],
  );
  const [editingDetails, setEditingDetails] = useState(false);
  const missingDetails = !profile.reg_no;

  return (
    <div className="st-page">
      <div className="page-intro st-intro">
        <h1>Your machine shop requests</h1>
        <p>Choose a machine, tell the workshop in-charge what you need made, and track the job here until you can collect your part.</p>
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

      <HowItWorks />

      <RequestForm onSent={requests.reload} missingDetails={missingDetails} studentEmail={profile.email} />

      <MyRequests data={requests.data} error={requests.error} loading={requests.loading} reload={requests.reload} />
    </div>
  );
}
