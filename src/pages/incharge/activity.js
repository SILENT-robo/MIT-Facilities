// Turns audit log rows into plain sentences.
import { MACHINE_STATUS, fmtDate, fmtDateTime } from '../../lib/format.js';
import { DAYS } from '../../lib/availability.js';
import { slotLabel } from '../../components/slots.js';

const ROLE = { student: 'student', faculty: 'faculty', operator: 'machine operator', incharge: 'workshop in-charge', admin: 'admin', technician: 'technician' };
const RULE = {
  max_open_per_student: 'open requests for each student', max_requests_per_day: 'requests sent in a day',
  booking_horizon_days: 'days ahead students may ask', late_cancel_hours: 'hours that count as a late cancellation',
  no_show_grace_minutes: 'minutes to wait before a no-show', early_start_minutes: 'minutes a job may start early',
  max_open_machines: 'machines for each project', weekly_hours: 'machine hours each week', max_projects_per_student: 'open projects for each student',
  max_project_members: 'students on a project', no_show_limit: 'no-shows before a pause', no_show_window_days: 'days no-shows are counted over',
  no_show_pause_days: 'days a pause lasts', offer_hours: 'hours to accept an earlier slot', stale_days: 'days to send changes',
  open_time: 'opening time', close_time: 'closing time', closed_weekdays: 'closed days', require_staff_mfa: 'two-step sign-in for staff',
  allowed_email_domains: 'email domains that may sign up', allowed_emails: 'single addresses that may sign up',
};
const show = (v) => (v === null || v === undefined || v === '' ? 'nothing' : v === true ? 'on' : v === false ? 'off' : Array.isArray(v) ? v.join(', ') || 'none' : String(v));
const showRule = (k, v) => (k === 'closed_weekdays' && Array.isArray(v) ? v.map((d) => DAYS[d]).join(', ') || 'none' : show(v));
const machineStatus = (s) => (MACHINE_STATUS[s]?.label || s || 'unknown').toLowerCase();

function requestText(d) {
  const ref = d.ref || 'a request';
  const slot = d.start && d.end ? slotLabel(d.start, d.end) : null;
  if (d.from === d.to) {
    if (d.to === 'scheduled') return `changed the slot or operator of ${ref}${slot ? `, now ${slot}` : ''}`;
    if (d.to === 'faculty_review' || d.to === 'changes_requested') return `changed the faculty guide of ${ref}${d.guide ? ` to ${d.guide}` : ''}`;
    return `changed ${ref}`;
  }
  switch (d.to) {
    case 'pending_approval':
      return d.from === 'faculty_review' ? `approved ${ref} as faculty guide`
        : d.from === 'in_progress' ? `stopped ${ref}, which went back for a new slot`
          : `released the slot of ${ref}, which went back for a new one`;
    case 'faculty_review': return `sent ${ref} again after making changes`;
    case 'changes_requested': return `sent ${ref} back to the student for changes`;
    case 'scheduled': return `scheduled ${ref}${slot ? ` for ${slot}` : ''}`;
    case 'in_progress': return `started ${ref}`;
    case 'completed': return `completed ${ref}`;
    case 'rejected': return `rejected ${ref}`;
    case 'cancelled': return `cancelled ${ref}`;
    case 'no_show': return `marked ${ref} as a no-show`;
    default: return `changed ${ref}`;
  }
}

function machineText(d) {
  const parts = [];
  if (d.active_from !== d.active_to) parts.push(d.active_to ? 'returned it to service' : 'took it out of service');
  if (d.status_from !== d.status_to) parts.push(`marked it ${machineStatus(d.status_to)}${d.back_by ? `, back by ${fmtDateTime(d.back_by)}` : ''}`);
  if (!parts.length) parts.push(`updated its note${d.back_by ? ` or back-by time (${fmtDateTime(d.back_by)})` : ''}`);
  return `${d.code || 'A machine'}: ${parts.join(' and ')}${d.note ? ` (${d.note})` : ''}`;
}

