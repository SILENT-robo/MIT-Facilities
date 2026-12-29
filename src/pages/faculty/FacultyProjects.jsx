import { useState } from 'react';
import { closeProject, removeProjectMember, reviewProject } from '../../lib/api.js';
import ConfirmDialog from '../../components/ConfirmDialog.jsx';
import ProjectCard from '../../components/ProjectCard.jsx';
import SeenNotice from '../../components/SeenNotice.jsx';
import { plural, WAITING_STATUSES } from '../../lib/projects.js';

/** Projects this professor guides: the ones to confirm first, then active, then closed. */
export default function FacultyProjects({ projects, loading, rules, isRoom, reload }) {
  const [note, setNote] = useState(null);
  const [asking, setAsking] = useState(null); // { kind: 'decline' | 'close' | 'remove', id, member }
  const [confirming, setConfirming] = useState(null); // project id

  if (!projects) return loading ? <p className="loading">Loading your projects</p> : null; // the page shows the error

  const pending = projects.filter((p) => p.status === 'pending');
  const active = projects.filter((p) => p.status === 'active');
  const closed = projects.filter((p) => p.status === 'closed');
  const asked = asking && projects.find((p) => p.id === asking.id);
  const waiting = asked ? asked.open_requests.filter((r) => WAITING_STATUSES.includes(r.status)).length : 0;
  const approved = asked ? asked.open_requests.length - waiting : 0;
  const ask = (kind, id, member) => { setNote(null); setAsking({ kind, id, member }); };

  function finish(text) {
    setAsking(null);
    setNote({ text });
    reload();
  }
  async function confirm(p) {
    setConfirming(p.id); setNote(null);
    try {
      await reviewProject(p.id, { decision: 'confirm' });
      await reload();
      setNote({ text: `${p.title} is confirmed. The team has been told.` });
    } catch (e) { setNote({ kind: 'error', text: `${p.title} was not confirmed: ${e.message}.` }); }
    finally { setConfirming(null); }
  }

  const card = (p) => (
    <ProjectCard key={p.id} p={p} rules={rules} isRoom={isRoom} forGuide onRemove={(m) => ask('remove', p.id, m)}>
      <div className="btn-row">
        {p.status === 'pending' ? (
          <>
            <button type="button" className="btn btn-primary btn-sm" onClick={() => confirm(p)} disabled={!!confirming}>{confirming === p.id ? 'Confirming' : 'Confirm project'}</button>
            <button type="button" className="btn btn-danger btn-sm" onClick={() => ask('decline', p.id)} disabled={!!confirming}>Decline</button>
          </>
        ) : (
          <button type="button" className="btn btn-danger btn-sm" onClick={() => ask('close', p.id)}>Close project</button>
        )}
      </div>
    </ProjectCard>
  );

  return (
    <>
      <SeenNotice note={note} onDismiss={() => setNote(null)} />
      {projects.length === 0 && (
        <div className="empty"><h3>No projects yet</h3><p>Projects appear here when a student names you as their faculty guide.</p></div>
      )}
      {pending.length > 0 && <h2 className="fa-group-title">Waiting for you to confirm</h2>}
      {pending.map(card)}
      {active.length > 0 && <h2 className="fa-group-title">Active</h2>}
      {active.map(card)}
      {closed.length > 0 && (
        <details className="pj-closed">
          <summary>Closed ({closed.length})</summary>
          {closed.map((p) => <ProjectCard key={p.id} p={p} rules={rules} forGuide />)}
        </details>
      )}

      {asked && asking.kind === 'decline' && (
        <ConfirmDialog title="Decline this project?" confirmLabel="Decline project" busyLabel="Declining" cancelLabel="Go back"
          note={{ label: 'Note for the students (required)', placeholder: 'For example: I am not guiding this project. Please ask your class teacher.', missing: 'Add a note so the students know why.' }}
          onConfirm={async (text) => { await reviewProject(asked.id, { decision: 'decline', note: text }); finish(`${asked.title} was declined. The team can see your note.`); }}
          onClose={() => setAsking(null)}>
          <p>{asked.title} will be closed and cannot be opened again.</p>
          {waiting > 0 && <p><strong>{waiting === 1 ? 'Its request that is waiting for approval or changes will be rejected too.' : `Its ${waiting} requests that are waiting for approval or changes will be rejected too.`}</strong></p>}
          {approved > 0 && <p>{plural(approved, 'request')} you or an earlier guide already approved will carry on. Speak to the workshop in-charge to stop {approved === 1 ? 'it' : 'them'}.</p>}
        </ConfirmDialog>
      )}
      {asked && asking.kind === 'close' && (
        <ConfirmDialog title="Close this project?" confirmLabel="Close project" busyLabel="Closing" cancelLabel="Keep it open"
          blocked={asked.open_requests.length ? `${asked.title} still has ${plural(asked.open_requests.length, 'open request')}. ${asked.open_requests.length === 1 ? 'It has' : 'They have'} to be finished or cancelled first.` : null}
          onConfirm={async () => { await closeProject(asked.id); finish(`${asked.title} is closed.`); }}
          onClose={() => setAsking(null)}>
          {!asked.open_requests.length && <p>The team cannot send requests on {asked.title} after this. It cannot be opened again.</p>}
        </ConfirmDialog>
      )}
      {asked && asking.kind === 'remove' && (
        <ConfirmDialog title={`Remove ${asking.member.full_name || asking.member.reg_no}?`} confirmLabel="Remove student" busyLabel="Removing" cancelLabel="Keep them"
          onConfirm={async () => { await removeProjectMember(asked.id, asking.member.id); finish(`${asking.member.full_name || asking.member.reg_no} is no longer on ${asked.title}.`); }}
          onClose={() => setAsking(null)}>
          <p>They will no longer see {asked.title} or send requests on it. Only the student who started it can add them again. If they have an open request on it, that has to be finished or cancelled first.</p>
        </ConfirmDialog>
      )}
    </>
  );
}
