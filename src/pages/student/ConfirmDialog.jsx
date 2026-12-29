import { useState } from 'react';
import Dialog from '../../components/Dialog.jsx';
import SeenNotice from './SeenNotice.jsx';

/**
 * Asks before something that cannot be undone. onConfirm(note) does the work and may throw.
 * blocked: why it cannot be done now, shown instead of the confirm button.
 * note: { label, placeholder, missing } asks for a required note.
 */
export default function ConfirmDialog({ title, children, confirmLabel, busyLabel, cancelLabel = 'Cancel', blocked, note, onConfirm, onClose }) {
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  async function submit(e) {
    e.preventDefault();
    if (busy) return;
    if (note && !text.trim()) { setError({ kind: 'error', text: note.missing }); return; }
    setBusy(true); setError(null);
    try { await onConfirm(text.trim()); }
    catch (err) { setError({ kind: 'error', text: `That did not work: ${err.message}.` }); setBusy(false); }
  }

  return (
    <Dialog title={title} onClose={() => !busy && onClose()}>
      {children}
      {blocked ? (
        <>
          <p>{blocked}</p>
          <button type="button" className="btn" onClick={onClose}>Close this message</button>
        </>
      ) : (
        <form onSubmit={submit} noValidate>
          {note && (
            <label className="field"><span>{note.label}</span>
              <textarea value={text} onChange={(e) => setText(e.target.value)} maxLength={2000} required placeholder={note.placeholder} />
            </label>
          )}
          <SeenNotice note={error} />
          <div className="btn-row">
            <button type="button" className="btn btn-quiet" onClick={onClose} disabled={busy}>{cancelLabel}</button>
            <button className="btn btn-danger" disabled={busy}>{busy ? busyLabel : confirmLabel}</button>
          </div>
        </form>
      )}
    </Dialog>
  );
}
