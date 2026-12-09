// Shared wording so a status reads the same on all three pages.
export const REQUEST_STATUS = {
  draft:             { label: 'Draft',              tone: 'muted' },
  faculty_review:    { label: 'Waiting for faculty',  tone: 'wait' },
  pending_approval:  { label: 'Waiting for in-charge', tone: 'wait' },
  changes_requested: { label: 'Changes requested',  tone: 'warn' },
  approved:          { label: 'Approved',           tone: 'ok' },
  scheduled:         { label: 'Scheduled',          tone: 'ok' },
  in_progress:       { label: 'On the machine',     tone: 'live' },
  completed:         { label: 'Completed',          tone: 'done' },
  rejected:          { label: 'Rejected',           tone: 'stop' },
  cancelled:         { label: 'Cancelled',          tone: 'muted' },
  no_show:           { label: 'No-show',            tone: 'stop' },
};

export const MACHINE_STATUS = {
  available:      { label: 'Available',      tone: 'ok' },
  in_use:         { label: 'In use',         tone: 'live' },
  maintenance:    { label: 'Maintenance',    tone: 'warn' },
  out_of_service: { label: 'Out of service', tone: 'stop' },
};

const tz = 'Asia/Kolkata';
export const fmtDate = (d) => d ? new Date(d).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: tz }) : '';
export const fmtTime = (d) => d ? new Date(d).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', timeZone: tz }) : '';
export const fmtDateTime = (d) => d ? `${fmtDate(d)}, ${fmtTime(d)}` : '';
export const fmtSlot = (start, end) => start ? `${fmtDate(start)}, ${fmtTime(start)} to ${fmtTime(end)}` : '';

/** Parse a Postgres tstzrange string like ["2026-12-05 09:00:00+00","...") */
export function parseRange(r) {
  if (!r) return null;
  const m = r.match(/^[[(]"?([^",]+)"?,"?([^")]+)"?[\])]$/);
  return m ? { start: new Date(m[1]), end: new Date(m[2]) } : null;
}

/** yyyy-mm-dd for <input type=date> in IST. */
export const todayISO = () => new Date().toLocaleDateString('en-CA', { timeZone: tz });
