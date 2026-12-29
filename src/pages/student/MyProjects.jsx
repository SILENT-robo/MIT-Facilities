import { useState } from 'react';
import Invitations from './Invitations.jsx';
import { addProjectMember, closeProject, listFaculty, removeProjectMember, setProjectGuide } from '../../lib/api.js';
import { useLiveQuery } from '../../hooks/useLiveQuery.js';
import Dialog from '../../components/Dialog.jsx';
import Notice from '../../components/Notice.jsx';
import ConfirmDialog from '../../components/ConfirmDialog.jsx';
import FacultyPicker from './FacultyPicker.jsx';
import ProjectCard from '../../components/ProjectCard.jsx';
import RemoveMemberDialog from '../../components/RemoveMemberDialog.jsx';
import SeenNotice from '../../components/SeenNotice.jsx';
import StartProject from './StartProject.jsx';
import { plural } from '../../lib/projects.js';

/**
 * The student's projects. The page holds `starting` and `guideFor` (a project id),
 * so the request form and the request list can open those steps too.
 */
export default function MyProjects({ profile, rules, isRoom, projects, error, loading, reload, ownOpen, starting, setStarting, guideFor, setGuideFor }) {
  const [done, setDone] = useState(null);
  const [asking, setAsking] = useState(null); // { kind: 'leave' | 'close' | 'remove', id, member }

  const invites = (projects || []).filter((p) => p.my_status === 'invited');
  const all = (projects || []).filter((p) => p.my_status !== 'invited');
  const open = all.filter((p) => p.status !== 'closed');
  const closed = all.filter((p) => p.status === 'closed');
  const mine = open.filter((p) => p.created_by === profile.id).length;
  const full = mine >= rules.max_projects_per_student;
  const missingDetails = !profile.reg_no;
  const asked = asking && all.find((p) => p.id === asking.id);
  const choosing = open.find((p) => p.id === guideFor && p.needs_guide && p.created_by === profile.id);

  function finish(text) {
    setAsking(null); setGuideFor(null);
    setDone({ text });
    reload();
  }

  return (
    <section aria-labelledby="st-projects-h" id="st-projects" className="st-projects" tabIndex={-1}>
      <div className="section-head">
        <div>
          <h2 id="st-projects-h">My projects</h2>
          <p>Every request belongs to a project. Your guide confirms the project, and your team shares its limits: open requests on up to {plural(rules.max_open_machines, 'machine')} and {Number(rules.weekly_hours)} booked machine hours a week. The hours also count for you across all your projects.</p>
        </div>
        {!starting && (
          <button type="button" className="btn btn-primary" onClick={() => { setDone(null); setStarting(true); }} disabled={!projects || full || missingDetails}>Start a project</button>
        )}
      </div>
      {missingDetails && <p className="st-hint">Save your registration number above before you start a project.</p>}
      {projects && full && !starting && <p className="st-hint">You have started {plural(mine, 'open project')}, which is the limit. Close one to start another.</p>}

      <SeenNotice note={done} onDismiss={() => setDone(null)} />
      {error && <Notice kind="error">{projects ? `Could not refresh your projects just now, so they may be out of date: ${error}` : `Could not load your projects: ${error}. It will try again on its own in a minute.`}</Notice>}
      {loading && <p className="loading">Loading your projects</p>}
      <Invitations invites={invites} onAnswered={finish} reload={reload} />
      {projects && open.length === 0 && !starting && (
        <div className="empty">
          <h3>You have no open project</h3>
          <p>Start one to send requests, even if you are working alone. If a teammate has already started it, ask them to invite you by your registration number{profile.reg_no ? `, ${profile.reg_no}` : ''}.</p>
        </div>
      )}

      {open.map((p) => (
        <OpenProject key={p.id} p={p} me={profile} rules={rules} isRoom={isRoom}
          onChooseGuide={() => { setDone(null); setGuideFor(p.id); }}
          onAsk={(kind, member) => { setDone(null); setAsking({ kind, id: p.id, member }); }}
          reload={reload} />
      ))}

      {starting && !missingDetails && (
        <StartProject profile={profile} rules={rules} onStarted={(text) => { setStarting(false); finish(text); }} onFailed={reload} onCancel={() => setStarting(false)} />
      )}

      {closed.length > 0 && (
        <details className="pj-closed">
          <summary>Closed projects ({closed.length})</summary>
          {closed.map((p) => <ProjectCard key={p.id} p={p} rules={rules} />)}
        </details>
      )}

      {choosing && <ChooseGuideDialog project={choosing} onClose={() => setGuideFor(null)} onDone={finish} />}
      {asked && asking.kind === 'close' && (
        <ConfirmDialog title="Close this project?" confirmLabel="Close project" busyLabel="Closing" cancelLabel="Keep it open"
          blocked={asked.open_requests.length ? `${asked.title} still has ${plural(asked.open_requests.length, 'open request')}. Finish or cancel ${asked.open_requests.length === 1 ? 'it' : 'them'} first.` : null}
          onConfirm={async () => { await closeProject(asked.id); finish(`${asked.title} is closed.`); }} onClose={() => setAsking(null)}>
          {!asked.open_requests.length && <p>Nobody on the team can send requests on {asked.title} after this. You cannot open it again.</p>}
        </ConfirmDialog>
      )}
      {asked && asking.kind === 'leave' && (
        <ConfirmDialog title="Leave this project?" confirmLabel="Leave project" busyLabel="Leaving" cancelLabel="Stay"
          blocked={ownOpen.some((r) => r.project_id === asked.id) ? `You have an open request on ${asked.title}. Finish or cancel it first.` : null}
          onConfirm={async () => { await removeProjectMember(asked.id, profile.id); finish(`You left ${asked.title}.`); }} onClose={() => setAsking(null)}>
          <p>You will no longer see {asked.title} or send requests on it. You cannot be invited to it again.</p>
        </ConfirmDialog>
      )}
      {asked && asking.kind === 'remove' && (
        <RemoveMemberDialog project={asked} member={asking.member} onDone={finish} onClose={() => setAsking(null)} />
      )}
    </section>
  );
}

