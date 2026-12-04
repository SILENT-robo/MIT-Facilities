/** kind: 'success' | 'error' | 'info' */
export default function Notice({ kind = 'success', children, onDismiss }) {
  if (!children) return null;
  return (
    <div className={`notice${kind === 'error' ? ' notice-error' : kind === 'info' ? ' notice-info' : ''}`} role={kind === 'error' ? 'alert' : 'status'}>
      <p>{children}</p>
      {onDismiss && <button className="btn btn-quiet btn-sm" onClick={onDismiss} aria-label="Dismiss">Dismiss</button>}
    </div>
  );
}
