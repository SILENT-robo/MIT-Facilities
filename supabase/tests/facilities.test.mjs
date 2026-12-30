// Several facilities, each with its own in-charge.
import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { createDb } from './db.mjs';

let d, head, lab, op, stu, shop, room, m1, hall;
const fails = (promise, pattern) => assert.rejects(promise, (e) => { assert.match(e.message, pattern); return true; });
const roleOf = async (u) => (await d.one('select role from public.profiles where id = $1', [u.id])).role;
/** The next Monday at an IST hour. */
function at(hour) {
  const now = new Date(Date.now() + 5.5 * 36e5);
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + (((8 - now.getUTCDay()) % 7) || 7), hour) - 5.5 * 36e5).toISOString();
}
async function approved(machine) {
  const p = (await d.rpc(stu, 'my_projects'))[0]?.my_projects || (await d.rpc(stu, 'create_project', { p_title: 'Talk', p_guide_email: 'p@manipal.edu' }))[0];
  const r = (await d.rpc(stu, 'submit_request', { p_project_id: p.id, p_machine_id: machine.id, p_title: 'T', p_purpose: 'P' }))[0];
  await d.pg.query("update public.requests set status = 'pending_approval' where id = $1", [r.id]);
  return r;
}
const book = (who, r, extra = {}) => d.rpc(who, 'review_request', { p_request_id: r.id, p_decision: 'approve', p_note: null, p_start: at(10), p_end: at(12), ...extra });

before(async () => { d = await createDb(); });
after(() => d.close());
beforeEach(async () => {
  await d.pg.exec(`delete from public.requests; delete from public.projects; delete from public.machines where code like 'HALL%'; delete from auth.users;
    update public.facilities set active = true, open_time = null, close_time = null, closed_weekdays = null;`);
  head = await d.person('head@manipal.edu', { role: 'incharge' });
  lab = await d.person('lab@manipal.edu');
  op = await d.person('op@manipal.edu', { role: 'operator' });
  await d.person('p@manipal.edu', { role: 'faculty' });
  stu = await d.person('s@learner.manipal.edu', { regNo: '220911001' });
  shop = await d.one("select * from public.facilities where slug = 'machine-shop'");
  room = await d.one("select * from public.facilities where slug = 'seminar-halls'");
  m1 = await d.one('select * from public.machines where active order by sort_order limit 1');
  [hall] = await d.rpc(head, 'add_machine', { p_facility_id: room.id, p_code: 'HALL-1', p_name: 'Hall 1' });
  await d.rpc(head, 'set_machine_needs_operator', { p_machine_id: hall.id, p_needs: false });
  await d.rpc(head, 'add_facility_incharge', { p_facility_id: room.id, p_email: 'lab@manipal.edu' });
});

test('a facility in-charge runs only their own facility', async () => {
  const mine = await approved(hall); const other = await approved(m1);
  const seen = (await d.as(lab, () => d.pg.query('select id from public.requests'))).rows.map((r) => r.id);
  assert.deepEqual(seen, [mine.id]);
  await fails(book(lab, other, { p_operator_id: op.id }), /Request not found/);
  await fails(d.rpc(lab, 'set_machine_status', { p_machine_id: m1.id, p_status: 'maintenance' }), /not assigned/);
  await fails(d.rpc(lab, 'set_machine_active', { p_machine_id: m1.id, p_active: false }), /Only the workshop/);
  await fails(d.rpc(lab, 'add_machine', { p_facility_id: shop.id, p_code: 'X', p_name: 'X' }), /one of your facilities/);
  await fails(d.rpc(lab, 'assign_operator', { p_machine_id: m1.id, p_operator_id: op.id }), /Only the workshop/);
  await book(lab, mine);
  // The project spans both facilities: the lab in-charge sees only their own part of it.
  const [view] = await d.rpc(lab, 'my_projects');
  assert.deepEqual(view.my_projects.open_requests.map((r) => r.id), [mine.id]);
  await fails(d.rpc(lab, 'close_project', { p_project_id: mine.project_id }), /cannot close/);
});

test('a facility in-charge cannot touch projects that have nothing at their facility', async () => {
  const r = await approved(m1);
  assert.equal((await d.rpc(lab, 'my_projects')).length, 0);
  await fails(d.rpc(lab, 'set_project_guide', { p_project_id: r.project_id, p_guide_email: 'p@manipal.edu' }), /cannot change/);
  const [f] = await d.rpc(lab, 'save_facility', { p_id: room.id, p_details: { name: 'Halls', kind: 'workshop' } });
  assert.equal(f.kind, 'room');
});

