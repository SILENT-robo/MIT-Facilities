// Who can do what, and what happens to jobs when people or machines go away.
import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { createDb } from './db.mjs';

let d, boss, op, op2, prof, stu, stu2, m1, m2;
const PROF = 'one.prof@manipal.edu';

const fails = (promise, pattern) => assert.rejects(promise, (e) => { assert.match(e.message, pattern); return true; });
/** A weekday slot `days` ahead at the given IST hour. */
function slot(days, hour, hours = 2) {
  const day = new Date(Date.now() + days * 864e5);
  while (new Date(day.getTime() + 55 * 36e5 / 10).getUTCDay() === 0) day.setTime(day.getTime() + 864e5);
  const key = day.toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
  const start = new Date(`${key}T${String(hour).padStart(2, '0')}:00:00+05:30`);
  return { p_start: start.toISOString(), p_end: new Date(start.getTime() + hours * 36e5).toISOString() };
}
/** Sends a request on the student's own project, starting one the first time. */
async function submit(who, machine = m1, extra = {}) {
  const mine = await d.one("select id from public.projects where created_by = $1 and status <> 'closed'", [who.id])
    || (await d.rpc(who, 'create_project', { p_title: 'Test rig', p_guide_email: PROF }))[0];
  return (await d.rpc(who, 'submit_request', { p_project_id: mine.id, p_machine_id: machine.id, p_title: 'Bracket',
    p_purpose: 'A bracket', p_quantity: 1, p_est_hours: 2, ...extra }))[0];
}
const approve = (r, who = prof) => d.rpc(who, 'faculty_review_request', { p_request_id: r.id, p_decision: 'approve' });
const book = (r, when, operator = op, extra = {}) => d.rpc(boss, 'review_request', {
  p_request_id: r.id, p_decision: 'approve', p_note: null, p_operator_id: operator.id, ...when, ...extra }).then((x) => x[0]);
const get = (r) => d.one('select * from public.requests where id = $1', [r.id]);
const role = (email, r, who = boss) => d.rpc(who, 'set_staff_role', { p_email: email, p_role: r });
const roleOf = async (u) => (await d.one('select role from public.profiles where id = $1', [u.id])).role;
async function booked(who = stu, machine = m1, when = slot(3, 10), operator = op) {
  const r = await submit(who, machine); await approve(r); await book(r, when, operator); return r;
}

before(async () => { d = await createDb(); });
after(() => d.close());
beforeEach(async () => {
  await d.pg.exec(`delete from public.requests; delete from public.projects; delete from auth.users; delete from public.audit_log; delete from public.faculty_removals;
    delete from public.faculty_directory where email like 'one.%';
    insert into public.faculty_directory (email, name) values ('${PROF}', 'One Prof');
    update public.machines set status = 'available', down_until = null;
    update public.booking_rules set require_staff_mfa = false;`);
  boss = await d.person('boss@manipal.edu', { role: 'incharge' });
  op = await d.person('op@manipal.edu', { role: 'operator' });
  op2 = await d.person('op2@manipal.edu', { role: 'operator' });
  prof = await d.person(PROF, { role: 'faculty' });
  stu = await d.person('s1@learner.manipal.edu', { regNo: '220911001' });
  stu2 = await d.person('s2@learner.manipal.edu', { regNo: '220911002' });
  [m1, m2] = await d.rows('select * from public.machines where active order by sort_order limit 2');
});

test('a removed professor stays removed until the in-charge adds them back', async () => {
  assert.equal(await roleOf(prof), 'faculty');
  await role(PROF, 'student');
  assert.equal(await roleOf(prof), 'student');
  await d.as(prof, () => d.pg.query('update public.profiles set full_name = $1 where id = $2', ['Again', prof.id]));
  await role(PROF, 'operator'); await role(PROF, 'student');
  assert.equal(await roleOf(prof), 'student');
  await fails(submit(stu), /not approving requests/);
  await role(PROF, 'faculty');
  assert.equal(await roleOf(prof), 'faculty');
  assert.ok((await submit(stu)).id);
});

