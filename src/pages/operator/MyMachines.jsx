import MachinePlate from '../../components/MachinePlate.jsx';
import { fmtDateTime } from '../../lib/format.js';

/** Nameplates for the machines this operator looks after. */
export default function MyMachines({ machines, onReport }) {
  if (!machines.length) {
    return (
      <div className="empty">
        <h3>No machines assigned to you yet</h3>
        <p>Ask the workshop in-charge to assign you to the machines you run. They will show up here, and you can report their status from this page.</p>
      </div>
    );
  }
  return (
    <div className="plate-grid op-plates">
      {machines.map((m) => (
        <div key={m.id} className="op-plate-wrap">
          <MachinePlate machine={m} showDescription={false} showNote={false} />
          {m.status_note && (
            <p className="op-status-note">
              {m.status_note}
              {m.updated_at && <small>Updated {fmtDateTime(m.updated_at)}</small>}
            </p>
          )}
          <button type="button" className="btn op-btn-lg op-report" onClick={() => onReport(m)}>
            Report machine status
          </button>
        </div>
      ))}
    </div>
  );
}
