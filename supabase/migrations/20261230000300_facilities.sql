-- More than one facility: each has its own in-charges, hours, rules and list of
-- machines or rooms, and all of them share the same request and booking steps.

alter table public.facilities
  add column if not exists sort_order integer not null default 100;
alter table public.facilities drop constraint if exists facilities_kind_ok;
alter table public.facilities add constraint facilities_kind_ok check (kind in ('workshop', 'lab', 'printing', 'room'));
update public.facilities set sort_order = 10 where slug = 'machine-shop';

create or replace function public.audit_facility()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform public.write_audit(case tg_op when 'INSERT' then 'facility_added' else 'facility_changed' end, 'facility', new.id,
    jsonb_build_object('name', new.name, 'active', new.active));
  return null;
end $$;
drop trigger if exists facilities_audit on public.facilities;
create trigger facilities_audit after insert or update on public.facilities
  for each row execute function public.audit_facility();

create or replace function public.audit_facility_incharge()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    perform public.write_audit('incharge_added', 'facility', new.facility_id, jsonb_build_object('profile_id', new.profile_id));
  else
    perform public.write_audit('incharge_removed', 'facility', old.facility_id, jsonb_build_object('profile_id', old.profile_id));
  end if;
  return null;
end $$;
drop trigger if exists facility_incharges_audit on public.facility_incharges;
create trigger facility_incharges_audit after insert or delete on public.facility_incharges
  for each row execute function public.audit_facility_incharge();

-- p_id null adds a facility (head in-charge only). Its own in-charge may edit the
-- details, but only the head in-charge opens or closes it to students.
create or replace function public.save_facility(p_id uuid, p_details jsonb)
returns public.facilities
language plpgsql security definer set search_path = '' as $$
declare
  v_row public.facilities; v_name text := trim(p_details ->> 'name'); v_head boolean := public.is_head();
  v_open time; v_close time; v_closed integer[];
begin
  perform public.lock_schedule(true);
  if p_details is null or jsonb_typeof(p_details) <> 'object' then raise exception 'Nothing to save'; end if;
  if not (v_head or (p_id is not null and public.manages_facility(p_id))) then
    raise exception 'Only the in-charge can change this facility';
  end if;
  if coalesce(v_name, '') = '' or length(v_name) > 120 then raise exception 'Give the facility a name of up to 120 characters'; end if;
  if length(p_details ->> 'description') > 1000 or length(p_details ->> 'rules') > 5000 or length(p_details ->> 'location_text') > 300 then
    raise exception 'Shorten the description, rules or location';
  end if;
  if coalesce(p_details ->> 'kind', 'lab') not in ('workshop', 'lab', 'printing', 'room') then raise exception 'Choose what kind of facility it is'; end if;
  begin
    v_open := nullif(p_details ->> 'open_time', '')::time;
    v_close := nullif(p_details ->> 'close_time', '')::time;
    if jsonb_typeof(p_details -> 'closed_weekdays') = 'array' then
      select coalesce(array_agg(distinct x::integer order by x::integer), '{}') into v_closed
        from jsonb_array_elements_text(p_details -> 'closed_weekdays') x;
    end if;
  exception when others then raise exception 'Check the opening hours';
  end;
  if (v_open is null) <> (v_close is null) or v_close <= v_open then raise exception 'Closing time must be after opening time'; end if;
  if v_closed is not null and not (v_closed <@ array[0, 1, 2, 3, 4, 5, 6]) then raise exception 'Check the closed days'; end if;

  if p_id is null then
    insert into public.facilities (slug, name, active)
    values (left(trim(both '-' from regexp_replace(lower(v_name), '[^a-z0-9]+', '-', 'g')), 60) || '-' || substr(gen_random_uuid()::text, 1, 4), v_name, false)
    returning * into v_row;
  else
    select * into v_row from public.facilities where id = p_id for update;
    if not found then raise exception 'Facility not found'; end if;
  end if;
  update public.facilities
     set name = v_name,
         kind = case when v_head then coalesce(p_details ->> 'kind', kind) else kind end,   -- rooms are outside the machine limits
         -- A field that was not sent stays as it is.
         description = case when p_details ? 'description' then nullif(trim(p_details ->> 'description'), '') else description end,
         rules = case when p_details ? 'rules' then nullif(trim(p_details ->> 'rules'), '') else rules end,
         location_text = case when p_details ? 'location_text' then nullif(trim(p_details ->> 'location_text'), '') else location_text end,
         open_time = case when p_details ? 'open_time' or p_details ? 'close_time' then v_open else open_time end,
         close_time = case when p_details ? 'open_time' or p_details ? 'close_time' then v_close else close_time end,
         closed_weekdays = case when p_details ? 'closed_weekdays' then v_closed else closed_weekdays end,
         active = case when v_head and jsonb_typeof(p_details -> 'active') = 'boolean' then (p_details ->> 'active')::boolean else active end
   where id = v_row.id returning * into v_row;
  return v_row;