test('removing a professor returns their waiting requests and ends their access', async () => {
  const r = await submit(stu);
  await role(PROF, 'student');
  const now = await get(r);
  assert.equal(now.status, 'changes_requested');
  assert.equal(now.guide_id, null);
  await fails(approve(r), /Only faculty/);
  assert.equal((await d.as(prof, () => d.pg.query('select id from public.requests'))).rows.length, 0);
  await fails(d.rpc(prof, 'class_roster'), /Only faculty/);
  const other = await d.person('two@manipal.edu', { role: 'faculty' });
  const again = { p_request_id: r.id, p_purpose: 'A bracket', p_material: null, p_preferred_date: null, p_est_hours: 2 };
  await fails(d.rpc(stu, 'resubmit_request', again), /needs a new faculty guide/);
  await d.rpc(stu, 'set_project_guide', { p_project_id: r.project_id, p_guide_email: 'two@manipal.edu' });
  await d.rpc(stu, 'resubmit_request', again);
  await approve(r, other);
  assert.equal((await get(r)).status, 'pending_approval');
});

test('a guide cannot be swapped while the old one can still decide', async () => {
  await d.person('two@manipal.edu', { role: 'faculty' });
  const r = await submit(stu);
  await d.rpc(prof, 'faculty_review_request', { p_request_id: r.id, p_decision: 'changes', p_note: 'Add a drawing' });
  await d.rpc(stu, 'resubmit_request', { p_request_id: r.id, p_purpose: 'x', p_material: null, p_preferred_date: null,
    p_est_hours: 1, p_guide_email: 'two@manipal.edu' });
  assert.equal((await get(r)).guide_id, prof.id);
  await fails(d.rpc(stu, 'set_project_guide', { p_project_id: r.project_id, p_guide_email: 'two@manipal.edu' }), /Ask the workshop in-charge/);
});

test('only college addresses can sign up', async () => {
  for (const bad of ['a@gmail.com', 'a@manipal.edu.evil.com', 'a@evil.com@manipal.edu', 'a@sub.manipal.edu', '@manipal.edu', ' a@manipal.edu x', 'a+1@manipal.edu']) {
    await fails(d.person(bad), /college email/);
  }
  assert.ok((await d.person('New.Person@Manipal.edu')).id);
});

test('a professor claims faculty access with a mailbox link and a new password', async () => {
  await d.pg.query('insert into public.faculty_directory (email, name) values ($1, $2)', ['one.two@manipal.edu', 'Two']);
  const u = await d.person('one.two@manipal.edu');
  const session = async () => (await d.one('insert into auth.sessions (user_id) values ($1) returning id', [u.id])).id;
  const claim = (step, opts) => d.rpc(u, 'claim_faculty_access', { p_step: step }, opts).then((r) => r[0].claim_faculty_access);
  assert.equal(await roleOf(u), 'student');
  const stranger = await session(); const mailbox = await session();
  await d.pg.query("insert into auth.mfa_factors (user_id, status) values ($1, 'verified')", [u.id]);
  assert.equal(await claim('finish', { session: stranger, amr: 'password' }), 'email_link');
  assert.equal(await claim('finish', { session: mailbox, amr: 'otp' }), 'password');
  assert.equal(await claim('begin', { session: mailbox, amr: 'otp' }), 'password');
  assert.notEqual((await d.one('select encrypted_password p from auth.users where id = $1', [u.id])).p, 'first', 'the old password is gone');
  assert.equal((await d.rows('select 1 from auth.mfa_factors where user_id = $1', [u.id])).length, 0);
  assert.equal(await claim('finish', { session: stranger, amr: 'otp' }), 'email_link', 'other devices are out already');
  assert.equal(await claim('finish', { session: mailbox, amr: 'otp' }), 'password', 'the password has not changed yet');
  await d.pg.query("update auth.users set encrypted_password = 'second' where id = $1", [u.id]);
  assert.equal(await claim('finish', { session: mailbox, amr: 'otp' }), 'done');
  const isFaculty = (id) => d.rpc(u, 'is_faculty', {}, { session: id }).then((r) => r[0].is_faculty);
  assert.equal(await isFaculty(mailbox), true);
  assert.equal(await isFaculty(stranger), false, 'other devices are signed out at once');
  const nobody = (await d.one('insert into auth.sessions (user_id) values ($1) returning id', [stu.id])).id;
  assert.equal((await d.rpc(stu, 'claim_faculty_access', {}, { session: nobody, amr: 'otp' }))[0].claim_faculty_access, 'none');
});

