// Every database call the pages make lives here, so the role pages share
// one contract with Supabase. Each function returns data or throws an Error
// with a readable message.
import { supabase } from './supabase.js';
import { forgetGoogle } from './drive.js';

/** What to show for an error that did not come from our own rules. */
function readable(message) {
  const m = String(message || '');
  if (!m) return 'Something went wrong talking to the database';
  if (/JWT expired|invalid JWT|session_not_found/i.test(m)) return 'Your sign-in has run out. Reload the page and sign in again';
  if (/^\s*</.test(m) || /bad gateway|gateway time-?out|service unavailable/i.test(m)) return 'The server is busy right now. Wait a minute and try again';
  return m;
}
function unwrap({ data, error }) {
  if (error) throw new Error(readable(error.message));
  return data;
}

// ---- Auth ---------------------------------------------------------------
export async function signIn(email, password) {
  return unwrap(await supabase.auth.signInWithPassword({ email, password }));
}
export async function signUp({ email, password, fullName }) {
  return unwrap(await supabase.auth.signUp({
    email, password,
    options: { data: { full_name: fullName }, emailRedirectTo: window.location.origin + window.location.pathname },
  }));
}
/** Whether this address may create an account (college domains only). The database checks again on sign-up. */
export async function signupEmailAllowed(email) {
  return unwrap(await supabase.rpc('signup_email_allowed', { p_email: email }));
}
export async function signOut() {
  // The next person on this computer must not upload into this person's Drive.
  forgetGoogle();
  // This device only: signing out in the lab should not sign out their phone.
  return unwrap(await supabase.auth.signOut({ scope: 'local' }));
}
/**
 * Sign out, falling back to this device only when the server cannot be reached.
 * Returns false when it was only this device. Throws if the session is still here.
 */
export async function signOutOrLocal() {
  try { await signOut(); return true; } catch { /* fall through to this device only */ }
  const { error } = await supabase.auth.signOut({ scope: 'local' });
  const { data, error: checkError } = await supabase.auth.getSession();
  // The local sign-out can report an error after it has already removed the session.
  if (data?.session || checkError) throw new Error((error || checkError)?.message || 'You are still signed in');
  return false;
}
/** Emails a link that signs the person in so they can choose a new password. Says nothing about whether the account exists. */
export async function sendPasswordLink(email) {
  return unwrap(await supabase.auth.resetPasswordForEmail(email, { redirectTo: window.location.origin + window.location.pathname }));
}
/** Emails the sign-up confirmation link again. Says nothing about whether the account exists. */
export async function resendConfirmation(email) {
  return unwrap(await supabase.auth.resend({
    type: 'signup', email, options: { emailRedirectTo: window.location.origin + window.location.pathname },
  }));
}
/** Set a new password for the signed-in person. */
export async function setPassword(password) {
  return unwrap(await supabase.auth.updateUser({ password }));
}
/**
 * A professor in the faculty directory turning their own account into a faculty
 * account. step: 'check', 'begin' (before setPassword) or 'finish' (after).
 * Returns 'none' | 'email_link' (must arrive through an emailed link) | 'password' | 'done'.
 */
export async function claimFacultyAccess(step = 'check') {
  return unwrap(await supabase.rpc('claim_faculty_access', { p_step: step }));
}
export async function getMyProfile(userId) {
  return unwrap(await supabase.from('profiles').select('*').eq('id', userId).single());
}
export async function updateMyProfile(userId, { full_name, reg_no, department, class_name }) {
  return unwrap(await supabase.from('profiles')
    .update({ full_name, reg_no, department, class_name }).eq('id', userId).select().single());
}

/**
 * Two-step sign-in for this session. verified and leftover are the account's
 * authenticator apps, asked from the server so ones added on another device
 * count. allowed is false when the database would refuse this session.
 */
