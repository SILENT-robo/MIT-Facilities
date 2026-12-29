import { useState } from 'react';
import Dialog from './Dialog.jsx';
import SeenNotice from './SeenNotice.jsx';

const SIZE = { sm: ' btn-sm', lg: ' btn-lg' };

/**
 * Asks before something that is hard to undo. onConfirm(note) does the work and may throw.
 * blocked: why it cannot be done now, shown instead of the confirm button.
 * note: { label, placeholder, hint, initial, maxLength, missing, short } asks for a note.
 *   missing makes it required and is shown when it is empty. short: one line instead of a box.
 * tone: 'danger' | 'primary'. confirmFirst: the confirm button comes first. size: 'sm' | 'lg'.
 * problem(message): the text shown when onConfirm throws.
 */
export default function ConfirmDialog({
  title, children, confirmLabel, busyLabel = 'Saving', cancelLabel = 'Cancel', blocked, note, onConfirm, onClose,
  tone = 'danger', confirmFirst = false, size, problem = (m) => `That did not work: ${m}.`,
}) {
  const [text, setText] = useState(note?.initial || '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const sized = SIZE[size] || '';

  async function submit(e) {
    e.preventDefault();
    if (busy) return;
    if (note?.missing && !text.trim()) { setError({ kind: 'error', text: note.missing }); return; }
    setBusy(true); setError(null);
    try { await onConfirm(text.trim()); }
    catch (err) { setError({ kind: 'error', text: problem(err.message) }); setBusy(false); }
  }

  const input = {
    value: text, onChange: (e) => setText(e.target.value), maxLength: note?.maxLength || 2000,
    required: Boolean(note?.missing), placeholder: note?.placeholder,
  };
  const cancel = <button key="cancel" type="button" className={`btn btn-quiet${sized}`} onClick={onClose} disabled={busy}>{cancelLabel}</button>;
  const confirm = <button key="confirm" className={`btn btn-${tone}${sized}`} disabled={busy}>{busy ? busyLabel : confirmLabel}</button>;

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
              {note.short ? <input {...input} /> : <textarea {...input} />}
              {note.hint && <small>{note.hint}</small>}
            </label>
          )}
          <SeenNotice note={error} />
          <div className={`btn-row${size === 'lg' ? ' dialog-actions-lg' : ''}`}>{confirmFirst ? [confirm, cancel] : [cancel, confirm]}</div>
        </form>
      )}
    </Dialog>
  );
}
