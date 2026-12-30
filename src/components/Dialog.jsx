import { useEffect, useId, useRef } from 'react';

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), summary, [tabindex]:not([tabindex="-1"])';
const isShown = (el) => el.getClientRects().length > 0;

const open = []; // open dialogs, the newest last. Only that one listens to the keyboard.
let unlock = null;

/** Stop the page behind from scrolling, without it jumping sideways as the scrollbar goes. */
function lockScroll() {
  const { body, documentElement } = document;
  const before = { overflow: body.style.overflow, paddingRight: body.style.paddingRight };
  const bar = window.innerWidth - documentElement.clientWidth;
  body.style.overflow = 'hidden';
  if (bar > 0) body.style.paddingRight = `${bar}px`;
  unlock = () => { Object.assign(body.style, before); unlock = null; };
}

export default function Dialog({ title, onClose, children }) {
  const ref = useRef(null);
  const headingId = useId();
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  const pressedBackdrop = useRef(false);

  useEffect(() => {
    const box = ref.current;
    const opener = document.activeElement;
    const me = {};
    open.push(me);
    if (open.length === 1) lockScroll();
    const stops = () => [...box.querySelectorAll(FOCUSABLE)].filter(isShown);
    (stops().find((el) => el.matches('input, select, textarea, button')) || box).focus();

    const onKey = (e) => {
      if (open[open.length - 1] !== me || e.defaultPrevented) return;
      if (e.key === 'Escape') { closeRef.current(); return; }
      if (e.key !== 'Tab') return;
      const list = stops();
      const at = document.activeElement;
      const inside = box.contains(at) && at !== box;
      if (!list.length) { e.preventDefault(); box.focus(); return; }
      const firstStop = list[0];
      const lastStop = list[list.length - 1];
      if (e.shiftKey && (!inside || at === firstStop)) { e.preventDefault(); lastStop.focus(); }
      else if (!e.shiftKey && (!inside || at === lastStop)) { e.preventDefault(); firstStop.focus(); }
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      open.splice(open.indexOf(me), 1);
      if (!open.length) unlock?.();
      if (opener instanceof HTMLElement && opener.isConnected) opener.focus({ preventScroll: true });
    };
  }, []);

  // Close only when the press starts and ends on the backdrop, so selecting text and letting go outside is safe.
  return (
    <div
      className="dialog-backdrop"
      onMouseDown={(e) => { pressedBackdrop.current = e.target === e.currentTarget; }}
      onMouseUp={(e) => { if (e.target !== e.currentTarget) pressedBackdrop.current = false; }}
      onClick={(e) => { if (e.target === e.currentTarget && pressedBackdrop.current) onClose(); pressedBackdrop.current = false; }}
    >
      <div className="dialog" role="dialog" aria-modal="true" aria-labelledby={headingId} ref={ref} tabIndex={-1}>
        <h2 id={headingId}>{title}</h2>
        {children}
      </div>
    </div>
  );
}
