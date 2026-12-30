import { todayISO } from '../lib/format.js';
import './BackByFields.css';

/** Optional date and time (IST) a machine should be working again. value: { date, time }. */
export default function BackByFields({ value, onChange, children }) {
  return (
    <fieldset className="backby">
      <legend>Back by (optional)</legend>
      <div className="backby-inputs">
        <label className="field"><span>Date</span>
          <input type="date" min={todayISO()} value={value.date}
            onChange={(e) => onChange({ date: e.target.value, time: e.target.value ? value.time || '09:00' : '' })} />
        </label>
        <label className="field"><span>Time</span>
          <input type="time" value={value.time} onChange={(e) => onChange({ ...value, time: e.target.value })} />
        </label>
      </div>
      <small>{children}</small>
    </fieldset>
  );
}