end $$;

-- Closing a facility to students keeps its bookings; only new requests stop.
create or replace function public.facility_open_for_request()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.facilities where id = new.facility_id and active) then
    raise exception 'That facility is not taking requests right now';
  end if;
  return new;
end $$;
drop trigger if exists requests_facility_open on public.requests;
create trigger requests_facility_open before insert on public.requests
  for each row execute function public.facility_open_for_request();

-- Give someone charge of one facility. They must already have a confirmed account.
create or replace function public.add_facility_incharge(p_facility_id uuid, p_email text)
returns void language plpgsql security definer set search_path = '' as $$
declare v_who public.profiles;
begin
  perform public.lock_schedule(true);
  if not public.is_head() then raise exception 'Only the head in-charge can add in-charges'; end if;
  if not exists (select 1 from public.facilities where id = p_facility_id) then raise exception 'Facility not found'; end if;
  select * into v_who from public.profiles where lower(email) = lower(trim(p_email)) for update;
  if not found or not exists (select 1 from auth.users where id = v_who.id and email_confirmed_at is not null) then
    raise exception 'No confirmed account uses that email. Ask them to sign up first.';
  end if;
  if v_who.is_head_incharge then
    raise exception 'That person already runs every facility';
  end if;
  if v_who.role not in ('student', 'incharge') then
    raise exception 'Remove their operator or faculty role first';
  end if;
  if exists (select 1 from public.requests where student_id = v_who.id
      and status in ('faculty_review', 'pending_approval', 'changes_requested', 'scheduled', 'in_progress')) then
    raise exception 'This person still has open requests as a student. Finish or cancel those first';
  end if;
  insert into public.facility_incharges (facility_id, profile_id) values (p_facility_id, v_who.id) on conflict do nothing;
  update public.profiles set role = 'incharge' where id = v_who.id and role <> 'incharge';
end $$;

