import StatusLamp from './StatusLamp.jsx';
import { fmtDateTime } from '../lib/format.js';

/**
 * The machine nameplate. Pass onSelect to make it a toggle button;
 * pass children to add controls in the foot.
 */
export default function MachinePlate({ machine, onSelect, selected, children, showDescription = true, showNote = true, now = new Date() }) {
  const down = machine.status === 'maintenance' || machine.status === 'out_of_service' || machine.active === false;
  const backBy = down && machine.active !== false && machine.down_until;
  const Tag = onSelect ? 'button' : 'article';
  return (
    <Tag
      className={`plate${down ? ' is-down' : ''}`}
      {...(onSelect ? { type: 'button', 'data-selectable': true, 'aria-pressed': !!selected, onClick: () => onSelect(machine) } : {})}
    >
      <span className="rivets" aria-hidden="true" />
      <span className="plate-code">{machine.code}</span>
      <span>
        <h3 className="plate-name">{machine.name}</h3>
        {showDescription && machine.description && <p className="plate-desc">{machine.description}</p>}
        {showNote && machine.status !== 'available' && machine.status_note && <p className="plate-desc plate-note">{machine.status_note}</p>}
        {backBy && (
          <p className="plate-desc plate-note">
            {new Date(backBy) > now ? 'Back by' : 'Was due back by'} {fmtDateTime(backBy)}
          </p>
        )}
      </span>
      <span className="plate-foot">
        <StatusLamp status={machine.active === false ? 'out_of_service' : machine.status} kind="machine" />
        {children}
      </span>
    </Tag>
  );
}
