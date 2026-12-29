// How full a machine is on each day, shared by the student slot picker and
// the in-charge calendar so both use the same colours and thresholds.
import { parseRange } from './format.js';

export const TZ = 'Asia/Kolkata';
export const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
/** The usual workshop hours, IST, for when the booking rules are not at hand. */
export const OPEN_HOUR = 9;
export const CLOSE_HOUR = 17;
export const HOURS_PER_DAY = CLOSE_HOUR - OPEN_HOUR;

const toHours = (time, usual) => {
  const [h, m] = String(time || '').split(':').map(Number);
  return Number.isFinite(h) ? h + (m || 0) / 60 : usual;
};
/** Opening hours from useBookingRules() as numbers: 9.5 is half past nine. Sunday is 0 in closedDays. */
export function workshopHours(rules) {
  const open = toHours(rules?.open_time, OPEN_HOUR);
  const close = toHours(rules?.close_time, CLOSE_HOUR);
  return { open, close, hours: close - open, closedDays: rules?.closed_weekdays || [0] };
}
/** The rules with a facility's own hours in place of the general ones, where it has any. */
export const rulesAt = (rules, facility) => ({
  ...rules,
  open_time: facility?.open_time || rules?.open_time,
  close_time: facility?.close_time || rules?.close_time,
  closed_weekdays: facility?.closed_weekdays || rules?.closed_weekdays,
});
/** '9:00 to 17:00' */
export function hoursText(rules) {
  const { open, close } = workshopHours(rules);
  const show = (h) => `${Math.floor(h)}:${String(Math.round((h % 1) * 60)).padStart(2, '0')}`;
  return `${show(open)} to ${show(close)}`;
}

/** '9:00 to 17:00, closed on Sunday', with the general hours where the facility has none of its own. */
export function openText(rules, facility) {
  const own = rulesAt(rules, facility);
  const closed = [...workshopHours(own).closedDays].sort((a, b) => (a || 7) - (b || 7)).map((d) => DAYS[d]);
  const list = closed.length > 1 ? `${closed.slice(0, -1).join(', ')} and ${closed.at(-1)}` : closed[0];
  return `${hoursText(own)}${list ? `, closed on ${list}` : ', every day'}`;
}

/** Load bands. free < 40% booked, medium 40–75%, busy > 75%. */
export const LOAD = {
  free:   { label: 'Mostly free', max: 0.4 },
  medium: { label: 'Filling up',  max: 0.75 },
  busy:   { label: 'Busy',        max: Infinity },
  closed: { label: 'Closed' },
};

/** yyyy-mm-dd of a Date in IST. */
export const dayKey = (d) => new Date(d).toLocaleDateString('en-CA', { timeZone: TZ });

/** Midnight IST of a yyyy-mm-dd key, as a Date. */
export const keyToDate = (key) => new Date(`${key}T00:00:00+05:30`);

/** Add n days to a yyyy-mm-dd key. */
export const addDays = (key, n) => dayKey(new Date(keyToDate(key).getTime() + n * 864e5 + 6 * 36e5));

/** 0 = Sunday … 6 = Saturday, for a yyyy-mm-dd key. */
export const weekday = (key) => new Date(`${key}T12:00:00+05:30`).getUTCDay();

export const isClosed = (key, rules) => workshopHours(rules).closedDays.includes(weekday(key));

/**
 * Turn bookings rows ({ machine_id, during, request_id }) into
 * { [machineId]: { [dayKey]: [{ start, end, request_id }] } }, sorted by start.
 * A booking that crosses midnight is split per day.
 */
export function bookingsByMachineDay(bookings) {
  const out = {};
  for (const b of bookings || []) {
    const r = parseRange(b.during);
    if (!r) continue;
    let s = r.start;
    while (s < r.end) {
      const key = dayKey(s);
      const dayEnd = new Date(keyToDate(key).getTime() + 864e5);
      const e = r.end < dayEnd ? r.end : dayEnd;
      ((out[b.machine_id] ||= {})[key] ||= []).push({ start: s, end: e, request_id: b.request_id, booking_id: b.id });
      s = e;
    }
  }
  for (const m of Object.values(out)) for (const list of Object.values(m)) list.sort((a, b) => a.start - b.start);
  return out;
}

/** Hours booked within workshop hours for a list of {start,end} on one day. */
export function bookedHours(key, slots, rules) {
  const day = workshopHours(rules);
  const open = keyToDate(key).getTime() + day.open * 36e5;
  const close = keyToDate(key).getTime() + day.close * 36e5;
  let ms = 0;
  for (const s of slots || []) {
    const a = Math.max(open, s.start.getTime());
    const b = Math.min(close, s.end.getTime());
    if (b > a) ms += b - a;
  }
  return ms / 36e5;
}

/** 'free' | 'medium' | 'busy' | 'closed' for one machine-day (or many machines: pass capacity). */
export function loadLevel(key, slots, capacityHours, rules) {
  if (isClosed(key, rules)) return 'closed';
  const share = bookedHours(key, slots, rules) / (capacityHours || workshopHours(rules).hours);
  if (share < LOAD.free.max) return 'free';
  if (share <= LOAD.medium.max) return 'medium';
  return 'busy';
}

/** Free gaps (within workshop hours) on one day, as [{start,end}]. */
export function freeGaps(key, slots, rules) {
  if (isClosed(key, rules)) return [];
  const day = workshopHours(rules);
  const open = new Date(keyToDate(key).getTime() + day.open * 36e5);
  const close = new Date(keyToDate(key).getTime() + day.close * 36e5);
  const gaps = [];
  let cur = open;
  for (const s of [...(slots || [])].sort((a, b) => a.start - b.start)) {
    if (s.start > cur) gaps.push({ start: cur, end: s.start < close ? s.start : close });
    if (s.end > cur) cur = s.end;
    if (cur >= close) break;
  }
  if (cur < close) gaps.push({ start: cur, end: close });
  return gaps.filter((g) => g.end - g.start >= 30 * 6e4);
}
