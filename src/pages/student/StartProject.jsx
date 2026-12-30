import { useEffect, useRef, useState } from 'react';
import { createProject, listFaculty } from '../../lib/api.js';
import { todayISO } from '../../lib/format.js';
import { useLiveQuery } from '../../hooks/useLiveQuery.js';
import Notice from '../../components/Notice.jsx';
import FacultyPicker from './FacultyPicker.jsx';
import SeenNotice from '../../components/SeenNotice.jsx';
import { lostConnection, plural } from '../../lib/projects.js';

const tidy = (s) => s.replace(/\s/g, '').toUpperCase();
const REG_NO = /^[A-Z0-9/-]{4,20}$/; // the shape the database accepts

/** Form for a new project. onStarted(text) after it is saved, onFailed() so the list can catch up. */
export default function StartProject({ profile, rules, onStarted, onFailed, onCancel }) {
  const { data: faculty, loading, error: facultyError } = useLiveQuery(listFaculty, ['profiles']);
  const [guide, setGuide] = useState(null);
  const [mates, setMates] = useState([]);
  const [mateText, setMateText] = useState('');
  const [mateError, setMateError] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const titleRef = useRef(null);
  const maxMates = rules.max_project_members - 1;

  useEffect(() => { titleRef.current?.focus(); }, []);

  /** The teammates including whatever is still in the box, or null if that cannot be used. */
  function withTyped() {
    const next = [...mates];
    for (const no of mateText.split(/[,;]/).map(tidy).filter(Boolean)) {
      if (!REG_NO.test(no)) { setMateError(`${no} does not look like a registration number. Type it as printed on the ID card.`); return null; }
      if (no === tidy(profile.reg_no || '')) { setMateError('That is your own number. You are on the project already.'); return null; }
      if (!next.includes(no)) next.push(no);
    }
    if (next.length > maxMates) { setMateError(`A project can have up to ${rules.max_project_members} members, including you.`); return null; }
    setMateError(null);
    return next;
  }
  function addMates() {
    const next = withTyped();
    if (next) { setMates(next); setMateText(''); }
  }

  async function onSubmit(e) {
    e.preventDefault();
    if (busy) return;
    const fail = (text) => setError({ kind: 'error', text });
    const f = new FormData(e.currentTarget);
    const title = String(f.get('title')).trim();
    const deadline = f.get('deadline');
    if (title.length < 3) { fail('Give your project a title of at least 3 letters.'); return; }
    if (!guide) { fail('Choose your faculty guide from the list.'); return; }
    if (deadline && deadline < todayISO()) { fail('The deadline is in the past. Pick today or a later date.'); return; }
    const members = withTyped();
    if (!members) { fail('Check the registration number in the teammates box.'); return; }
    setBusy(true); setError(null);
    try {
      const row = await createProject({ title, guideEmail: guide.email, deadline, description: f.get('description'), memberRegNos: members });
      const name = row?.guide_name || guide.name;
      onStarted(`${title} is started. ${row?.guide_id
        ? `${name} has been asked to confirm it.`
        : `${name} is not on the portal yet, so they will see it when they sign up with their college email.`} You can send your first request now. When your guide approves it, the project is confirmed too.${members.length ? ' Your teammates have been invited and join once they accept.' : ''}`);
    } catch (err) {
      setBusy(false);
      fail(lostConnection(err)
        ? 'We could not reach the portal, so your project may or may not have been started. Check your connection and look for it in the list above before you try again.'
        : `Your project was not started: ${err.message}. What you typed is kept.`);
      onFailed();
    }
  }

  return (
    <form className="panel st-start" onSubmit={onSubmit} aria-labelledby="st-start-h">
      <h3 id="st-start-h">Start a project</h3>
      <label className="field"><span>Project title</span>
        <input ref={titleRef} name="title" required minLength={3} maxLength={160} placeholder="e.g. Final-year project: gearbox test rig" />
      </label>
      <div className="field">
        <span>Faculty guide</span>
        <small>Your guide confirms the project and approves its requests. Only the workshop in-charge can change the guide later, so choose carefully.</small>
        <FacultyPicker accounts={faculty} accountsLoading={loading} value={guide?.key || null} onChange={setGuide} disabled={busy} />
        {facultyError && !faculty && <Notice kind="error">{`Could not check who is on the portal: ${facultyError}. You can still choose from the list.`}</Notice>}
      </div>
      <label className="field"><span>Deadline (optional)</span>
        <input name="deadline" type="date" min={todayISO()} />
      </label>
      <label className="field"><span>What the project is about (optional)</span>
        <textarea name="description" maxLength={2000} placeholder="A line or two, so your guide recognises it" />
      </label>
      <div className="field">
        <span id="st-mates-h">Teammates (optional)</span>
        <small id="st-mates-hint">Invite each teammate by registration number. They need an account here with that number saved in their details, and they join once they accept. You can invite more later, up to {plural(rules.max_project_members, 'member')} including you. The whole team shares one set of limits.</small>
        {mates.length > 0 && (
          <ul className="pj-chips" aria-label="Teammates to invite">
            {mates.map((no) => (
              <li key={no}>{no}
                <button type="button" className="btn btn-quiet btn-sm" disabled={busy} aria-label={`Remove ${no}`} onClick={() => setMates(mates.filter((x) => x !== no))}>Remove</button>
              </li>
            ))}
          </ul>
        )}
        <div className="pj-add">
          <input value={mateText} disabled={busy} autoComplete="off" placeholder="e.g. 220911123" aria-labelledby="st-mates-h" aria-describedby="st-mates-hint"
            onChange={(e) => { setMateText(e.target.value); setMateError(null); }}
            onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addMates(); } }} />
          <button type="button" className="btn btn-sm" onClick={addMates} disabled={busy || !mateText.trim()}>Add to list</button>
        </div>
        <Notice kind="error">{mateError}</Notice>
      </div>
      <SeenNotice note={error} />
      <div className="btn-row">
        <button className="btn btn-primary" disabled={busy}>{busy ? 'Starting' : 'Start project'}</button>
        <button type="button" className="btn btn-quiet" onClick={onCancel} disabled={busy}>Cancel</button>
      </div>
    </form>
  );
}
