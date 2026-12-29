import { useCallback, useMemo, useState } from 'react';
import Dialog from '../../components/Dialog.jsx';
import Notice from '../../components/Notice.jsx';
import StatusLamp, { toneOf } from '../../components/StatusLamp.jsx';
import { useLiveQuery } from '../../hooks/useLiveQuery.js';
import { listBookings } from '../../lib/api.js';
import {
  HOURS_PER_DAY, LOAD, OPEN_HOUR, TZ,
  addDays, bookedHours, bookingsByMachineDay, dayKey, isClosed, keyToDate, loadLevel,
} from '../../lib/availability.js';
import { REQUEST_STATUS, fmtDateTime, todayISO } from '../../lib/format.js';
import { istTime, toISO } from './time.js';
import { requestProfile } from '../../lib/requestProfiles.js';
import { slotLabel } from '../../components/slots.js';

const VIEWS = [
  { id: 'month', label: 'Month' },
  { id: 'week', label: 'Week' },
  { id: 'day', label: 'Day' },
];
const DOW = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

const noon = (key) => new Date(`${key}T12:00:00+05:30`);
const fmtKey = (key, opts) => noon(key).toLocaleDateString('en-IN', { timeZone: TZ, ...opts });
const mondayOf = (key) => addDays(key, -((noon(key).getUTCDay() + 6) % 7));