function projectText(d, title) {
  const to = d.from === d.to ? null : d.to;
  if (d.guide_from !== d.guide_to) {
    const then = to === 'pending' ? ', which has to be confirmed again' : to === 'closed' ? ' and closed it' : to === 'active' ? ' and confirmed it' : '';
    return `${d.guide_to ? `set ${d.guide_to} as the guide of` : 'removed the guide of'} the project ${title}${then}`;
  }
  return `${to === 'active' ? 'confirmed' : to === 'closed' ? 'closed' : to ? 'asked for a new confirmation of' : 'updated'} the project ${title}`;
}

/** What happened, to follow the person's name. */
export function activityText(row, names) {
  const d = row.detail || {};
  const gone = 'someone no longer on the portal';
  const who = (id) => names[id] || gone;
  const subject = names[row.subject_id];
  const project = `"${d.title || subject || 'no longer on the portal'}"`;
  const own = Boolean(row.actor_id) && d.student_id === row.actor_id;
  switch (row.action) {
    case 'role_changed': return `changed ${d.email || subject || gone} from ${ROLE[d.from] || d.from} to ${ROLE[d.to] || d.to}`;
    case 'head_changed': return d.to ? `made ${d.email || subject || gone} a head in-charge` : `took the head in-charge role away from ${d.email || subject || gone}`;
    case 'email_changed': return `changed an email address from ${show(d.from)} to ${show(d.to)}`;
    case 'reg_no_changed': return d.from ? `changed the registration number of ${d.email} from ${d.from} to ${show(d.to)}` : `set the registration number of ${d.email} to ${show(d.to)}`;
    case 'rules_changed': return `changed the rules: ${Object.entries(d).map(([k, v]) => `${RULE[k] || k.replace(/_/g, ' ')} from ${showRule(k, v?.from)} to ${showRule(k, v?.to)}`).join(', ')}`;
    case 'machine_added': return `added the machine ${subject || d.code}`;
    case 'machine_changed': return machineText(d);
    case 'operator_assigned': return `assigned ${who(d.operator_id)} to ${subject || 'a machine'}`;
    case 'operator_unassigned': return `took ${who(d.operator_id)} off ${subject || 'a machine'}`;
    case 'request_sent': return `sent request ${d.ref || ''}`.trim();
    case 'request_changed': return requestText(d);
    case 'project_started': return `started the project ${project}${d.guide ? ` with ${d.guide} as guide` : ''}`;
    case 'project_changed': return projectText(d, project);
    case 'limits_overridden': return `allowed ${d.ref || 'a request'} outside the normal limits${d.start && d.end ? `, for ${slotLabel(d.start, d.end)}` : ''}`;
    // Someone acting on themselves is the starter, or a teammate who left or declined.
    case 'member_added': return own ? `is the first member of the project ${project}` : `invited ${who(d.student_id)} to the project ${project}`;
    case 'member_joined': return `joined the project ${project}`;
    case 'member_removed': return own ? `left the project ${project} or declined to join it` : `took ${who(d.student_id)} off the project ${project}`;
    case 'pause_lifted': return `lifted the pause on ${row.subject_type === 'project' ? `the project ${project}` : subject || gone}`;
    case 'facility_added': return `added the facility ${d.name || subject || ''}`.trim();
    case 'facility_changed': return `changed the facility ${d.name || subject || ''}, now ${d.active ? 'open' : 'closed'} to students`;
    case 'incharge_added': return `put ${who(d.profile_id)} in charge of ${subject || 'a facility'}`;
    case 'incharge_removed': return `removed ${who(d.profile_id)} as in-charge of ${subject || 'a facility'}`;
    default: return `${row.action.replace(/_/g, ' ')}${subject ? `: ${subject}` : ''}`;
  }
}

/** Rows grouped by day, keeping their order. */
export function byDay(rows) {
  const days = [];
  for (const r of rows) {
    const day = fmtDate(r.at);
    if (days[days.length - 1]?.day !== day) days.push({ day, rows: [] });
    days[days.length - 1].rows.push(r);
  }
  return days;
}
