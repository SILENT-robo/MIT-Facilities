// Projects, limits shared by a team, no-show pauses and offers of freed slots.
import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { createDb } from './db.mjs';

let d, boss, op, op2, prof, a, b, c, ms;
const PROF = 'one.prof@manipal.edu';
const fails = (promise, pattern) => assert.rejects(promise, (e) => { assert.match(e.message, pattern); return true; });

/** Monday of next week plus `day` days, at an IST hour, so weekly sums are predictable. */
function at(day, hour) {
  const now = new Date(Date.now() + 5.5 * 36e5);
  const toMonday = ((8 - now.getUTCDay()) % 7) || 7;
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + toMonday + day, hour) - 5.5 * 36e5).toISOString();
}
/** Starts a project; anyone invited accepts at once. */
async function project(who, extra = {}) {
  const [p] = await d.rpc(who, 'create_project', { p_title: 'Rover arm', p_guide_email: PROF, ...extra });
  for (const m of await d.rows("select student_id id from public.project_members where project_id = $1 and status = 'invited'", [p.id])) {
    await d.rpc(m, 'respond_project_invite', { p_project_id: p.id, p_accept: true });
  }
  return p;
}
const submit = async (who, p, m) => (await d.rpc(who, 'submit_request', { p_project_id: p.id, p_machine_id: ms[m].id, p_title: 'Part', p_purpose: 'A part', p_est_hours: 2 }))[0];
const book = (r, day, from, to, extra = {}) => d.rpc(boss, 'review_request', { p_request_id: r.id, p_decision: 'approve', p_note: null,
  p_operator_id: op.id, p_start: at(day, from), p_end: at(day, to), ...extra });
const get = (t, id) => d.one(`select * from public.${t} where id = $1`, [id]);
async function booked(who, p, m, day, from, to, extra) {
  const r = await submit(who, p, m);
  await d.rpc(prof, 'faculty_review_request', { p_request_id: r.id, p_decision: 'approve' });
  await book(r, day, from, to, extra);
  return r;
}
async function noShow(r) {
  await d.pg.query("update public.requests set scheduled_start = now() - interval '1 hour', scheduled_end = now() + interval '1 hour' where id = $1", [r.id]);
  await d.rpc(op, 'mark_no_show', { p_request_id: r.id });
}

before(async () => { d = await createDb(); });
after(() => d.close());
beforeEach(async () => {
  await d.pg.exec(`delete from public.requests; delete from public.projects; delete from auth.users;
    delete from public.faculty_directory where email like 'one.%';
    insert into public.faculty_directory (email, name) values ('${PROF}', 'One Prof'), ('one.away@manipal.edu', 'Away Prof');
    update public.machines set status = 'available', down_until = null;
    update public.booking_rules set weekly_hours = 8, max_open_machines = 2, no_show_limit = 2;`);
  boss = await d.person('boss@manipal.edu', { role: 'incharge' });
  op = await d.person('op@manipal.edu', { role: 'operator' });
  op2 = await d.person('op2@manipal.edu', { role: 'operator' });
  prof = await d.person(PROF, { role: 'faculty' });
  a = await d.person('a@learner.manipal.edu', { regNo: '2209110A' });
  b = await d.person('b@learner.manipal.edu', { regNo: '2209110B' });
  c = await d.person('c@learner.manipal.edu', { regNo: '2209110C' });
  ms = await d.rows('select * from public.machines where active order by sort_order limit 4');
});

test('a team shares one allowance', async () => {
  const p = await project(a, { p_member_reg_nos: ['2209110b'] });
  await submit(a, p, 0);
  await fails(submit(b, p, 0), /already have an open request for this machine/);
  await submit(b, p, 1);
  await fails(submit(b, p, 2), /open requests on 2 machines/);
  await fails(submit(c, p, 2), /Choose one of your projects/);
});

test('starting more projects does not get round the per-student limits', async () => {
  const ps = [await project(a), await project(a), await project(a)];
  await fails(project(a), /3 open projects/);
  await submit(a, ps[0], 0);
  await fails(submit(a, ps[1], 0), /already have an open request/);
  await submit(a, ps[0], 1); await submit(a, ps[1], 2);
  await fails(submit(a, ps[2], 3), /3 open requests/);
});