function OpenProject({ p, me, rules, isRoom, onChooseGuide, onAsk, reload }) {
  const creator = p.created_by === me.id;
  const starter = p.members.find((m) => m.is_creator);
  const notice = p.needs_guide ? (
    <div className="notice notice-info">
      <p>This project has no faculty guide any more, so nobody can approve its requests. {creator ? 'Choose someone else to carry on.' : starter ? `Ask ${starter.full_name || 'the student who started it'} to choose a new guide.` : 'Ask the workshop in-charge to set a new guide.'}</p>
      {creator && <button type="button" className="btn btn-primary btn-sm" onClick={onChooseGuide}>Choose a new guide</button>}
    </div>
  ) : !p.guide_id ? (
    <Notice kind="info">{p.guide_name || p.guide_email} is not on the portal yet. They will see your project when they sign up. If they are not going to, ask the workshop in-charge to change your guide.</Notice>
  ) : null;

  return (
    <ProjectCard p={p} rules={rules} isRoom={isRoom} notice={notice} onRemove={creator ? (m) => onAsk('remove', m) : null}>
      {creator && (p.members.length < rules.max_project_members
        ? <AddTeammate p={p} reload={reload} />
        : <p className="pj-none">The team is full, with {plural(p.members.length, 'member')}.</p>)}
      <div className="btn-row">
        {creator
          ? <button type="button" className="btn btn-danger btn-sm" onClick={() => onAsk('close')}>Close project</button>
          : <button type="button" className="btn btn-danger btn-sm" onClick={() => onAsk('leave')}>Leave project</button>}
      </div>
    </ProjectCard>
  );
}

function AddTeammate({ p, reload }) {
  const [regNo, setRegNo] = useState('');
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState(null);

  async function add(e) {
    e.preventDefault();
    if (busy) return;
    const no = regNo.replace(/\s/g, '').toUpperCase();
    if (!no) { setNote({ kind: 'error', text: 'Type your teammate\'s registration number first.' }); return; }
    const known = p.members.find((m) => m.reg_no?.replace(/\s/g, '').toUpperCase() === no);
    if (known) { setNote({ kind: 'info', text: `${no} is already ${known.status === 'invited' ? 'invited to' : 'on'} this project.` }); return; }
    setBusy(true); setNote(null);
    try {
      await addProjectMember(p.id, no);
      await reload();
      setRegNo('');
      setNote({ text: `${no} is invited. They join the team once they accept.` });
    } catch (err) { setNote({ kind: 'error', text: `They were not invited: ${err.message}.` }); }
    finally { setBusy(false); }
  }

  return (
    <form onSubmit={add} noValidate>
      <div className="field">
        <span id={`pj-add-${p.id}`}>Invite a teammate</span>
        <small id={`pj-hint-${p.id}`}>They need an account here with this registration number saved in their details. They join once they accept.</small>
        <div className="pj-add">
          <input aria-labelledby={`pj-add-${p.id}`} aria-describedby={`pj-hint-${p.id}`} value={regNo} onChange={(e) => setRegNo(e.target.value)} maxLength={30} autoComplete="off" placeholder="e.g. 220911123" />
          <button className="btn btn-sm" disabled={busy}>{busy ? 'Inviting' : 'Invite teammate'}</button>
        </div>
      </div>
      <SeenNotice note={note} />
    </form>
  );
}

function ChooseGuideDialog({ project: p, onClose, onDone }) {
  const { data: faculty, loading, error: facultyError } = useLiveQuery(listFaculty, ['profiles']);
  const [guide, setGuide] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  async function submit(e) {
    e.preventDefault();
    if (busy) return;
    if (!guide) { setError({ kind: 'error', text: 'Choose a faculty guide from the list.' }); return; }
    setBusy(true); setError(null);
    try {
      await setProjectGuide(p.id, guide.email);
      onDone(`${guide.name} is now the guide for ${p.title}, and has to confirm it. If one of your requests was sent back, you can update and resubmit it now.`);
    } catch (err) {
      setError({ kind: 'error', text: `Your guide was not changed: ${err.message}.` });
      setBusy(false);
    }
  }

  return (
    <Dialog title="Choose a new guide" onClose={() => !busy && onClose()}>
      <p>For {p.title}. Requests that are waiting for a guide move to this person too. After this, only the workshop in-charge can change the guide.</p>
      <form onSubmit={submit} noValidate>
        <div className="field">
          <FacultyPicker accounts={faculty} accountsLoading={loading} value={guide?.key || null} onChange={setGuide} disabled={busy} />
          {facultyError && !faculty && <Notice kind="error">{`Could not check who is on the portal: ${facultyError}. You can still choose from the list.`}</Notice>}
        </div>
        <SeenNotice note={error} />
        <div className="btn-row">
          <button className="btn btn-primary" disabled={busy}>{busy ? 'Saving' : 'Set as guide'}</button>
          <button type="button" className="btn btn-quiet" onClick={onClose} disabled={busy}>Cancel</button>
        </div>
      </form>
    </Dialog>
  );
}