export async function getTwoStepStatus() {
  const level = unwrap(await supabase.auth.mfa.getAuthenticatorAssuranceLevel());
  const { all } = unwrap(await supabase.auth.mfa.listFactors());
  const verified = all.filter((f) => f.status === 'verified');
  const { data: allowed, error } = await supabase.rpc('mfa_ok');
  // A database without the check yet has nothing to refuse.
  if (error && error.code !== 'PGRST202') throw new Error(error.message);
  return {
    currentLevel: level.currentLevel,
    nextLevel: verified.length ? 'aal2' : level.nextLevel,
    verified,
    leftover: all.filter((f) => f.status !== 'verified' && f.factor_type === 'totp'),
    allowed: error ? true : allowed !== false,
  };
}
/** Start setting up an authenticator app. Returns { id, qrCode (data: URI), secret }. */
export async function startTwoStep() {
  // Half-finished attempts would block a new one with the same name.
  const { leftover } = await getTwoStepStatus();
  for (const f of leftover) await removeTwoStep(f.id);
  const data = unwrap(await supabase.auth.mfa.enroll({
    factorType: 'totp', issuer: 'MIT Facilities', friendlyName: 'Authenticator app',
  }));
  return { id: data.id, qrCode: data.totp.qr_code, secret: data.totp.secret };
}
/** Check a 6-digit code. Finishes setting up a new app, and raises this session to two-step. */
export async function checkTwoStepCode(factorId, code) {
  const { data: challenge, error } = await supabase.auth.mfa.challenge({ factorId });
  if (error) throw new Error(error.message);
  return unwrap(await supabase.auth.mfa.verify({ factorId, challengeId: challenge.id, code }));
}
/** Removing a verified app needs a session that has passed two-step sign-in. */
export async function removeTwoStep(factorId) {
  return unwrap(await supabase.auth.mfa.unenroll({ factorId }));
}
export async function refreshSession() {
  return unwrap(await supabase.auth.refreshSession());
}
/** Calls back when the session changes or is refreshed. Returns a function that stops it. */
export function onAuthChange(callback) {
  const { data } = supabase.auth.onAuthStateChange((event) => {
    // Supabase must finish its own work before it can be called again.
    if (event !== 'INITIAL_SESSION') setTimeout(callback, 0);
  });
  return () => data.subscription.unsubscribe();
}

// ---- Machines (public) --------------------------------------------------
export async function listMachines() {
  return unwrap(await supabase.from('machines')
    .select('id, facility_id, needs_operator, code, name, category, description, status, status_note, down_until, active, sort_order, updated_at')
    .order('sort_order'));
}
/** Booked time on machines, without personal details. Readable by anyone. */
export async function listBookings({ from, to } = {}) {
  // Always ask for a range: the full history only grows.
  return everyPage(() => {
    const q = supabase.from('bookings').select('id, machine_id, request_id, during').order('id');
    return from && to ? q.overlaps('during', `[${from},${to})`) : q;
  });
}
/**
 * until: ISO time the machine should be back, or null if not known. Marking a
 * machine down sends its booked jobs up to that time back to the in-charge.
 */
export async function setMachineStatus(machineId, status, note, until) {
  return unwrap(await supabase.rpc('set_machine_status', {
    p_machine_id: machineId, p_status: status, p_note: note ?? null, p_until: until || null,
  }));
}
/** In-charge only. */
export async function addMachine({ code, name, category, description, facility_id }) {
  return unwrap(await supabase.rpc('add_machine', {
    p_facility_id: facility_id, p_code: code, p_name: name, p_category: category, p_description: description,
  }));
}
/** In-charge only. Hiding a machine also sends its booked jobs back to be rescheduled. */
export async function setMachineActive(machineId, active) {
  return unwrap(await supabase.rpc('set_machine_active', { p_machine_id: machineId, p_active: active }));
}
/** Every facility, open and closed: { id, slug, name, kind: 'workshop' | 'lab' | 'printing' | 'room', active, description, rules, location_text, open_time, close_time, closed_weekdays }. */
export async function listFacilities() {
  return unwrap(await supabase.from('facilities')
    .select('id, slug, name, kind, active, description, rules, location_text, opening_hours, open_time, close_time, closed_weekdays, sort_order')
    .order('sort_order').order('name'));
}
/**
 * In-charge. id null adds one (head in-charge only; it starts closed to students).
 * details replaces every field: { name, kind, description, rules, location_text, open_time, close_time ('' = general hours), closed_weekdays (null = general), active (head only) }.
 */