test('approving the first request confirms the project; declining rejects what waits', async () => {
  const p = await project(a); const r = await submit(a, p, 0);
  assert.equal(p.status, 'pending');
  await d.rpc(prof, 'faculty_review_request', { p_request_id: r.id, p_decision: 'approve' });
  assert.equal((await get('projects', p.id)).status, 'active');
  const q = await project(b); const s = await submit(b, q, 0);
  await fails(d.rpc(prof, 'review_project', { p_project_id: q.id, p_decision: 'decline' }), /Add a note/);
  await d.rpc(prof, 'review_project', { p_project_id: q.id, p_decision: 'decline', p_note: 'Not my student' });
  assert.equal((await get('requests', s.id)).status, 'rejected');
  await fails(submit(b, q, 1), /closed/);
});

test('team changes: only the creator adds, anyone can leave, open requests block leaving', async () => {
  const p = await project(a, { p_member_reg_nos: ['2209110B'] });
  await fails(d.rpc(b, 'add_project_member', { p_project_id: p.id, p_reg_no: '2209110C' }), /Only the student who started/);
  await fails(d.rpc(a, 'add_project_member', { p_project_id: p.id, p_reg_no: '99999' }), /No student account/);
  await fails(d.rpc(c, 'remove_project_member', { p_project_id: p.id, p_student_id: b.id }), /cannot change/);
  const r = await submit(b, p, 0);
  await fails(d.rpc(b, 'remove_project_member', { p_project_id: p.id, p_student_id: b.id }), /open request/);
  await d.rpc(b, 'cancel_request', { p_request_id: r.id });
  await d.rpc(b, 'remove_project_member', { p_project_id: p.id, p_student_id: b.id });
  await fails(d.rpc(a, 'remove_project_member', { p_project_id: p.id, p_student_id: a.id }), /cannot leave/);
  assert.equal((await d.rpc(b, 'my_projects')).length, 0);
  await fails(d.rpc(null, 'close_project', { p_project_id: p.id }), /permission denied/);
});

test('only the team, the guide and the in-charge can see a project', async () => {
  const p = await project(a);
  const see = async (who) => [(await d.rpc(who, 'project_details', { p_project_id: p.id }))[0].project_details !== null,
    (await d.as(who, () => d.pg.query('select 1 from public.projects'))).rows.length === 1];
  for (const who of [a, prof, boss]) assert.deepEqual(await see(who), [true, true]);
  for (const who of [b, op]) assert.deepEqual(await see(who), [false, false]);
});

test('a project follows its guide: joining late, being removed, being replaced', async () => {
  const p = await project(a, { p_guide_email: 'one.away@manipal.edu' });
  const r = await submit(a, p, 0);
  assert.equal(p.guide_id, null);
  const away = await d.person('one.away@manipal.edu', { role: 'faculty' });
  assert.equal((await get('projects', p.id)).guide_id, away.id);
  assert.equal((await get('requests', r.id)).guide_id, away.id);
  await d.rpc(boss, 'set_staff_role', { p_email: 'one.away@manipal.edu', p_role: 'student' });
  assert.equal((await get('projects', p.id)).guide_email, null);
  await fails(submit(a, p, 1), /needs a new faculty guide/);
  await d.rpc(a, 'set_project_guide', { p_project_id: p.id, p_guide_email: PROF });
  await d.rpc(a, 'resubmit_request', { p_request_id: r.id, p_purpose: 'A part', p_material: null, p_preferred_date: null, p_est_hours: 1 });
  assert.equal((await get('requests', r.id)).guide_id, prof.id);
});

test('weekly hours are shared by the project and only the in-charge can go over', async () => {
  const p = await project(a, { p_member_reg_nos: ['2209110B'] });
  await booked(a, p, 0, 0, 9, 14);
  const r = await submit(b, p, 1);
  await d.rpc(prof, 'faculty_review_request', { p_request_id: r.id, p_decision: 'approve' });
  await fails(book(r, 1, 9, 13), /to 9 hours that week, and the limit is 8/);
  await book(r, 1, 9, 12);
  await book(r, 8, 9, 13);
  await book(r, 1, 9, 13, { p_override: true });
});

test('two no-shows pause the student and the team until the in-charge lifts it', async () => {
  const p = await project(a, { p_member_reg_nos: ['2209110B'] });
  await noShow(await booked(a, p, 0, 0, 9, 11));
  await submit(a, p, 1).then((r) => d.rpc(a, 'cancel_request', { p_request_id: r.id }));
  await noShow(await booked(b, p, 1, 1, 9, 11));
  await fails(submit(a, p, 2), /paused until/);
  assert.ok((await submit(a, await project(a), 2)).id, 'one no-show of their own does not pause a student elsewhere');
  assert.equal((await d.rpc(boss, 'list_pauses')).length, 1);
  assert.equal((await d.rpc(a, 'list_pauses')).length, 0);
  await fails(d.rpc(a, 'lift_pause', { p_project_id: p.id }), /Only the workshop/);
  await d.rpc(boss, 'lift_pause', { p_project_id: p.id });
  assert.ok((await submit(b, p, 3)).id);
});

