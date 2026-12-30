// IST date/time helpers for the in-charge page. Inputs use local IST
// yyyy-mm-dd and hh:mm; the database gets ISO strings with a +05:30 offset.
const tz = 'Asia/Kolkata';

export const istDate = (d) => new Date(d).toLocaleDateString('en-CA', { timeZone: tz });
export const istTime = (d) =>
  new Date(d).toLocaleTimeString('en-GB', { timeZone: tz, hour: '2-digit', minute: '2-digit', hour12: false });

export const toISO = (date, time) => `${date}T${time}:00+05:30`;

/** Adds hours to an hh:mm string, capped at 23:59 the same day. */
export function addHours(time, hours) {
  const [h, m] = time.split(':').map(Number);
  const total = Math.min(h * 60 + m + Math.round(Number(hours || 0) * 60), 23 * 60 + 59);
  return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
}

/** yyyy-mm-dd plus n days. */
export function shiftDate(date, n) {
  const d = new Date(`${date}T12:00:00+05:30`);
  d.setUTCDate(d.getUTCDate() + n);
  return istDate(d);
}

/** The Monday and the following Monday around a yyyy-mm-dd date: the week the weekly limit counts. */
export function weekOf(date) {
  const day = new Date(`${date}T12:00:00+05:30`).getUTCDay();
  const monday = shiftDate(date, -((day + 6) % 7));
  return { monday, next: shiftDate(monday, 7) };
}

export function dayLabel(date, today) {
  if (date === today) return 'Today';
  if (date === shiftDate(today, 1)) return 'Tomorrow';
  return new Date(`${date}T12:00:00+05:30`).toLocaleDateString('en-IN', {
    weekday: 'long', day: 'numeric', month: 'short', timeZone: tz,
  });
}