export async function saveFacility(id, details) {
  return unwrap(await supabase.rpc('save_facility', { p_id: id || null, p_details: details }));
}
/** In-charges tied to particular facilities: [{ facility_id, profile_id, profile: { full_name, email } }]. Head in-charges run everything and need no row. */
export async function listFacilityIncharges() {
  return unwrap(await supabase.from('facility_incharges').select('facility_id, profile_id, profile:profiles(full_name, email)'));
}
/** Head in-charge only. */
export async function addFacilityIncharge(facilityId, email) {
  return unwrap(await supabase.rpc('add_facility_incharge', { p_facility_id: facilityId, p_email: email }));
}
/** Head in-charge only. Losing the last facility returns the person to a student account. */
export async function removeFacilityIncharge(facilityId, profileId) {
  return unwrap(await supabase.rpc('remove_facility_incharge', { p_facility_id: facilityId, p_profile_id: profileId }));
}
/** Head in-charge only: make someone head in-charge too, or take it away. One always remains. */
export async function setHeadIncharge(email, on) {
  return unwrap(await supabase.rpc('set_head_incharge', { p_email: email, p_on: on }));
}
/** False for rooms and self-service machines: they are booked without choosing an operator. */
export async function setMachineNeedsOperator(machineId, needs) {
  return unwrap(await supabase.rpc('set_machine_needs_operator', { p_machine_id: machineId, p_needs: needs }));
}
/** Whether the signed-in in-charge runs every facility and manages staff, limits and the log. */
export async function amHeadIncharge() {
  return unwrap(await supabase.rpc('is_head'));
}
export async function getMachineShopFacility() {
  return unwrap(await supabase.from('facilities').select('*').eq('slug', 'machine-shop').single());
}

// ---- Requests -----------------------------------------------------------
const REQUEST_FIELDS = `id, ref_code, status, title, purpose, material, quantity, faculty_guide, file_url, file_name,
  preferred_date, est_hours, incharge_note, no_show_at, operator_note, faculty_note, faculty_reviewed_at, guide_id, guide_email, late_cancel, safety_confirmed, project_id, created_at, updated_at, reviewed_at,
  scheduled_start, scheduled_end, started_at, completed_at, machine_id, operator_id, student_id,
  machine:machines(id, code, name, category, needs_operator, facility:facilities(id, name, kind)),
  project:projects(id, title, status, deadline),
  student:profiles!requests_student_id_fkey(id, full_name, email, reg_no, department, class_name),
  operator:profiles!requests_operator_id_fkey(id, full_name, email),
  guide:profiles!requests_guide_id_fkey(id, full_name, email)`;

const PAGE = 1000; // the API never returns more than this at once

/** Runs a query page by page, so long lists are never cut short without a word. */
async function everyPage(build, max = Infinity) {
  const rows = [];
  while (rows.length < max) {
    const size = Math.min(PAGE, max - rows.length);
    const page = unwrap(await build().range(rows.length, rows.length + size - 1));
    rows.push(...page);
    if (page.length < size) break;
  }
  return rows;
}

/**
 * Student: own requests. In-charge: all. Operator: assigned jobs. RLS decides.
 * Ask only for what the page shows: statuses for a queue, slotFrom/slotTo (ISO
 * times) for a calendar or the usage log, limit for "the last few".
 */
export async function listRequests({ statuses, operatorId, studentId, guideId, slotFrom, slotTo, limit } = {}) {
  return everyPage(() => {
    let q = supabase.from('requests').select(REQUEST_FIELDS)
      .order('created_at', { ascending: false }).order('id');
    if (statuses?.length) q = q.in('status', statuses);
    if (operatorId) q = q.eq('operator_id', operatorId);
    if (studentId) q = q.eq('student_id', studentId);
    if (guideId) q = q.eq('guide_id', guideId);
    if (slotFrom) q = q.gte('scheduled_start', slotFrom);
    if (slotTo) q = q.lt('scheduled_start', slotTo);
    return q;
  }, limit);
}
/** In-charge: student ids, one per no-show that still counts (inside the window and not lifted). */
export async function listNoShowStudents() {
  return (await everyPage(() => supabase.rpc('counted_no_shows'))).map((r) => r.student_id);
}
/** In-charge: hours the request's project already has in the week of `at` (ISO time), across every facility. */
export async function getWeekHours(requestId, at) {
  return Number(unwrap(await supabase.rpc('booked_hours_that_week', { p_request_id: requestId, p_at: at })) || 0);
}
/**
 * Send a request on one of the student's projects; the guide comes from the project.
 * clientKey: a crypto.randomUUID() made once per filled-in form. Sending it again
 * after a lost reply returns the saved request instead of making a second one.
 */
