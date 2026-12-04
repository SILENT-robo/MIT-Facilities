// Day helpers for grouping jobs by date in IST.
const TZ = 'Asia/Kolkata';

/** yyyy-mm-dd of a timestamp, in IST. */
export const istDay = (d) => new Date(d).toLocaleDateString('en-CA', { timeZone: TZ });

/** yyyy-mm-dd of the day after `iso` (a yyyy-mm-dd string). */
export function nextDay(iso) {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}

/** "Wed 9 Dec", for the Later group's per-job date. */
export const fmtWeekday = (d) =>
  new Date(d).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', timeZone: TZ });

/** Minutes between two dates as "1 h 20 min" or "35 min". */
export function fmtDuration(ms) {
  const mins = Math.max(0, Math.round(ms / 60000));
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  if (!h) return `${m} min`;
  return m ? `${h} h ${m} min` : `${h} h`;
}
