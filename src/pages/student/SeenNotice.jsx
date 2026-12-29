import { useEffect, useRef } from 'react';
import Notice from '../../components/Notice.jsx';
import './SeenNotice.css';

/**
 * A notice that is brought into view and focused when it appears.
 * note: { kind, text } or null. Pass a new object each time, so the same message twice still moves the page.
 */
export default function SeenNotice({ note, onDismiss }) {
  const ref = useRef(null);
  useEffect(() => {
    if (!note) return;
    ref.current?.focus({ preventScroll: true });
    ref.current?.scrollIntoView({ block: 'nearest' });
  }, [note]);
  if (!note) return null;
  return (
    <div ref={ref} tabIndex={-1} className="seen-notice">
      <Notice kind={note.kind || 'success'} onDismiss={onDismiss}>{note.text}</Notice>
    </div>
  );
}
