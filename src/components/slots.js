// Wording and times for bookings, shared by the student, in-charge and operator pages.
import { fmtDateTime, fmtSlot } from '../lib/format.js';

const dayOf = (d) => new Date(d).toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });

/** A slot as text. Names both days when the job runs past midnight. */
export const slotLabel = (start, end) => (start && end && dayOf(start) !== dayOf(end)
  ? `${fmtDateTime(start)} to ${fmtDateTime(end)}` : fmtSlot(start, end));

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

