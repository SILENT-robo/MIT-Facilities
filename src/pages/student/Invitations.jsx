import { useState } from 'react';
import { respondProjectInvite } from '../../lib/api.js';
import { fmtDate } from '../../lib/format.js';
import ConfirmDialog from '../../components/ConfirmDialog.jsx';
import SeenNotice from '../../components/SeenNotice.jsx';

/** Projects the student was invited to. onAnswered(text) after a reply is saved. */
export default function Invitations({ invites, onAnswered, reload }) {
  const [joining, setJoining] = useState(null); // project id
  const [declining, setDeclining] = useState(null); // project id
  const [error, setError] = useState(null);
  const asked = invites.find((p) => p.id === declining);

  async function join(p) {
    setJoining(p.id); setError(null);
    try {
      await respondProjectInvite(p.id, true);
      onAnswered(`You are now on ${p.title}. You can send requests on it, and you share its limits with the team.`);
    } catch (e) {
      setError({ kind: 'error', text: `You were not added to ${p.title}: ${e.message}.` });
      reload();
    } finally { setJoining(null); }
  }

  if (!invites.length && !error) return null;
  return (
    <section className="panel st-invites" aria-labelledby="st-invites-h">
      <h3 id="st-invites-h">Invitations</h3>
      <SeenNotice note={error} onDismiss={() => setError(null)} />
      <ul className="pj-list">
        {invites.map((p) => (
          <li key={p.id}>
            <span>
              <strong>{p.title}</strong>
              <small> {p.invited_by || 'A student'} invited you. Guide {p.guide_name || 'not chosen'}{p.deadline ? `, deadline ${fmtDate(p.deadline)}` : ''}.</small>
            </span>
            <span className="btn-row">
              <button type="button" className="btn btn-primary btn-sm" onClick={() => join(p)} disabled={!!joining} aria-label={`Join ${p.title}`}>{joining === p.id ? 'Joining' : 'Join'}</button>
              <button type="button" className="btn btn-sm" onClick={() => { setError(null); setDeclining(p.id); }} disabled={!!joining} aria-label={`Decline ${p.title}`}>Decline</button>
            </span>
          </li>
        ))}
      </ul>
      <p className="st-muted">Your name is shown to the team only after you join.</p>
      {asked && (
        <ConfirmDialog title="Decline this invitation?" confirmLabel="Decline invitation" busyLabel="Declining" cancelLabel="Go back"
          onConfirm={async () => { await respondProjectInvite(asked.id, false); setDeclining(null); onAnswered(`You declined the invitation to ${asked.title}.`); }}
          onClose={() => setDeclining(null)}>
          <p>This is final. You cannot join {asked.title} later, and nobody can invite you to it again.</p>
        </ConfirmDialog>
      )}
    </section>
  );
}