test('a session from before an email change proves nothing about the new address', async () => {
  await d.pg.query('insert into public.faculty_directory (email, name) values ($1, $2)', ['one.new@manipal.edu', 'New']);
  const old = (await d.one('insert into auth.sessions (user_id) values ($1) returning id', [stu.id])).id;
  await d.pg.query("update auth.users set email = 'one.new@manipal.edu' where id = $1", [stu.id]);
  assert.equal((await d.rpc(stu, 'claim_faculty_access', {}, { session: old, amr: 'otp' }))[0].claim_faculty_access, 'email_link');
});

test('a removed professor cannot claim access again', async () => {
  await role(PROF, 'student');
  const s = (await d.one('insert into auth.sessions (user_id) values ($1) returning id', [prof.id])).id;
  assert.equal((await d.rpc(prof, 'claim_faculty_access', {}, { session: s, amr: 'otp' }))[0].claim_faculty_access, 'none');
});

test('a professor cannot be turned into an operator by accident', async () => {
  await fails(role(PROF, 'operator'), /Remove their faculty role first/);
  assert.equal(await roleOf(prof), 'faculty');
});

test('finishing early gives back the rest of the slot and keeps the used part', async () => {
  const r = await booked();
  await d.pg.query("update public.requests set scheduled_start = now() - interval '1 hour', scheduled_end = now() + interval '1 hour' where id = $1", [r.id]);
  await d.pg.query("update public.bookings set during = tstzrange(now() - interval '1 hour', now() + interval '1 hour') where request_id = $1", [r.id]);
  await d.rpc(op, 'operator_update_job', { p_request_id: r.id, p_action: 'start' });
  await d.rpc(op, 'operator_update_job', { p_request_id: r.id, p_action: 'complete' });
  const b = await d.one('select upper(during) <= now() ended, lower(during) < upper(during) kept from public.bookings where request_id = $1', [r.id]);
  assert.deepEqual([b.ended, b.kept], [true, true]);
});

test('a removal follows the address, not the account', async () => {
  await role(PROF, 'student');
  await d.pg.query("update auth.users set email = 'one.prof.old@manipal.edu' where id = $1", [prof.id]);
  const again = await d.person(PROF);
  const s = (await d.one('insert into auth.sessions (user_id) values ($1) returning id', [again.id])).id;
  assert.equal((await d.rpc(again, 'claim_faculty_access', {}, { session: s, amr: 'otp' }))[0].claim_faculty_access, 'none');
  await fails(submit(stu), /not approving requests/);
});

test('deleting a staff account does not strand jobs', async () => {
  const r = await booked(); const w = await submit(stu2, m2);
  await d.pg.query('delete from auth.users where id = $1', [op.id]);
  assert.equal((await get(r)).status, 'pending_approval');
  await d.pg.query('delete from auth.users where id = $1', [prof.id]);
  assert.equal((await get(w)).status, 'changes_requested');
});

test('a job cannot start inside somebody else\'s slot', async () => {
  const r = await booked(stu, m1, slot(3, 10)); const other = await booked(stu2, m1, slot(3, 14), op2);
  await d.pg.query("update public.requests set scheduled_start = now() - interval '1 day' where id = $1", [r.id]);
  await d.pg.query("update public.bookings set during = tstzrange(now() - interval '1 hour', now() + interval '1 hour') where request_id = $1", [other.id]);
  await fails(d.rpc(op, 'operator_update_job', { p_request_id: r.id, p_action: 'start' }), /booked right now/);
});

