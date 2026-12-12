// Every database call the pages make lives here, so the three pages share
// one contract with Supabase. Each function returns data or throws an Error
// with a readable message.
import { supabase } from './supabase.js';

function unwrap({ data, error }) {
  if (error) throw new Error(error.message || 'Something went wrong talking to the database');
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
export async function signOut() {
  return unwrap(await supabase.auth.signOut());
}
export async function getMyProfile(userId) {
  return unwrap(await supabase.from('profiles').select('*').eq('id', userId).single());
}
export async function updateMyProfile(userId, { full_name, reg_no, department, class_name }) {
  return unwrap(await supabase.from('profiles')
    .update({ full_name, reg_no, department, class_name }).eq('id', userId).select().single());
}

// ---- Machines (public) --------------------------------------------------
export async function listMachines() {
  return unwrap(await supabase.from('machines')
    .select('id, code, name, category, description, status, status_note, active, sort_order, updated_at')
    .order('sort_order'));
}
/** Booked time on machines, without personal details. Readable by anyone. */
export async function listBookings({ from, to } = {}) {
  let q = supabase.from('bookings').select('id, machine_id, request_id, during');
  if (from && to) q = q.overlaps('during', `[${from},${to})`);
  return unwrap(await q);
}
export async function setMachineStatus(machineId, status, note) {
  return unwrap(await supabase.rpc('set_machine_status', { p_machine_id: machineId, p_status: status, p_note: note ?? null }));
}
/** In-charge only. */
export async function addMachine({ code, name, category, description, facility_id }) {
  return unwrap(await supabase.from('machines')
    .insert({ code, name, category, description, facility_id, sort_order: 500 }).select().single());
}
export async function setMachineActive(machineId, active) {
  return unwrap(await supabase.from('machines').update({ active }).eq('id', machineId).select().single());
}
export async function getMachineShopFacility() {
  return unwrap(await supabase.from('facilities').select('*').eq('slug', 'machine-shop').single());
}

// ---- Requests -----------------------------------------------------------
const REQUEST_FIELDS = `id, ref_code, status, title, purpose, material, quantity, faculty_guide, file_url, file_name,
  preferred_date, est_hours, incharge_note, no_show_at, operator_note, faculty_note, faculty_reviewed_at, guide_id, created_at, updated_at, reviewed_at,
  scheduled_start, scheduled_end, started_at, completed_at, machine_id, operator_id, student_id,
  machine:machines(id, code, name, category),
  student:profiles!requests_student_id_fkey(id, full_name, email, reg_no, department, class_name),
  operator:profiles!requests_operator_id_fkey(id, full_name, email),
  guide:profiles!requests_guide_id_fkey(id, full_name, email)`;

/** Student: own requests. In-charge: all. Operator: assigned jobs. RLS decides. */
export async function listRequests({ statuses, operatorId, studentId, guideId, limit } = {}) {
  let q = supabase.from('requests').select(REQUEST_FIELDS).order('created_at', { ascending: false });
  if (statuses?.length) q = q.in('status', statuses);
  if (operatorId) q = q.eq('operator_id', operatorId);
  if (studentId) q = q.eq('student_id', studentId);
  if (guideId) q = q.eq('guide_id', guideId);
  if (limit) q = q.limit(limit);
  return unwrap(await q);
}
/** r.guideEmail = the guide picked from the faculty directory; r.guideId = their profile id if they have an account. Starts at faculty_review. */
export async function submitRequest(r) {
  return unwrap(await supabase.rpc('submit_request', {
    p_machine_id: r.machineId, p_guide_id: r.guideId || null, p_title: r.title, p_purpose: r.purpose,
    p_material: r.material || null, p_quantity: r.quantity ? Number(r.quantity) : null,
    p_preferred_date: r.preferredDate || null, p_est_hours: r.estHours ? Number(r.estHours) : null,
    p_file_url: r.fileUrl || null, p_file_name: r.fileName || null, p_guide_email: r.guideEmail || null,
  }));
}
/** Faculty guide's decision. decision: 'approve' | 'changes' | 'reject' (note required for the last two). */
export async function facultyReviewRequest(id, { decision, note }) {
  return unwrap(await supabase.rpc('faculty_review_request', { p_request_id: id, p_decision: decision, p_note: note || null }));
}
/** Every faculty account, for the student's guide picker. */
export async function listFaculty() {
  return unwrap(await supabase.from('profiles').select('id, full_name, email, department').eq('role', 'faculty').order('full_name'));
}
export async function cancelRequest(id) {
  return unwrap(await supabase.rpc('cancel_request', { p_request_id: id }));
}
/** file: undefined keeps the current file, null removes it, { url, name } replaces it. */
export async function resubmitRequest(id, { purpose, material, preferredDate, estHours, file }) {
  return unwrap(await supabase.rpc('resubmit_request', {
    p_request_id: id, p_purpose: purpose, p_material: material || null,
    p_preferred_date: preferredDate || null, p_est_hours: estHours ? Number(estHours) : null,
    p_file_url: file === undefined ? null : (file?.url || ''), p_file_name: file?.name || null,
  }));
}
/** decision: 'approve' | 'reject' | 'changes'. start/end are ISO strings. */
export async function reviewRequest(id, { decision, note, operatorId, start, end }) {
  return unwrap(await supabase.rpc('review_request', {
    p_request_id: id, p_decision: decision, p_note: note || null,
    p_operator_id: operatorId || null, p_start: start || null, p_end: end || null,
  }));
}
/** In-charge or the job's operator: the student did not turn up for a slot that has started. */
export async function markNoShow(id, note) {
  return unwrap(await supabase.rpc('mark_no_show', { p_request_id: id, p_note: note || null }));
}
/** action: 'start' | 'complete' */
export async function operatorUpdateJob(id, action, note) {
  return unwrap(await supabase.rpc('operator_update_job', { p_request_id: id, p_action: action, p_note: note || null }));
}

// ---- Staff --------------------------------------------------------------
export async function listOperators() {
  return unwrap(await supabase.from('profiles').select('id, full_name, email, role').eq('role', 'operator').order('full_name'));
}
export async function listMachineOperators() {
  return unwrap(await supabase.from('machine_operators').select('machine_id, operator_id'));
}
export async function assignOperator(machineId, operatorId) {
  return unwrap(await supabase.from('machine_operators').insert({ machine_id: machineId, operator_id: operatorId }));
}
export async function unassignOperator(machineId, operatorId) {
  return unwrap(await supabase.from('machine_operators').delete().match({ machine_id: machineId, operator_id: operatorId }));
}
/** role: 'operator' or 'faculty' to add, 'student' to remove. */
export async function setStaffRole(email, role) {
  return unwrap(await supabase.rpc('set_staff_role', { p_email: email, p_role: role }));
}

// ---- Class groups (faculty) ---------------------------------------------
/** Every student with their class, for building groups. Faculty only (RLS). */
export async function listStudents() {
  return unwrap(await supabase.from('profiles')
    .select('id, full_name, email, reg_no, department, class_name')
    .eq('role', 'student').order('full_name'));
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