-- Taking away someone's last facility takes away the role with it.
create or replace function public.remove_facility_incharge(p_facility_id uuid, p_profile_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform public.lock_schedule(true);
  if not public.is_head() then raise exception 'Only the head in-charge can remove in-charges'; end if;
  if not exists (select 1 from public.facility_incharges where facility_id = p_facility_id and profile_id = p_profile_id) then
    raise exception 'That person does not run this facility';
  end if;
  delete from public.facility_incharges where facility_id = p_facility_id and profile_id = p_profile_id;
end $$;

-- Covers every way a last row can go, including a facility being deleted.
create or replace function public.demote_without_facility()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  update public.profiles set role = 'student'
   where id = old.profile_id and role = 'incharge' and not is_head_incharge
     and not exists (select 1 from public.facility_incharges where profile_id = old.profile_id);
  return null;
end $$;
drop trigger if exists facility_incharges_demote on public.facility_incharges;
create trigger facility_incharges_demote after delete or update of profile_id on public.facility_incharges
  for each row execute function public.demote_without_facility();

-- Hand the head role on, or share it. There is always at least one head in-charge.
create or replace function public.set_head_incharge(p_email text, p_on boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare v_who public.profiles;
begin
  perform public.lock_schedule(true);
  if not public.is_head() then raise exception 'Only a head in-charge can do this'; end if;
  if p_on is null then raise exception 'Choose whether they are head in-charge'; end if;
  select * into v_who from public.profiles where lower(email) = lower(trim(p_email)) for no key update;
  if not found or not exists (select 1 from auth.users where id = v_who.id and email_confirmed_at is not null) then
    raise exception 'No confirmed account uses that email. Ask them to sign up first.';
  end if;
  if p_on then
    if v_who.role not in ('student', 'incharge') then raise exception 'Remove their operator or faculty role first'; end if;
    if exists (select 1 from public.requests where student_id = v_who.id
        and status in ('faculty_review', 'pending_approval', 'changes_requested', 'scheduled', 'in_progress')) then
      raise exception 'This person still has open requests as a student. Finish or cancel those first';
    end if;
    update public.profiles set role = 'incharge', is_head_incharge = true where id = v_who.id;
  else
    if not v_who.is_head_incharge then raise exception 'That person is not a head in-charge'; end if;
    if not exists (select 1 from public.profiles where is_head_incharge and id <> v_who.id) then
      raise exception 'There must always be a head in-charge. Add another one first';
    end if;
    update public.profiles set is_head_incharge = false,
           role = case when exists (select 1 from public.facility_incharges where profile_id = v_who.id) then 'incharge'::public.user_role else 'student'::public.user_role end
     where id = v_who.id;
  end if;
end $$;

-- Rooms and self-service machines are booked without an operator.
create or replace function public.set_machine_needs_operator(p_machine_id uuid, p_needs boolean)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform public.lock_schedule(true);
  if not public.manages_facility((select facility_id from public.machines where id = p_machine_id)) then
    raise exception 'Only the in-charge can change this';
  end if;
  if p_needs is null then raise exception 'Choose whether it needs an operator'; end if;
  if p_needs and exists (select 1 from public.requests where machine_id = p_machine_id and status in ('scheduled', 'in_progress') and operator_id is null) then
    raise exception 'It has bookings without an operator. Move those first';
  end if;
  update public.machines set needs_operator = p_needs where id = p_machine_id;
end $$;

-- "Your part is ready" makes no sense for a room, so those finish quietly.
-- Automatic cancellations send their own message.
drop trigger if exists requests_notify on public.requests;
create trigger requests_notify after insert or update on public.requests
  for each row when (not (new.status = 'completed' and new.operator_id is null)
    and not (new.status = 'cancelled' and coalesce(new.incharge_note, '') like 'Cancelled automatically%'))
  execute function public.notify_request_change();

-- Set up but closed: the in-charge adds the real machines and rooms, then opens them.
insert into public.facilities (slug, name, kind, active, sort_order) values
  ('3d-printing', '3D printing', 'printing', false, 20),
  ('seminar-halls', 'Seminar halls', 'room', false, 30)
on conflict (slug) do nothing;

revoke insert, update, delete, truncate, references, trigger, maintain on public.facility_incharges, public.facilities from anon, authenticated;
revoke all on public.facility_incharges from anon;
do $$ begin alter publication supabase_realtime add table public.facilities;
exception when duplicate_object then null; end $$;
do $$ begin alter publication supabase_realtime add table public.facility_incharges;
exception when duplicate_object then null; end $$;

do $$
declare f record;
  v_signed_in text[] := array['save_facility', 'add_facility_incharge', 'remove_facility_incharge', 'set_head_incharge', 'set_machine_needs_operator'];
  v_internal text[] := array['audit_facility', 'audit_facility_incharge', 'facility_open_for_request', 'demote_without_facility'];
begin
  for f in select p.oid::regprocedure as sig, p.proname from pg_proc p
            where p.pronamespace = 'public'::regnamespace and p.proname = any (v_signed_in || v_internal)
  loop
    execute format('revoke execute on function %s from public, anon, authenticated', f.sig);
    if f.proname = any (v_signed_in) then execute format('grant execute on function %s to authenticated', f.sig); end if;
  end loop;
end $$;

notify pgrst, 'reload schema';