export async function submitRequest(r) {
  return unwrap(await supabase.rpc('submit_request', {
    p_project_id: r.projectId, p_machine_id: r.machineId, p_title: r.title, p_purpose: r.purpose,
    p_material: r.material || null, p_quantity: r.quantity ? Number(r.quantity) : null,
    p_preferred_date: r.preferredDate || null, p_est_hours: r.estHours ? Number(r.estHours) : null,
    p_file_url: r.fileUrl || null, p_file_name: r.fileName || null,
    p_safety_confirmed: Boolean(r.safetyConfirmed), p_client_key: r.clientKey || null,
  }));
}
/** Faculty guide's decision. decision: 'approve' | 'changes' | 'reject' (note required for the last two). */
export async function facultyReviewRequest(id, { decision, note }) {
  return unwrap(await supabase.rpc('faculty_review_request', { p_request_id: id, p_decision: decision, p_note: note || null }));
}
/** Every faculty account (id, full_name, email, department), for the student's guide picker. */
export async function listFaculty() {
  return unwrap(await supabase.rpc('list_faculty'));
}
export async function cancelRequest(id) {
  return unwrap(await supabase.rpc('cancel_request', { p_request_id: id }));
}
/**
 * file: undefined keeps the current file, null removes it, { url, name } replaces it.
 * guideEmail is only for requests from before projects (no project_id) whose guide has gone.
 * On a project, name the new guide with setProjectGuide first.
 */
export async function resubmitRequest(id, { purpose, material, quantity, preferredDate, estHours, file, guideEmail }) {
  return unwrap(await supabase.rpc('resubmit_request', {
    p_request_id: id, p_purpose: purpose, p_material: material || null,
    p_preferred_date: preferredDate || null, p_est_hours: estHours ? Number(estHours) : null,
    p_file_url: file === undefined ? null : (file?.url || ''), p_file_name: file?.name || null, p_guide_email: guideEmail || null, p_quantity: quantity ? Number(quantity) : null,
  }));
}
/** In-charge: change the guide of a request that is waiting for faculty. On a project this changes the whole project's guide. */
export async function reassignGuide(id, guideEmail) {
  return unwrap(await supabase.rpc('reassign_guide', { p_request_id: id, p_guide_email: guideEmail }));
}
/**
 * decision: 'approve' | 'reject' | 'changes'. start/end are ISO strings.
 * override allows a slot outside workshop hours. seenUpdatedAt is the request's
 * updated_at when it was opened, so a review of an outdated copy is refused.
 */
export async function reviewRequest(id, { decision, note, operatorId, start, end, override, seenUpdatedAt }) {
  return unwrap(await supabase.rpc('review_request', {
    p_request_id: id, p_decision: decision, p_note: note || null,
    p_operator_id: operatorId || null, p_start: start || null, p_end: end || null,
    p_override: Boolean(override), p_seen_updated_at: seenUpdatedAt || null,
  }));
}
/** In-charge or the job's operator: the student did not turn up for a slot that has started. */
export async function markNoShow(id, note) {
  return unwrap(await supabase.rpc('mark_no_show', { p_request_id: id, p_note: note || null }));
}
/** action: 'start' | 'complete' | 'stop' (stop needs a note and sends the job back to the in-charge). */
export async function operatorUpdateJob(id, action, note) {
  return unwrap(await supabase.rpc('operator_update_job', { p_request_id: id, p_action: action, p_note: note || null }));
}

// ---- Projects -----------------------------------------------------------
/**
 * Students: projects they are on. Faculty: projects they guide. In-charge: every open one.
 * Each: { id, title, description, deadline, status: 'pending' | 'active' | 'closed',
 *   guide_id, guide_name, guide_email, guide_note, needs_guide, created_by, created_at, paused_until,
 *   my_status: 'joined' | 'invited' (invitations carry only title, deadline, guide_name and invited_by),
 *   members: [{ id, full_name (null until they join), reg_no, status: 'joined' | 'invited', is_me, is_creator }],
 *   open_requests: [{ id, ref_code, title, status, machine_id, machine_code, machine_name, student_name, scheduled_start, scheduled_end }],
 *   rejections: [{ ref_code, title, by: 'faculty' | 'incharge', note, at, other_project (reviewers also see the team's rejections elsewhere) }],
 *   hours_this_week, hours_total, no_shows }
 */