test('a freed slot is offered to the next booked student and moves on when declined', async () => {
  const [pa, pb, pc] = [await project(a), await project(b), await project(c)];
  const ra = await booked(a, pa, 0, 1, 9, 11);
  const rb = await booked(b, pb, 0, 2, 9, 11);
  const rc = await booked(c, pc, 0, 3, 9, 10);
  await d.rpc(a, 'cancel_request', { p_request_id: ra.id });
  const [offer] = await d.rpc(b, 'my_slot_offers');
  assert.equal(new Date(offer.starts_at).toISOString(), at(1, 9));
  await fails(d.rpc(c, 'respond_slot_offer', { p_offer_id: offer.id, p_accept: true }), /not yours/);
  await d.rpc(b, 'respond_slot_offer', { p_offer_id: offer.id, p_accept: false });
  const [next] = await d.rpc(c, 'my_slot_offers');
  assert.equal((await d.rpc(c, 'respond_slot_offer', { p_offer_id: next.id, p_accept: true }))[0].respond_slot_offer, 'accepted');
  const moved = await get('requests', rc.id);
  assert.equal(moved.scheduled_start.toISOString(), at(1, 9));
  assert.equal(moved.scheduled_end.toISOString(), at(1, 10));
  assert.equal((await get('requests', rb.id)).scheduled_start.toISOString(), at(2, 9));
  assert.equal((await d.rows('select 1 from public.bookings')).length, 2);
});

test('an offer whose slot was taken keeps the original booking', async () => {
  const [pa, pb, pc] = [await project(a), await project(b), await project(c)];
  const ra = await booked(a, pa, 0, 1, 9, 11);
  const rb = await booked(b, pb, 0, 2, 9, 11);
  await d.rpc(a, 'cancel_request', { p_request_id: ra.id });
  const [offer] = await d.rpc(b, 'my_slot_offers');
  await booked(c, pc, 0, 1, 10, 11);
  assert.equal((await d.rpc(b, 'respond_slot_offer', { p_offer_id: offer.id, p_accept: true }))[0].respond_slot_offer, 'gone');
  assert.equal((await d.rows('select 1 from public.bookings where request_id = $1', [rb.id])).length, 1);
  assert.equal((await get('slot_offers', offer.id)).status, 'withdrawn');
});

test('expired offers move on, and forgotten requests are cancelled', async () => {
  const [pa, pb, pc] = [await project(a), await project(b), await project(c)];
  const ra = await booked(a, pa, 0, 1, 9, 11);
  await booked(b, pb, 0, 2, 9, 11); await booked(c, pc, 0, 3, 9, 11);
  await d.rpc(a, 'cancel_request', { p_request_id: ra.id });
  await d.pg.exec("update public.slot_offers set expires_at = now() - interval '1 minute'");
  assert.equal((await d.rpc(c, 'my_slot_offers')).length, 1);
  assert.equal((await d.rpc(b, 'my_slot_offers')).length, 0);
  const old = await submit(a, pa, 1);
  await d.rpc(prof, 'faculty_review_request', { p_request_id: old.id, p_decision: 'changes', p_note: 'Fix' });
  await d.pg.exec(`alter table public.requests disable trigger requests_touch;
    update public.requests set updated_at = now() - interval '15 days' where id = '${old.id}'; alter table public.requests enable trigger requests_touch;`);
  await d.pg.exec('select public.run_housekeeping()');
  assert.equal((await get('requests', old.id)).status, 'cancelled');
});

test('limits can be changed only by the in-charge, within bounds', async () => {
  await fails(d.rpc(a, 'update_booking_rules', { p_changes: { weekly_hours: 100 } }), /Only the workshop/);
  await fails(d.rpc(boss, 'update_booking_rules', { p_changes: { allowed_email_domains: 5 } }), /cannot be changed here/);
  await fails(d.rpc(boss, 'update_booking_rules', { p_changes: { weekly_hours: -1 } }), /allowed range/);
  await fails(d.rpc(boss, 'update_booking_rules', { p_changes: { weekly_hours: '5' } }), /Enter a number/);
  const [r] = await d.rpc(boss, 'update_booking_rules', { p_changes: { weekly_hours: 10 } });
  assert.equal(r.update_booking_rules.weekly_hours, 10);
  assert.ok(!('allowed_emails' in r.update_booking_rules));
});