test('old rows that break the new limits do not block anything after the upgrade', async () => {
  const old = await createDb({ until: '20261230000100' });
  try {
    await old.pg.exec(`insert into auth.users (id, email) values ('00000000-0000-4000-8000-000000000001', 'x@gmail.com'), ('00000000-0000-4000-8000-000000000002', 'y@gmail.com');
      update public.profiles set role = 'incharge' where email = 'y@gmail.com';
      insert into public.requests (student_id, facility_id, machine_id, title, purpose, quantity, est_hours, status, scheduled_start, scheduled_end)
      select '00000000-0000-4000-8000-000000000001', facility_id, id, repeat('t', 300), repeat('p', 9000), 0, 0, 'scheduled', now() + interval '1 day', now() + interval '26 hours' from public.machines where active limit 1;`);
    await old.applyRest();
    const m = await old.one('select machine_id id from public.requests');
    await old.rpc({ id: '00000000-0000-4000-8000-000000000002' }, 'set_machine_status', { p_machine_id: m.id, p_status: 'maintenance' });
    assert.equal((await old.one('select status from public.requests')).status, 'pending_approval');
  } finally { await old.close(); }
});

test('request numbers keep working past 9,999', async () => {
  await d.pg.exec("select setval('public.request_ref_seq', 9998)");
  assert.equal((await submit(stu, m1)).ref_code, 'MS-9999');
  assert.equal((await submit(stu, m2)).ref_code, 'MS-10000');
});

test('a retried request is not saved twice', async () => {
  const key = { p_client_key: '11111111-1111-4111-8111-111111111111' };
  const first = await submit(stu, m1, key);
  assert.equal((await submit(stu, m1, key)).id, first.id);
  assert.equal((await d.rows('select 1 from public.requests')).length, 1);
});

test('both operators hear about a job that changes hands', async () => {
  const r = await booked();
  await book(r, slot(3, 10), op2);
  const titles = async (u) => (await d.rows('select title from public.notifications where user_id = $1 order by created_at', [u.id])).map((n) => n.title.split(':')[0]);
  assert.deepEqual(await titles(op), ['New job assigned', 'Job taken off your list']);
  assert.deepEqual(await titles(op2), ['New job assigned']);
});

test('registration numbers are unique and locked once set', async () => {
  const set = (u, n) => d.as(u, () => d.pg.query('update public.profiles set reg_no = $1 where id = $2', [n, u.id]));
  await fails(set(stu, '220911999'), /already set/);
  await set(stu, ' 220911001 ');
  const s3 = await d.person('s3@learner.manipal.edu');
  await fails(set(s3, '220911001'), /already uses/);
  await fails(set(s3, 'x'), /ID card/);
  await fails(submit(s3), /registration number/);
  await set(s3, '220911003');
  await d.rpc(boss, 'set_student_reg_no', { p_email: 's3@learner.manipal.edu', p_reg_no: '220911004' });
  await fails(d.rpc(stu, 'set_student_reg_no', { p_email: 's3@learner.manipal.edu', p_reg_no: '1234' }), /Only the workshop/);
});

test('nobody can write tables directly or give themselves a role', async () => {
  const tables = (await d.rows("select tablename t from pg_tables where schemaname = 'public'")).map((x) => x.t);
  for (const who of [null, stu, prof, op, boss]) {
    for (const t of tables) {
      await fails(d.as(who, () => d.pg.query(`delete from public.${t}`)), /permission denied/);
      await fails(d.as(who, () => d.pg.query(`truncate public.${t} cascade`)), /permission denied/);
      await fails(d.as(who, () => d.pg.query(`insert into public.${t} default values`)), /permission denied/);
    }
    await fails(d.as(who, () => d.pg.query("update public.profiles set role = 'incharge'")), /permission denied/);
    await fails(d.as(who, () => d.pg.query('delete from public.faculty_removals')), /permission denied/);
  }
});

