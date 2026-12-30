// Wording and sums for projects, shared by the student and faculty pages.
import { fmtDate } from './format.js';

/** Requests in these states count towards the limits. */
export const OPEN_STATUSES = ['faculty_review', 'pending_approval', 'changes_requested', 'scheduled', 'in_progress'];
/** Declining a project also rejects its requests in these states. */
export const WAITING_STATUSES = ['faculty_review', 'changes_requested'];

/** { label, tone } for the status lamp. */
export function projectStatus(p, forGuide = false) {
  if (p.status === 'closed') return { label: 'Closed', tone: 'muted' };
  if (p.needs_guide) return { label: 'Needs a new guide', tone: 'warn' };
  if (p.status === 'active') return { label: 'Confirmed', tone: 'ok' };
  return { label: forGuide ? 'Waiting for you' : 'Waiting for your guide', tone: 'wait' };
}

export const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** Someone who has not accepted yet is known only by registration number. */
export const memberName = (m) => m.full_name || m.reg_no || 'Name not given';

/** The limit is on different machines, not on requests. Rooms do not count. */
export const machinesInUse = (p, isRoom = () => false) => new Set(p.open_requests.map((r) => r.machine_id).filter((id) => !isRoom(id))).size;

/** True when the reply never came, so the change may or may not have been saved. */
export const lostConnection = (e) => /fetch|network|timed? ?out|load failed/i.test(e.message);

export const isPaused = (until) => Boolean(until) && new Date(until) > new Date();

/**
 * Why a request would be refused right now, or null. The database decides; this
 * only says so before the student fills in the whole form. machine is optional.
 * joined: every project the student is on, because a machine can be asked for once across all of them.
 * isRoom(machineId): rooms do not count towards the machine limit.
 */
export function sendProblem({ project, joined = [], machine, ownOpen, pausedUntil, rules, isRoom = () => false }) {
  if (isPaused(pausedUntil)) return `You cannot send new requests until ${fmtDate(pausedUntil)} because of missed slots. Speak to the workshop in-charge if this is wrong.`;
  if (project && isPaused(project.paused_until)) return `This project cannot send new requests until ${fmtDate(project.paused_until)} because of missed slots. Speak to the workshop in-charge if this is wrong.`;
  if (machine) {
    const open = [...joined.flatMap((p) => p.open_requests), ...ownOpen].find((r) => r.machine_id === machine.id);
    if (open) return `You or your team already have an open request for ${machine.code} (${open.ref_code}). A ${isRoom(machine.id) ? 'room' : 'machine'} can be requested once at a time across all your projects, so finish or cancel that one first.`;
  }
  const used = project ? machinesInUse(project, isRoom) : 0;
  if (used >= rules.max_open_machines && !isRoom(machine?.id)) {
    return `Your team already has open requests for ${plural(used, 'machine')}, and the limit is ${rules.max_open_machines}. Finish or cancel one first.`;
  }
  if (ownOpen.length >= rules.max_open_per_student) {
    return `You already have ${plural(ownOpen.length, 'open request')}, and the limit is ${rules.max_open_per_student}. Finish or cancel one first.`;
  }
  return null;
}
