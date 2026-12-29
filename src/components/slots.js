// Wording and times for bookings, shared by the student, in-charge and operator pages.
import { fmtDateTime, fmtSlot, fmtTime } from '../lib/format.js';

const dayOf = (d) => new Date(d).toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });

/** A slot as text. Names both days when the job runs past midnight. */
export const slotLabel = (start, end) => (start && end && dayOf(start) !== dayOf(end)
  ? `${fmtDateTime(start)} to ${fmtDateTime(end)}` : fmtSlot(start, end));

/** 'room' or 'machine', from a machine row or a request's machine that carries its facility. */
export const placeNoun = (machine) => (machine?.facility?.kind === 'room' ? 'room' : 'machine');

/** Minutes between two dates as "1 h 20 min" or "35 min". */
export function fmtDuration(ms) {
  const mins = Math.max(0, Math.round(ms / 60000));
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  if (!h) return `${m} min`;
  return m ? `${h} h ${m} min` : `${h} h`;
}
/** "Wed 9 Dec" */
export const fmtWeekday = (d) =>
  new Date(d).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'Asia/Kolkata' });

/**
 * Why a scheduled job cannot be started yet, or null. machine is the live row.
 * whereToFix: how this person marks a machine available. The database checks the same limits.
 */
export function whyNotStart(start, machine, now, earlyMinutes, whereToFix) {
  if (machine && (machine.active === false || isDown(machine))) return `${machine.code} is marked as down. ${whereToFix}`;
  if (start && start - now > earlyMinutes * 6e4) {
    const from = new Date(start - earlyMinutes * 6e4);
    const day = dayOf(from) === dayOf(now) ? '' : ` on ${fmtWeekday(from)}`;
    return `You can start this from ${fmtTime(from)}${day}${earlyMinutes ? `, ${fmtDuration(earlyMinutes * 6e4)} before its slot` : ''}.`;
  }
  return null;
}

export const isDown = (m) => m?.status === 'maintenance' || m?.status === 'out_of_service';

/** { date, time } in IST for the "Back by" inputs, blank when not set or already past. */
export function backByParts(iso) {
  if (!iso || new Date(iso) <= new Date()) return { date: '', time: '' };
  return {
    date: dayOf(iso),
    time: new Date(iso).toLocaleTimeString('en-GB', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', hour12: false }),
  };
}

/** The inputs as an ISO time, or null when left blank. Throws a readable Error if they do not make sense. */
export function backByISO({ date, time }) {
  if (!date && !time) return null;
  if (!date || !time) throw new Error('Fill in both the date and the time for "Back by", or leave both blank.');
  const at = new Date(`${date}T${time}:00+05:30`);
  if (Number.isNaN(at.getTime())) throw new Error('Check the "Back by" date and time.');
  if (at <= new Date()) throw new Error('The "Back by" time must be in the future.');
  return at.toISOString();
}