export async function listMyProjects() {
  return unwrap(await supabase.rpc('my_projects'));
}
/** One project in the same shape, or null if you may not see it. */
export async function getProject(id) {
  return unwrap(await supabase.rpc('project_details', { p_project_id: id }));
}
/** memberRegNos: teammates' registration numbers. The guide may not have an account yet. */
export async function createProject({ title, guideEmail, deadline, description, memberRegNos }) {
  return unwrap(await supabase.rpc('create_project', {
    p_title: title, p_guide_email: guideEmail, p_deadline: deadline || null,
    p_description: description || null, p_member_reg_nos: memberRegNos || [],
  }));
}
/** Invites a teammate. Their name shows only once they join. */
export async function addProjectMember(projectId, regNo) {
  return unwrap(await supabase.rpc('add_project_member', { p_project_id: projectId, p_reg_no: regNo }));
}
/** Answer an invitation (a project whose my_status is 'invited'). Declining cannot be undone by either side. */
export async function respondProjectInvite(projectId, accept) {
  return unwrap(await supabase.rpc('respond_project_invite', { p_project_id: projectId, p_accept: accept }));
}
/** Remove a teammate, withdraw an invitation, or leave by passing your own id. That person cannot be invited again. */
export async function removeProjectMember(projectId, studentId) {
  return unwrap(await supabase.rpc('remove_project_member', { p_project_id: projectId, p_student_id: studentId }));
}
export async function closeProject(projectId) {
  return unwrap(await supabase.rpc('close_project', { p_project_id: projectId }));
}
/** Faculty guide. decision: 'confirm' | 'decline' (note required; declining rejects its waiting requests and closes it, or, if approved work is going on, leaves it open for the students to name a new guide). */
export async function reviewProject(projectId, { decision, note }) {
  return unwrap(await supabase.rpc('review_project', { p_project_id: projectId, p_decision: decision, p_note: note || null }));
}
/** The creator once the old guide is gone (needs_guide), or the in-charge at any time. */
export async function setProjectGuide(projectId, guideEmail) {
  return unwrap(await supabase.rpc('set_project_guide', { p_project_id: projectId, p_guide_email: guideEmail }));
}

// ---- Limits, pauses and freed slots -------------------------------------
/** Every limit as a number, plus open_time, close_time ('09:00:00') and closed_weekdays ([0] = Sunday). */
export async function getBookingRules() {
  return unwrap(await supabase.rpc('get_booking_rules'));
}
/** In-charge. changes: only the limits to change, as numbers. Returns the new rules. */
export async function updateBookingRules(changes) {
  return unwrap(await supabase.rpc('update_booking_rules', { p_changes: changes }));
}
/** ISO time until which the signed-in student cannot send requests, or null. Projects carry their own paused_until. */
export async function getMyPause() {
  return unwrap(await supabase.rpc('my_pause'));
}
/** In-charge: [{ student_id, project_id, name, reg_no, paused_until }] with either student_id or project_id set. */
export async function listPauses() {
  return unwrap(await supabase.rpc('list_pauses'));
}
export async function liftPause({ studentId, projectId }) {
  return unwrap(await supabase.rpc('lift_pause', { p_student_id: studentId || null, p_project_id: projectId || null }));
}
/** Earlier slots offered to the signed-in student: [{ id, request_id, starts_at, ends_at, expires_at }]. */
export async function listMySlotOffers() {
  return unwrap(await supabase.rpc('my_slot_offers'));
}
/** Returns 'accepted', 'declined' or 'gone' (the slot was taken first; the old booking still stands). */
export async function respondSlotOffer(offerId, accept) {
  return unwrap(await supabase.rpc('respond_slot_offer', { p_offer_id: offerId, p_accept: accept }));
}

// ---- Staff --------------------------------------------------------------
export async function listOperators() {
  return unwrap(await supabase.from('profiles').select('id, full_name, email, role').eq('role', 'operator').order('full_name'));
}
/** Head in-charge only: everyone who runs every facility. */
export async function listHeadIncharges() {
  return unwrap(await supabase.from('profiles').select('id, full_name, email').eq('is_head_incharge', true).order('full_name'));
}
export async function listMachineOperators() {
  return unwrap(await supabase.from('machine_operators').select('machine_id, operator_id'));
}
export async function assignOperator(machineId, operatorId) {
  return unwrap(await supabase.rpc('assign_operator', { p_machine_id: machineId, p_operator_id: operatorId }));
}
export async function unassignOperator(machineId, operatorId) {
  return unwrap(await supabase.rpc('unassign_operator', { p_machine_id: machineId, p_operator_id: operatorId }));
}
/** role: 'operator' or 'faculty' to add, 'student' to remove. */
export async function setStaffRole(email, role) {
  return unwrap(await supabase.rpc('set_staff_role', { p_email: email, p_role: role }));
}

