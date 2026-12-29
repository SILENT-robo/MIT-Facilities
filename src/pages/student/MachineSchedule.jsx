import { useEffect } from 'react';
import { listBookings } from '../../lib/api.js';
import { fmtTime, todayISO } from '../../lib/format.js';
import { useLiveQuery } from '../../hooks/useLiveQuery.js';
import {
  bookingsByMachineDay, loadLevel, freeGaps, bookedHours, addDays, keyToDate, weekday, LOAD,
} from '../../lib/availability.js';

const MAX_SPAN = 60; // more days than this makes the calendar too long to use
const tz = 'Asia/Kolkata';
const fmtKey = (k, opts) => keyToDate(k).toLocaleDateString('en-IN', { timeZone: tz, ...opts });
const hoursText = (h) => `${Number.isInteger(h) ? h : h.toFixed(1)} h`;
const SHORT = { free: 'Free', medium: 'Filling', busy: 'Busy', closed: 'Closed' };

/** Month slot picker for one machine or room. No names, just times. rules: with the facility's own hours already in. */
export default function MachineSchedule({ machine, rules, selectedDate, onSelectDate, onLevel }) {
  const today = todayISO();
  const span = Math.min(rules.booking_horizon_days, MAX_SPAN);
  const last = addDays(today, span);
  const { data, loading, error } = useLiveQuery(() => {
    return listBookings({
      from: keyToDate(today).toISOString(),
      to: keyToDate(addDays(last, 1)).toISOString(),
    });
  }, ['bookings'], [today, last]);

  const byDay = bookingsByMachineDay(data || [])[machine.id] || {};

  // Build Mon-Sun week rows covering today..last.
  const lead = (weekday(today) + 6) % 7;
  const cells = [];
  for (let i = -lead; i <= span; i++) cells.push(addDays(today, i));
  while (cells.length % 7) cells.push(null);
  const weeks = [];
  for (let i = 0; i < cells.length; i += 7) weeks.push(cells.slice(i, i + 7));
  const dayNames = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

  const sel = selectedDate && selectedDate >= today && selectedDate <= last ? selectedDate : null;
  const selSlots = sel ? byDay[sel] || [] : [];
  const selLevel = sel ? loadLevel(sel, selSlots, undefined, rules) : null;

  const levelNow = data ? selLevel : null;
  useEffect(() => { onLevel?.(levelNow); }, [levelNow, onLevel]);

  return (
    <section className="panel st-schedule" aria-labelledby="st-sched-h">
      <h3 id="st-sched-h">Pick a day for {machine.code}</h3>
      <p className="st-schedule-intro">The next {span} days. Green days are mostly free, yellow days are filling up and red days are busy. Choose a day to use it as your preferred date.</p>
      {error && (
        <p className="st-muted">
          {data ? 'Could not refresh the bookings just now, so these may be a little out of date.' : 'Could not load bookings right now. You can still send your request.'}
        </p>
      )}
      {loading && <p className="st-muted">Loading bookings</p>}
      {data && (
        <>
          <div className="load-key" aria-label="Colour key">
            <span className="load-free">{LOAD.free.label}</span>
            <span className="load-medium">{LOAD.medium.label}</span>
            <span className="load-busy">{LOAD.busy.label}</span>
            <span className="load-closed">{LOAD.closed.label}</span>
          </div>
          <div className="st-cal" role="group" aria-label={`Next ${span} days`}>
            <div className="st-cal-head" aria-hidden="true">
              {dayNames.map((n) => <span key={n}>{n}</span>)}
            </div>
            {weeks.map((w, wi) => (
              <div className="st-cal-week" key={wi}>
                {w.map((k, ci) => {
                  if (!k || k < today || k > last) return <span key={ci} className="st-cal-blank" aria-hidden="true" />;
                  const slots = byDay[k] || [];
                  const level = loadLevel(k, slots, undefined, rules);
                  const hrs = bookedHours(k, slots, rules);
                  const closed = level === 'closed';
                  const label = `${fmtKey(k, { weekday: 'long', day: 'numeric', month: 'long' })}, ${LOAD[level].label}${closed ? '' : `, ${hoursText(hrs)} booked`}`;
                  return (
                    <button
                      key={k}
                      type="button"
                      className={`st-cal-day load-${level}`}
                      aria-pressed={k === sel}
                      aria-label={label}
                      disabled={closed}
                      onClick={() => onSelectDate(k)}
                    >
                      <span className="st-cal-num">{fmtKey(k, { day: 'numeric' })}</span>
                      <span className="st-cal-mon">{k.endsWith('-01') || k === today ? fmtKey(k, { month: 'short' }) : ''}</span>
                      <span className="st-cal-cue">{closed ? 'Closed' : hrs > 0 ? hoursText(hrs) : SHORT[level]}</span>
                    </button>
                  );
                })}
              </div>
            ))}
          </div>

          {sel && (
            <div className="st-day-detail" aria-live="polite">
              <h4>{fmtKey(sel, { weekday: 'long', day: 'numeric', month: 'long' })}: {LOAD[selLevel].label.toLowerCase()}</h4>
              <p className="st-muted">Booked</p>
              {selSlots.length === 0
                ? <p className="st-free">Nothing booked.</p>
                : <ul className="st-times">{selSlots.map((s, i) => <li key={i}>{fmtTime(s.start)} to {fmtTime(s.end)}</li>)}</ul>}
              <p className="st-muted">Free</p>
              {freeGaps(sel, selSlots, rules).length === 0
                ? <p>No free time.</p>
                : <ul className="st-times">{freeGaps(sel, selSlots, rules).map((g, i) => <li key={i} className="st-free">{fmtTime(g.start)} to {fmtTime(g.end)}</li>)}</ul>}
            </div>
          )}
        </>
      )}
    </section>
  );
}