test('signed-out visitors can call one function only', async () => {
  const open = await d.rows(`select proname from pg_proc where pronamespace = 'public'::regnamespace
    and prolang <> (select oid from pg_language where lanname = 'c') and has_function_privilege('anon', oid, 'execute')`);
  assert.deepEqual(open.map((x) => x.proname), ['signup_email_allowed']);
});

test('people see only the profiles they need', async () => {
  await booked();
  const seen = async (who) => (await d.as(who, () => d.pg.query('select email from public.profiles order by email'))).rows.map((x) => x.email);
  assert.deepEqual(await seen(stu), ['one.prof@manipal.edu', 'op@manipal.edu', 's1@learner.manipal.edu']);
  assert.deepEqual(await seen(stu2), ['s2@learner.manipal.edu']);
  assert.deepEqual(await seen(prof), ['one.prof@manipal.edu', 's1@learner.manipal.edu']);
  assert.deepEqual(await seen(op2), ['op2@manipal.edu']);
  assert.equal((await seen(boss)).length, 6);
});

test('two-step sign-in is enforced once it is set up, or when the rules demand it', async () => {
  const call = (aal) => d.rpc(boss, 'is_incharge', {}, { aal }).then((r) => r[0].is_incharge);
  assert.equal(await call('aal1'), true);
  await d.pg.query("insert into auth.mfa_factors (user_id, status) values ($1, 'verified')", [boss.id]);
  assert.equal(await call('aal1'), false);
  assert.equal(await call('aal2'), true);
  await d.pg.exec('delete from auth.mfa_factors; update public.booking_rules set require_staff_mfa = true');
  assert.equal(await call('aal1'), false);
});

test('an operator cannot be on two machines at once, and back to back is fine', async () => {
  await booked(stu, m1, slot(3, 10));
  const r = await submit(stu2, m2); await approve(r);
  await fails(book(r, slot(3, 11)), /operator already has another job/);
  await book(r, slot(3, 11), op2);
  await book(r, slot(3, 12));
  assert.equal((await d.rows('select 1 from public.bookings')).length, 2);
});

test('slots must be in the future, in workshop hours unless allowed, and on a working machine', async () => {
  const r = await submit(stu); await approve(r);
  await fails(book(r, slot(-3, 10)), /already passed/);
  await fails(book(r, slot(3, 16, 3)), /outside workshop hours/);
  await book(r, slot(3, 16, 3), op, { p_override: true });
  await fails(book(r, slot(3, 10), op, { p_seen_updated_at: new Date(0).toISOString() }), /Someone else changed/);
  await d.rpc(boss, 'set_machine_status', { p_machine_id: m1.id, p_status: 'maintenance' });
  await fails(book(r, slot(3, 10)), /machine is down/);
});

test('a breakdown releases the affected jobs and tells the student', async () => {
  const soon = await booked(stu, m1, slot(2, 10));
  const later = await booked(stu2, m1, slot(12, 10));
  await d.rpc(boss, 'set_machine_status', { p_machine_id: m1.id, p_status: 'maintenance', p_note: 'Spindle', p_until: new Date(Date.now() + 6 * 864e5).toISOString() });
  const a = await get(soon);
  assert.equal(a.status, 'pending_approval');
  assert.match(a.incharge_note, /Spindle/);
  assert.equal((await get(later)).status, 'scheduled');
  assert.equal((await d.rows('select 1 from public.bookings')).length, 1);
  const told = await d.rows("select 1 from public.notifications where user_id = $1 and title like 'Your slot was released%'", [stu.id]);
  assert.equal(told.length, 1);
  await d.rpc(boss, 'set_machine_status', { p_machine_id: m1.id, p_status: 'out_of_service' });
  assert.equal((await get(later)).status, 'pending_approval');
});

