import { openText } from '../../lib/availability.js';

/** Which facility to book from. Shown only when more than one is open. */
export default function FacilityChoice({ facilities, chosen, rules, onChoose, disabled }) {
  return (
    <div className="st-group">
      <h3 className="st-group-title" id="st-fac-h">Choose a facility</h3>
      <div className="st-facs" role="group" aria-labelledby="st-fac-h">
        {facilities.map((f) => (
          <button key={f.id} type="button" className="st-fac" aria-pressed={f.id === chosen?.id} disabled={disabled} onClick={() => onChoose(f)}>
            <strong>{f.name}</strong>
            {f.location_text && <span>{f.location_text}</span>}
            <span>Open {openText(rules, f)}</span>
          </button>
        ))}
      </div>
      {chosen?.description && <p className="st-muted st-fac-about">{chosen.description}</p>}
      <FacilityRules facility={chosen} />
    </div>
  );
}

/** The facility's own rules. Long ones start folded. */
export function FacilityRules({ facility }) {
  const text = facility?.rules;
  if (!text) return null;
  const long = text.length > 300 || text.split('\n').length > 5;
  return long ? (
    <details className="st-rules"><summary>Rules of {facility.name}</summary><p>{text}</p></details>
  ) : (
    <div className="st-rules"><strong>Rules of {facility.name}</strong><p>{text}</p></div>
  );
}