function shiftMonth(key, n) {
  const [y, m] = key.split('-').map(Number);
  const d = new Date(Date.UTC(y, m - 1 + n, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-01`;
}

function rangeOf(view, anchor) {
  if (view === 'day') return { first: anchor, last: anchor };
  if (view === 'week') { const f = mondayOf(anchor); return { first: f, last: addDays(f, 6) }; }
  const f = mondayOf(`${anchor.slice(0, 7)}-01`);
  const monthEnd = addDays(shiftMonth(anchor, 1), -1);
  return { first: f, last: addDays(mondayOf(monthEnd), 6) };
}

const daysBetween = (first, last) => {
  const out = [];
  for (let k = first; k <= last; k = addDays(k, 1)) out.push(k);
  return out;
};

const slotText = (s) => `${istTime(s.start)} to ${istTime(s.end)}`;
const levelLabel = (key, level) => (level === 'closed' ? 'Closed' : LOAD[level].label);

export default function Calendar({ requests, machines, onReschedule }) {
  const [view, setView] = useState('month');
  const [anchor, setAnchor] = useState(todayISO());
  const [category, setCategory] = useState('');
  const [showAll, setShowAll] = useState(false);
  const [detail, setDetail] = useState(null);
  const today = todayISO();

  const { first, last } = useMemo(() => rangeOf(view, anchor), [view, anchor]);
  const { data: rows, error, loading } = useLiveQuery(
    () => listBookings({ from: toISO(first, '00:00'), to: toISO(addDays(last, 1), '00:00') }),
    ['bookings', 'requests', 'machines'], [first, last],
  );

  const categories = useMemo(() => [...new Set(machines.map((m) => m.category).filter(Boolean))].sort(), [machines]);
  const shownMachines = useMemo(
    () => machines.filter((m) => m.active !== false && (!category || m.category === category)),
    [machines, category],
  );
  const machineIds = useMemo(() => new Set(shownMachines.map((m) => m.id)), [shownMachines]);
  const byMachineDay = useMemo(
    () => bookingsByMachineDay((rows || []).filter((b) => machineIds.has(b.machine_id))),
    [rows, machineIds],
  );
  const reqById = useMemo(() => new Map(requests.map((r) => [r.id, r])), [requests]);
  const machineById = useMemo(() => new Map(machines.map((m) => [m.id, m])), [machines]);

  // Slots for one day across all shown machines, tagged with the machine.
  const daySlots = useCallback((key) => shownMachines.flatMap(
    (m) => (byMachineDay[m.id]?.[key] || []).map((s) => ({ ...s, machine: m })),
  ), [shownMachines, byMachineDay]);

  const closeDetail = useCallback(() => setDetail(null), []);

  function step(n) {
    if (view === 'month') setAnchor(shiftMonth(anchor, n));
    else setAnchor(addDays(anchor, n * (view === 'week' ? 7 : 1)));
  }
  const openDay = (key) => { setAnchor(key); setView('day'); };
  const openWeek = (key) => { setAnchor(key); setView('week'); };

  const title = view === 'month' ? fmtKey(anchor, { month: 'long', year: 'numeric' })
    : view === 'week' ? `${fmtKey(first, { day: 'numeric', month: 'short' })} to ${fmtKey(last, { day: 'numeric', month: 'short', year: 'numeric' })}`
      : fmtKey(anchor, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  const stepName = view;

  return (
    <div className="ic-cal">
      <div className="ic-cal-bar">
        <div className="ic-cal-nav">
          <button type="button" className="btn btn-quiet btn-sm" onClick={() => step(-1)} aria-label={`Previous ${stepName}`}>Previous</button>
          <button type="button" className="btn btn-quiet btn-sm" onClick={() => setAnchor(today)}>Today</button>
          <button type="button" className="btn btn-quiet btn-sm" onClick={() => step(1)} aria-label={`Next ${stepName}`}>Next</button>
          <h2 className="ic-cal-title" aria-live="polite">{title}</h2>
        </div>
        <div className="ic-cal-ctl">
          <div className="ic-seg" role="group" aria-label="Calendar zoom">
            {VIEWS.map((v) => (
              <button key={v.id} type="button" aria-pressed={view === v.id} onClick={() => setView(v.id)}>{v.label}</button>
            ))}
          </div>
          <label className="ic-cal-cat"><span>Machine category</span>
            <select value={category} onChange={(e) => setCategory(e.target.value)}>
              <option value="">All categories</option>
              {categories.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
          </label>
          {view !== 'month' && (
            <label className="ic-check">
              <input type="checkbox" checked={showAll} onChange={(e) => setShowAll(e.target.checked)} />
              Show all machines
            </label>
          )}
        </div>
      </div>

      {error && (
        <Notice kind="error">{rows ? `Could not refresh the calendar just now, so it may be out of date: ${error}` : `Could not load the calendar: ${error}`}</Notice>
      )}

      <div className="load-key" aria-label="Colour key">
        <span className="load-free">Mostly free</span>
        <span className="load-medium">Filling up</span>
        <span className="load-busy">Busy</span>
        <span className="load-closed">Closed</span>
      </div>
      {view === 'month' && (
        <p className="ic-muted ic-cal-note">Each day takes the colour of its busiest machine, out of {HOURS_PER_DAY} workshop hours (9:00 to 17:00). Open a day to see every machine.</p>
      )}

      {loading && !rows && <p className="loading" role="status">Loading the calendar</p>}
      {rows && (
        <>
          {view === 'month' && (
            <MonthView
              anchor={anchor} first={first} last={last} today={today}
              capacity={HOURS_PER_DAY * Math.max(shownMachines.length, 1)}
              daySlots={daySlots} onDay={openDay} onWeek={openWeek}
            />
          )}
          {view === 'week' && (
            <WeekView
              first={first} today={today} machines={shownMachines} showAll={showAll}
              byMachineDay={byMachineDay} reqById={reqById} onDay={openDay}
            />
          )}
          {view === 'day' && (
            <DayView
              dkey={anchor} machines={shownMachines} showAll={showAll}
              byMachineDay={byMachineDay} reqById={reqById} onOpen={setDetail}
            />
          )}
        </>
      )}

      {detail && (
        <Dialog title={`${detail.req?.ref_code || 'Booking'} details`} onClose={closeDetail}>
          <Detail d={detail} machine={machineById.get(detail.slot.machine_id)} />
          <div className="btn-row">
            {detail.req?.status === 'scheduled' && (
              <button type="button" className="btn btn-primary btn-sm" onClick={() => { closeDetail(); onReschedule(detail.req); }}>Reschedule</button>
            )}
            <button type="button" className="btn btn-quiet btn-sm" onClick={closeDetail}>Close</button>
          </div>
        </Dialog>
      )}
    </div>
  );
}

const RANK = { closed: -1, free: 0, medium: 1, busy: 2 };
/** Colour a day by its busiest machine, so one fully booked lathe shows red. */
function busiestLevel(key, slots) {
  if (isClosed(key)) return 'closed';
  const perMachine = {};
  slots.forEach((s) => { (perMachine[s.machine_id || s.machine?.id] ||= []).push(s); });
  let worst = 'free';
  Object.values(perMachine).forEach((list) => {
    const l = loadLevel(key, list);
    if (RANK[l] > RANK[worst]) worst = l;
  });
  return worst;
}

function MonthView({ anchor, first, last, today, capacity, daySlots, onDay, onWeek }) {
  const days = daysBetween(first, last);
  const weeks = [];
  for (let i = 0; i < days.length; i += 7) weeks.push(days.slice(i, i + 7));
  const month = anchor.slice(0, 7);
  return (
    <div className="ic-scroll">
      <table className="ic-month">
        <caption className="sr-only">Bookings by day. Select a day to see its timetable or a week to see the whole week.</caption>
        <thead>
          <tr>
            <th scope="col"><span className="sr-only">Week</span></th>
            {DOW.map((d) => <th key={d} scope="col">{d}</th>)}
          </tr>
        </thead>
        <tbody>
          {weeks.map((w) => (
            <tr key={w[0]}>
              <th scope="row" className="ic-wk">
                <button type="button" onClick={() => onWeek(w[0])} aria-label={`Week starting ${fmtKey(w[0], { day: 'numeric', month: 'long' })}`}>
                  {fmtKey(w[0], { day: 'numeric', month: 'short' })}
                </button>
              </th>
              {w.map((k) => {
                const slots = daySlots(k);
                const level = busiestLevel(k, slots);
                const counts = {};
                const jobs = new Set();
                slots.forEach((s) => { counts[s.machine.code] = (counts[s.machine.code] || 0) + 1; jobs.add(s.request_id || s.booking_id); });
                const list = Object.entries(counts).map(([c, n]) => (n > 1 ? `${c} ×${n}` : c)).join(', ');
                const hrs = bookedHours(k, slots);
                const label = `${fmtKey(k, { weekday: 'long', day: 'numeric', month: 'long' })}, ${levelLabel(k, level)}, ${jobs.size} ${jobs.size === 1 ? 'job' : 'jobs'}${list ? `: ${list}` : ''}. Open day`;
                return (
                  <td key={k} className={`load-${level}`}>
                    <button
                      type="button" aria-label={label}
                      className={`ic-daycell${k.startsWith(month) ? '' : ' is-out'}${k === today ? ' is-today' : ''}`}
                      onClick={() => onDay(k)}
                    >
                      <span className="ic-daynum">{Number(k.slice(8))}</span>
                      <span className="ic-daylevel">{levelLabel(k, level)}</span>
                      {jobs.size > 0 && <span className="ic-daycount">{jobs.size} {jobs.size === 1 ? 'job' : 'jobs'}, {Math.round(hrs * 10) / 10} h</span>}
                      {list && <span className="ic-daycodes">{list}</span>}
                    </button>
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function rowsFor(machines, showAll, byMachineDay, keys) {
  return machines.filter((m) => showAll || keys.some((k) => byMachineDay[m.id]?.[k]?.length));
}

function WeekView({ first, today, machines, showAll, byMachineDay, reqById, onDay }) {
  const days = daysBetween(first, addDays(first, 6));
  const rows = rowsFor(machines, showAll, byMachineDay, days);
  if (!rows.length) return <div className="empty"><h3>Nothing booked this week</h3><p>Use Show all machines to see every machine, or go to another week.</p></div>;
  return (
    <div className="ic-scroll">
      <table className="ic-week">
        <caption className="sr-only">Machine bookings for the week</caption>
        <thead>
          <tr>
            <th scope="col">Machine</th>
            {days.map((k) => (
              <th key={k} scope="col" className={k === today ? 'is-today' : ''}>
                <button type="button" onClick={() => onDay(k)} aria-label={`Open ${fmtKey(k, { weekday: 'long', day: 'numeric', month: 'long' })}`}>
                  {fmtKey(k, { weekday: 'short', day: 'numeric' })}
                </button>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((m) => (
            <tr key={m.id}>
              <th scope="row"><strong>{m.code}</strong> <span className="ic-muted">{m.name}</span></th>
              {days.map((k) => {
                const slots = byMachineDay[m.id]?.[k] || [];
                const level = loadLevel(k, slots);
                const label = `${m.code}, ${fmtKey(k, { weekday: 'long', day: 'numeric', month: 'long' })}, ${levelLabel(k, level)}${slots.length ? `: ${slots.map((s) => `${slotText(s)} ${reqById.get(s.request_id)?.ref_code || ''}`).join(', ')}` : ''}`;
                return (
                  <td key={k} className={`load-${level}`} aria-label={label}>
                    <span className="ic-cell-level">{levelLabel(k, level)}</span>
                    {slots.map((s, i) => (
                      <span key={i} className="ic-cell-slot">
                        {slotText(s)}
                        <span className="ic-muted ic-nowrap"> {reqById.get(s.request_id)?.ref_code || 'Booked'}</span>
                      </span>
                    ))}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function DayView({ dkey, machines, showAll, byMachineDay, reqById, onOpen }) {
  const rows = rowsFor(machines, showAll, byMachineDay, [dkey]);
  // Workshop hours, stretched to fit anything booked outside them.
  const midnight = keyToDate(dkey).getTime();
  const booked = rows.flatMap((m) => byMachineDay[m.id]?.[dkey] || []);
  const firstHour = Math.min(OPEN_HOUR, ...booked.map((s) => Math.floor((s.start.getTime() - midnight) / 36e5)));
  const lastHour = Math.max(OPEN_HOUR + HOURS_PER_DAY, ...booked.map((s) => Math.ceil((s.end.getTime() - midnight) / 36e5)));
  const hours = Array.from({ length: lastHour - firstHour }, (_, i) => firstHour + i);
  const columns = { gridTemplateColumns: `repeat(${hours.length}, 1fr)` };
  const open = midnight + firstHour * 36e5;
  const span = hours.length * 36e5;
  return (
    <>
      {isClosed(dkey) && <p className="ic-muted">The workshop is closed on Sundays.</p>}
      {!rows.length ? (
        <div className="empty"><h3>Nothing booked this day</h3><p>Use Show all machines to see every machine, or go to another day.</p></div>
      ) : (
        <div className="ic-scroll">
          <div className="ic-tt" role="list" aria-label={`Timetable for ${fmtKey(dkey, { weekday: 'long', day: 'numeric', month: 'long' })}`}>
            <div className="ic-tt-row ic-tt-head" aria-hidden="true">
              <div className="ic-tt-label">Machine</div>
              <div className="ic-tt-track" style={columns}>
                {hours.map((h) => <span key={h} className="ic-tt-hour">{`${String(h).padStart(2, '0')}:00`}</span>)}
              </div>
            </div>
            {rows.map((m) => {
              const slots = byMachineDay[m.id]?.[dkey] || [];
              const level = loadLevel(dkey, slots);
              return (
                <div key={m.id} className="ic-tt-row" role="listitem">
                  <div className="ic-tt-label">
                    <strong>{m.code}</strong>
                    <span className="ic-muted">{m.name}</span>
                    <span className={`ic-tt-level load-${level}`}>{levelLabel(dkey, level)}</span>
                  </div>
                  <div className="ic-tt-track" style={columns}>
                    {hours.map((h) => <span key={h} className="ic-tt-line" aria-hidden="true" />)}
                    {slots.map((s, i) => {
                      const req = reqById.get(s.request_id);
                      const left = Math.max(0, (s.start.getTime() - open) / span) * 100;
                      const width = Math.max(2, (Math.min(s.end.getTime(), open + span) - Math.max(s.start.getTime(), open)) / span * 100);
                      return (
                        <button
                          key={i} type="button"
                          className={`ic-block ${req ? toneOf(req.status) : 'tone-muted'}`}
                          style={{ left: `${left}%`, width: `${width}%` }}
                          aria-label={`${m.code}, ${slotText(s)}, ${req ? `${req.ref_code}, ${req.title}, ${req.student?.full_name || 'student'}` : 'booked'}. Show details`}
                          onClick={() => onOpen({ slot: s, req })}
                        >
                          <span className="ic-block-ref">{req?.ref_code || 'Booked'}</span>
                          <span className="ic-block-line">{req?.title}</span>
                          <span className="ic-block-line">{req?.student?.full_name}</span>
                          <span className="ic-block-line">{req?.operator?.full_name ? `Operator ${req.operator.full_name}` : ''}</span>
                          {req && <span className="ic-block-line ic-block-status">{statusText(req.status)}</span>}
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </>
  );
}


const statusText = (s) => REQUEST_STATUS[s]?.label || s;

function Detail({ d, machine }) {
  const { req, slot } = d;
  if (!req) {
    return <p>This booking is on {machine?.code || 'a machine'} from {slotText(slot)}. Details of the request are not available.</p>;
  }
  const s = req.student || {};
  const prof = requestProfile(req.machine || machine);
  return (
    <>
      <p className="ic-dialog-sub"><StatusLamp status={req.status} /></p>
      <dl className="ic-facts ic-detail">
        <div><dt>Job</dt><dd>{req.title}</dd></div>
        <div><dt>Machine</dt><dd>{machine ? `${machine.code} ${machine.name}` : 'Unknown'}</dd></div>
        <div><dt>Time</dt><dd>{req.scheduled_start ? slotLabel(req.scheduled_start, req.scheduled_end) : `${dayKey(slot.start)} ${slotText(slot)}`}</dd></div>
        <div><dt>Student</dt><dd>{s.full_name || 'Name not given'}{s.reg_no ? `, ${s.reg_no}` : ''}</dd></div>
        <div><dt>Operator</dt><dd>{req.operator?.full_name || 'Not assigned'}</dd></div>
        <div><dt>Faculty guide</dt><dd>{req.guide?.full_name || req.faculty_guide || 'Not given'}</dd></div>
        <div><dt>{prof.detail.label}</dt><dd>{req.material || 'Not given'}</dd></div>
        <div><dt>{prof.quantity.label}</dt><dd>{req.quantity ?? 'Not given'}</dd></div>
        <div><dt>Sent</dt><dd>{fmtDateTime(req.created_at)}</dd></div>
      </dl>
      {req.purpose && <p className="ic-purpose"><span>Purpose</span> {req.purpose}</p>}
      {req.incharge_note && <p className="ic-purpose"><span>In-charge note</span> {req.incharge_note}</p>}
      {req.operator_note && <p className="ic-purpose"><span>Operator note</span> {req.operator_note}</p>}
    </>
  );
}

