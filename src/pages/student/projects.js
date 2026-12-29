// Wording and sums for projects, shared by the student and faculty pages.
import { fmtDate } from '../../lib/format.js';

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

/** The limit is on different machines, not on requests. */
export const machinesInUse = (p) => new Set(p.open_requests.map((r) => r.machine_id)).size;

/** What the machine limit counts, in words that fit: some facilities are rooms. */
export const placeWord = (n, withRooms) => (withRooms ? (n === 1 ? 'machine or room' : 'machines or rooms') : (n === 1 ? 'machine' : 'machines'));

/** True when the reply never came, so the change may or may not have been saved. */
export const lostConnection = (e) => /fetch|network|timed? ?out|load failed/i.test(e.message);

export const isPaused = (until) => Boolean(until) && new Date(until) > new Date();

/**
 * Why a request would be refused right now, or null. The database decides; this
 * only says so before the student fills in the whole form. machine is optional.
 * isRoom(machineId) keeps the wording right for rooms.
 */
export function sendProblem({ project, machine, ownOpen, pausedUntil, rules, isRoom = () => false }) {
  if (isPaused(pausedUntil)) return `You cannot send new requests until ${fmtDate(pausedUntil)} because of missed slots. Speak to the workshop in-charge if this is wrong.`;
  if (project && isPaused(project.paused_until)) return `This project cannot send new requests until ${fmtDate(project.paused_until)} because of missed slots. Speak to the workshop in-charge if this is wrong.`;
  if (machine) {
    const open = [...(project?.open_requests || []), ...ownOpen].find((r) => r.machine_id === machine.id);
    if (open) return `You or your team already have an open request for ${machine.code} (${open.ref_code}). Finish or cancel it before asking for this ${isRoom(machine.id) ? 'room' : 'machine'} again.`;
  }
  if (project && machinesInUse(project) >= rules.max_open_machines) {
    const used = machinesInUse(project);
    const withRooms = isRoom(machine?.id) || project.open_requests.some((r) => isRoom(r.machine_id));
    return `Your team already has open requests for ${used} ${placeWord(used, withRooms)}, and the limit is ${rules.max_open_machines}. Finish or cancel one first.`;
  }
  if (ownOpen.length >= rules.max_open_per_student) {
    return `You already have ${plural(ownOpen.length, 'open request')}, and the limit is ${rules.max_open_per_student}. Finish or cancel one first.`;
  }
  return null;
}
