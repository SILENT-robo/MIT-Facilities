import { listBookings } from '../../lib/api.js';
import { parseRange, fmtTime } from '../../lib/format.js';
import { useLiveQuery } from '../../hooks/useLiveQuery.js';

const DAYS = 7;
const tz = 'Asia/Kolkata';
const dayKey = (d) => d.toLocaleDateString('en-CA', { timeZone: tz });
const dayLabel = (d) => d.toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', timeZone: tz });

/** Booked time on one machine over the next week. No names, just times. */
export default function MachineSchedule({ machine }) {
  const { data, loading, error } = useLiveQuery(() => {
    const from = new Date();
    const to = new Date(from.getTime() + DAYS * 864e5);
    return listBookings({ from: from.toISOString(), to: to.toISOString() });
  }, ['bookings'], []);

  const start = new Date();
  const days = Array.from({ length: DAYS }, (_, i) => new Date(start.getTime() + i * 864e5));
  const byDay = {};
  (data || [])
    .filter((b) => b.machine_id === machine.id)
    .map((b) => parseRange(b.during))
    .filter(Boolean)
    .sort((a, b) => a.start - b.start)
    .forEach((r) => { (byDay[dayKey(r.start)] ||= []).push(r); });

  return (
    <aside className="panel st-schedule" aria-labelledby="st-sched-h">
      <h3 id="st-sched-h">When {machine.code} is booked</h3>
      <p className="st-schedule-intro">Booked time over the next 7 days. Pick a preferred date with free time if you can.</p>
      {error && <p className="st-muted">Could not load bookings right now. You can still send your request.</p>}
      {loading && <p className="st-muted">Loading bookings</p>}
      {!loading && !error && (
        <dl className="st-days">
          {days.map((d) => {
            const slots = byDay[dayKey(d)] || [];
            return (
              <div key={dayKey(d)} className="st-day">
                <dt>{dayLabel(d)}</dt>
                <dd>
                  {slots.length === 0
                    ? <span className="st-free">Free</span>
                    : slots.map((s, i) => <span key={i} className="st-slot">{fmtTime(s.start)} to {fmtTime(s.end)}</span>)}
                </dd>
              </div>
            );
          })}
        </dl>
      )}
    </aside>
  );
}
