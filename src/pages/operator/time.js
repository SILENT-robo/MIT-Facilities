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