test('an invitation reveals little, counts for nothing until accepted, and cannot be forced', async () => {
  const [p] = await d.rpc(a, 'create_project', { p_title: 'Rover arm', p_guide_email: PROF, p_member_reg_nos: ['2209110B'] });
  await submit(a, p, 0);
  await fails(submit(b, p, 1), /Choose one of your projects/);
  const [mine] = await d.rpc(a, 'my_projects'); const other = mine.my_projects.members.find((m) => !m.is_me);
  assert.deepEqual([other.status, other.full_name], ['invited', null]);
  const [seen] = await d.rpc(b, 'my_projects');
  assert.equal(seen.my_projects.my_status, 'invited'); assert.equal(seen.my_projects.open_requests.length, 0);
  assert.ok((await submit(b, await project(b), 0)).id, 'an invitation does not use up their machine');
  await d.rpc(b, 'respond_project_invite', { p_project_id: p.id, p_accept: false });
  await fails(d.rpc(a, 'add_project_member', { p_project_id: p.id, p_reg_no: '2209110B' }), /cannot be invited again/);
});

test('the same team cannot multiply its allowance with more projects', async () => {
  const p1 = await project(a, { p_member_reg_nos: ['2209110B'] }); const p2 = await project(b, { p_member_reg_nos: ['2209110A'] });
  await submit(a, p1, 0);
  await fails(submit(b, p2, 0), /already have an open request for this machine/);
  const r = await booked(a, p1, 1, 0, 9, 17); const s = await submit(a, p2, 2);
  await d.rpc(prof, 'faculty_review_request', { p_request_id: s.id, p_decision: 'approve' });
  await fails(book(s, 1, 9, 11), /10 hours that week/);
  assert.ok(r.id);
});

test('no-shows follow the people to a new project', async () => {
  const p = await project(a, { p_member_reg_nos: ['2209110B'] });
  await noShow(await booked(a, p, 0, 0, 9, 11)); await noShow(await booked(b, p, 1, 1, 9, 11));
  await d.rpc(a, 'close_project', { p_project_id: p.id });
  await fails(submit(a, await project(a, { p_member_reg_nos: ['2209110B'] }), 2), /paused until/);
});

test('an offer goes when the booking moves, and never breaks the weekly limit', async () => {
  const [pa, pb] = [await project(a), await project(b)];
  const ra = await booked(a, pa, 0, 1, 9, 11);
  await booked(b, pb, 1, 0, 9, 16);
  const rb = await booked(b, pb, 0, 8, 9, 11);
  await d.rpc(a, 'cancel_request', { p_request_id: ra.id });
  const [offer] = await d.rpc(b, 'my_slot_offers');
  assert.equal((await d.rpc(b, 'respond_slot_offer', { p_offer_id: offer.id, p_accept: true }))[0].respond_slot_offer, 'gone');
  assert.equal((await get('requests', rb.id)).scheduled_start.toISOString(), at(8, 9));
  const rc = await booked(a, pa, 0, 2, 9, 11); await d.rpc(a, 'cancel_request', { p_request_id: rc.id });
  assert.equal((await d.rpc(b, 'my_slot_offers')).length, 1);
  await book(rb, 9, 9, 11);
  assert.equal((await d.rpc(b, 'my_slot_offers')).length, 0);
});

test('a new guide who declines does not close a project with work going on', async () => {
  const p = await project(a); const r = await booked(a, p, 0, 0, 9, 11);
  const two = await d.person('two@manipal.edu', { role: 'faculty' });
  await d.rpc(boss, 'set_project_guide', { p_project_id: p.id, p_guide_email: 'two@manipal.edu' });
  await d.rpc(two, 'review_project', { p_project_id: p.id, p_decision: 'decline', p_note: 'Not mine' });
  const now = await get('projects', p.id);
  assert.deepEqual([now.status, now.guide_email], ['pending', null]);
  assert.equal((await get('requests', r.id)).status, 'scheduled');
  await d.rpc(a, 'set_project_guide', { p_project_id: p.id, p_guide_email: PROF });
});

test('a project passes to a teammate when its starter goes', async () => {
  const p = await project(a, { p_member_reg_nos: ['2209110B'] });
  await d.pg.query('delete from auth.users where id = $1', [a.id]);
  assert.equal((await get('projects', p.id)).created_by, b.id);
});