test('only the head in-charge manages people, limits and the log', async () => {
  await fails(d.rpc(lab, 'set_staff_role', { p_email: 'op@manipal.edu', p_role: 'student' }), /Only the workshop/);
  await fails(d.rpc(lab, 'add_facility_incharge', { p_facility_id: shop.id, p_email: 'lab@manipal.edu' }), /Only the head/);
  await fails(d.rpc(lab, 'update_booking_rules', { p_changes: { weekly_hours: 20 } }), /Only the workshop/);
  await fails(d.rpc(lab, 'lift_pause', { p_student_id: stu.id }), /Only the workshop/);
  assert.equal((await d.as(lab, () => d.pg.query('select 1 from public.audit_log'))).rows.length, 0);
  await fails(d.rpc(lab, 'save_facility', { p_id: null, p_details: { name: 'Mine' } }), /Only the in-charge/);
  await fails(d.rpc(lab, 'save_facility', { p_id: shop.id, p_details: { name: 'Mine' } }), /Only the in-charge/);
  const [f] = await d.rpc(lab, 'save_facility', { p_id: room.id, p_details: { name: 'Halls', active: false } });
  assert.equal(f.active, true, 'closing a facility is for the head in-charge');
});

test('losing the last facility never turns into running all of them', async () => {
  await d.rpc(head, 'remove_facility_incharge', { p_facility_id: room.id, p_profile_id: lab.id });
  assert.equal(await roleOf(lab), 'student');
  await d.rpc(head, 'add_facility_incharge', { p_facility_id: room.id, p_email: 'lab@manipal.edu' });
  await d.pg.query('delete from public.facility_incharges where profile_id = $1', [lab.id]);
  assert.equal(await roleOf(lab), 'student');
  await fails(d.rpc(head, 'add_facility_incharge', { p_facility_id: room.id, p_email: 'head@manipal.edu' }), /already runs every/);
});

test('head in-charge is explicit, can be handed on, and never disappears', async () => {
  await d.pg.query("update public.profiles set role = 'incharge' where id = $1", [stu.id]);
  assert.equal((await d.rpc(stu, 'is_head'))[0].is_head, false);
  assert.equal((await d.as(stu, () => d.pg.query('select id from public.profiles'))).rows.length, 2, 'themselves and the operators to choose from');
  await fails(d.rpc(lab, 'set_head_incharge', { p_email: 'lab@manipal.edu', p_on: true }), /Only a head/);
  await fails(d.rpc(head, 'set_head_incharge', { p_email: 'head@manipal.edu', p_on: false }), /always be a head/);
  await d.rpc(head, 'set_head_incharge', { p_email: 'lab@manipal.edu', p_on: true });
  await d.rpc(lab, 'set_head_incharge', { p_email: 'head@manipal.edu', p_on: false });
  assert.equal(await roleOf(head), 'student');
  assert.equal((await d.rpc(head, 'is_head'))[0].is_head, false);
});

test('rooms are booked without an operator and finish by themselves', async () => {
  const r = await approved(hall);
  await fails(book(head, await approved(m1)), /Choose an operator/);
  await book(lab, r);
  await d.pg.query("update public.requests set scheduled_start = now() - interval '27 hours', scheduled_end = now() - interval '25 hours' where id = $1", [r.id]);
  await d.pg.exec('select public.run_housekeeping()');
  assert.equal((await d.one('select status from public.requests where id = $1', [r.id])).status, 'completed');
  assert.equal((await d.rows("select 1 from public.notifications where title like 'Job completed%'")).length, 0);
});

test('room bookings do not use up the machine limits', async () => {
  const [x, y, z] = await d.rows("select * from public.machines where active and code not like 'HALL%' order by sort_order limit 3");
  await approved(x); await approved(y); await approved(hall);
  await fails(approved(z), /open requests on 2 machines/);
  assert.equal((await d.rpc(stu, 'my_projects'))[0].my_projects.open_requests.length, 3);
});

test('each facility keeps its own hours, and a closed one takes no requests', async () => {
  const r = await approved(hall);
  await d.rpc(lab, 'save_facility', { p_id: room.id, p_details: { name: 'Halls', open_time: '14:00', close_time: '20:00' } });
  await fails(book(lab, r), /outside workshop hours/);
  await book(lab, r, { p_start: at(18), p_end: at(20) });
  await fails(d.rpc(lab, 'save_facility', { p_id: room.id, p_details: { name: 'Halls', open_time: '14:00', close_time: '13:00' } }), /Closing time/);
  await d.rpc(head, 'save_facility', { p_id: shop.id, p_details: { name: 'Shop', active: false } });
  await fails(approved(m1), /not taking requests/);
});