/** Head in-charge: correct a registration number, which its owner cannot change once it is set. Blank frees the number, for staff accounts only. */
export async function setStudentRegNo(email, regNo) {
  return unwrap(await supabase.rpc('set_student_reg_no', { p_email: email, p_reg_no: regNo }));
}

// ---- Class groups (faculty) ---------------------------------------------
/** Every student with their class, for building groups. Faculty only (checked in the function). */
export async function listStudents() {
  return everyPage(() => supabase.rpc('class_roster'));
}
export async function listMyGroupings(facultyId) {
  return unwrap(await supabase.from('class_groupings')
    .select('id, class_name, title, status, created_at, updated_at, published_at, members:class_group_members(group_no, student_id)')
    .eq('faculty_id', facultyId).order('created_at', { ascending: false }));
}
/** members: [{ student_id, group_no }]. Pass id null to create a new draft. */
export async function saveGrouping({ id, className, title, members }) {
  return unwrap(await supabase.rpc('save_class_grouping', {
    p_grouping_id: id || null, p_class_name: className, p_title: title, p_members: members,
  }));
}
export async function publishGrouping(id) {
  return unwrap(await supabase.rpc('publish_class_grouping', { p_grouping_id: id }));
}
export async function deleteGrouping(id) {
  return unwrap(await supabase.rpc('delete_class_grouping', { p_grouping_id: id }));
}
/** Student: their published groups and teammates. */
export async function listMyClassGroups() {
  return unwrap(await supabase.rpc('my_class_groups'));
}

// ---- Notifications ------------------------------------------------------
export async function listNotifications(userId, limit = 30) {
  return unwrap(await supabase.from('notifications')
    .select('id, request_id, title, body, link, read_at, created_at')
    .eq('user_id', userId).order('created_at', { ascending: false }).limit(limit));
}
export async function markNotificationsRead(ids) {
  if (!ids.length) return [];
  return unwrap(await supabase.from('notifications')
    .update({ read_at: new Date().toISOString() }).in('id', ids).select('id'));
}

// ---- In-charge and operator: narrow reads, so no page loads the whole history ----
/** The last few finished jobs, the most recently changed first. */
export async function listRecentlyFinished({ statuses = ['completed', 'rejected', 'cancelled', 'no_show'], operatorId, limit = 20 } = {}) {
  let q = supabase.from('requests').select(REQUEST_FIELDS).in('status', statuses);
  if (operatorId) q = q.eq('operator_id', operatorId);
  return unwrap(await q.order('updated_at', { ascending: false }).order('id').limit(limit));
}
/** How many jobs are booked from this ISO time on. */
export async function countScheduledFrom(slotFrom) {
  const { count, error } = await supabase.from('requests').select('id', { count: 'exact', head: true })
    .eq('status', 'scheduled').gte('scheduled_start', slotFrom);
  if (error) throw new Error(error.message || 'The later jobs could not be counted');
  return count || 0;
}
/**
 * Head in-charge: the activity log, newest first, `limit` at a time. Pass the last
 * row's id as beforeId for the next page. names maps the ids in the rows to text.
 */
export async function listActivity({ beforeId, limit = 50 } = {}) {
  let q = supabase.from('audit_log').select('id, at, actor_id, actor_email, action, subject_type, subject_id, detail')
    .order('id', { ascending: false }).limit(limit);
  if (beforeId) q = q.lt('id', beforeId);
  const rows = unwrap(await q);
  const ids = { profile: new Set(), project: new Set(), machine: new Set(), facility: new Set() };
  for (const r of rows) {
    if (r.subject_id) ids[r.subject_type]?.add(r.subject_id);
    for (const key of ['operator_id', 'student_id', 'profile_id']) if (r.detail?.[key]) ids.profile.add(r.detail[key]);
  }
  const look = async (kind, table, fields, text) => (ids[kind].size
    ? unwrap(await supabase.from(table).select(fields).in('id', [...ids[kind]])).map((x) => [x.id, text(x)]) : []);
  const found = await Promise.all([
    look('profile', 'profiles', 'id, full_name, email', (x) => x.full_name || x.email),
    look('project', 'projects', 'id, title', (x) => x.title),
    look('machine', 'machines', 'id, code, name', (x) => `${x.code} ${x.name}`),
    look('facility', 'facilities', 'id, name', (x) => x.name),
  ]);
  return { rows, names: Object.fromEntries(found.flat()), more: rows.length === limit };
}