test('removing an operator releases their jobs but never a running one', async () => {
  const r = await booked();
  await role('op@manipal.edu', 'student');
  assert.equal((await get(r)).status, 'pending_approval');
  await fails(d.rpc(op, 'operator_update_job', { p_request_id: r.id, p_action: 'start' }), /not assigned/);
  await book(r, slot(3, 10), op2);
  await d.pg.query("update public.requests set scheduled_start = now(), scheduled_end = now() + interval '1 hour' where id = $1", [r.id]);
  await d.rpc(op2, 'operator_update_job', { p_request_id: r.id, p_action: 'start' });
  await fails(role('op2@manipal.edu', 'student'), /job running/);
  await fails(d.rpc(boss, 'set_machine_active', { p_machine_id: m1.id, p_active: false }), /job is running/);
  await d.rpc(op2, 'operator_update_job', { p_request_id: r.id, p_action: 'stop', p_note: 'Tool broke' });
  assert.equal((await get(r)).status, 'pending_approval');
  assert.equal((await d.one('select status from public.machines where id = $1', [m1.id])).status, 'available');
});

test('jobs start near their slot, and no-shows wait for the grace time', async () => {
  const r = await booked();
  await fails(d.rpc(op, 'operator_update_job', { p_request_id: r.id, p_action: 'start' }), /too early/);
  await d.pg.query("update public.requests set scheduled_start = now() - interval '5 minutes' where id = $1", [r.id]);
  await fails(d.rpc(op, 'mark_no_show', { p_request_id: r.id }), /15 minutes/);
  await fails(d.rpc(stu, 'cancel_request', { p_request_id: r.id }), /already started/);
  await d.pg.query("update public.requests set scheduled_start = now() - interval '16 minutes' where id = $1", [r.id]);
  await fails(d.rpc(op2, 'mark_no_show', { p_request_id: r.id }), /in-charge or the job/);
  await d.rpc(op, 'mark_no_show', { p_request_id: r.id });
  assert.equal((await get(r)).status, 'no_show');
});

test('request limits hold when the function is called directly', async () => {
  await submit(stu);
  await fails(submit(stu), /already have an open request for this machine/);
  for (const [bad, why] of [[{ p_quantity: -1 }, /Quantity/], [{ p_est_hours: 1000 }, /hours/], [{ p_purpose: 'x'.repeat(5001) }, /5000/],
    [{ p_title: 'x'.repeat(161) }, /160/], [{ p_file_url: 'javascript:alert(1)' }, /https/], [{ p_file_url: 'https://a@b.com/x' }, /https/],
    [{ p_file_url: 'https://b.com\\@drive.google.com/x' }, /https/], [{ p_est_hours: 'NaN' }, /hours/],
    [{ p_preferred_date: '2020-01-01' }, /past/], [{ p_preferred_date: '2099-01-01' }, /within the next/], [{ p_machine_id: null }, /not accepting/]]) {
    await fails(submit(stu2, m2, bad), why);
  }
  for (const who of [prof, op, boss]) await fails(submit(who, m2), /Only student accounts/);
});

test('late cancellations are recorded', async () => {
  const r = await booked(stu, m1, slot(5, 10));
  await d.rpc(stu, 'cancel_request', { p_request_id: r.id });
  assert.equal((await get(r)).late_cancel, false);
  const late = await booked(stu, m1, slot(5, 10));
  await d.pg.query("update public.requests set scheduled_start = now() + interval '3 hours' where id = $1", [late.id]);
  await d.rpc(stu, 'cancel_request', { p_request_id: late.id });
  assert.equal((await get(late)).late_cancel, true);
});

test('changes are logged and only the in-charge can read the log', async () => {
  await role(PROF, 'student');
  const row = await d.one("select * from public.audit_log where action = 'role_changed' and subject_id = $1 order by id desc", [prof.id]);
  assert.equal(row.actor_id, boss.id);
  assert.equal((await d.as(stu, () => d.pg.query('select 1 from public.audit_log'))).rows.length, 0);
  assert.ok((await d.as(boss, () => d.pg.query('select 1 from public.audit_log'))).rows.length > 0);
});
