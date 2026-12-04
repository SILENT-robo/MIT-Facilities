-- Machine shop: machines, operator assignments, job requests and the
-- functions that move a request from student -> in-charge -> operator.

-- ---------------------------------------------------------------------
-- Security fixes on the existing profiles table
-- ---------------------------------------------------------------------
-- Users could previously update their own role. Only name, reg no and
-- department are now editable by the owner.
revoke update on public.profiles from authenticated, anon;
grant update (full_name, reg_no, department) on public.profiles to authenticated;

-- Profiles were readable by anyone. Now: your own row, or any row if staff.
drop policy if exists profiles_read on public.profiles;

create or replace function public.is_staff()
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.profiles
    where id = (select auth.uid()) and role in ('incharge', 'operator', 'admin')
  )
$$;

create or replace function public.is_incharge()
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.profiles
    where id = (select auth.uid()) and role in ('incharge', 'admin')
  )
$$;

create policy profiles_read_own_or_staff on public.profiles
  for select to authenticated
  using (id = (select auth.uid()) or public.is_staff());

-- ---------------------------------------------------------------------
-- Machines
-- ---------------------------------------------------------------------
do $$ begin
  create type public.machine_status as enum ('available', 'in_use', 'maintenance', 'out_of_service');
exception when duplicate_object then null; end $$;

alter table public.machines
  add column if not exists code text,
  add column if not exists category text,
  add column if not exists description text,
  add column if not exists status public.machine_status not null default 'available',
  add column if not exists status_note text,
  add column if not exists needs_operator boolean not null default true,
  add column if not exists sort_order integer not null default 100,
  add column if not exists updated_at timestamptz not null default now();

create unique index if not exists machines_code_key on public.machines (code);

-- Which operators run which machines.
create table if not exists public.machine_operators (
  machine_id uuid not null references public.machines (id) on delete cascade,
  operator_id uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (machine_id, operator_id)
);
alter table public.machine_operators enable row level security;
create index if not exists machine_operators_operator_idx on public.machine_operators (operator_id);

drop policy if exists machine_operators_read on public.machine_operators;
create policy machine_operators_read on public.machine_operators
  for select to authenticated using (true);
drop policy if exists machine_operators_incharge_write on public.machine_operators;
create policy machine_operators_incharge_write on public.machine_operators
  for all to authenticated using (public.is_incharge()) with check (public.is_incharge());

drop policy if exists machines_incharge_write on public.machines;
create policy machines_incharge_write on public.machines
  for all to authenticated using (public.is_incharge()) with check (public.is_incharge());

-- ---------------------------------------------------------------------
-- Requests (job cards)
-- ---------------------------------------------------------------------
create sequence if not exists public.request_ref_seq;

alter table public.requests
  add column if not exists ref_code text unique default ('MS-' || lpad(nextval('public.request_ref_seq')::text, 4, '0')),
  add column if not exists machine_id uuid references public.machines (id) on delete restrict,
  add column if not exists title text,
  add column if not exists purpose text,
  add column if not exists material text,
  add column if not exists quantity integer,
  add column if not exists faculty_guide text,
  add column if not exists preferred_date date,
  add column if not exists est_hours numeric(4, 1),
  add column if not exists incharge_note text,
  add column if not exists reviewed_by uuid references public.profiles (id) on delete set null,
  add column if not exists reviewed_at timestamptz,
  add column if not exists operator_id uuid references public.profiles (id) on delete set null,
  add column if not exists scheduled_start timestamptz,
  add column if not exists scheduled_end timestamptz,
  add column if not exists started_at timestamptz,
  add column if not exists completed_at timestamptz,
  add column if not exists operator_note text;

create index if not exists requests_student_idx on public.requests (student_id);
create index if not exists requests_machine_idx on public.requests (machine_id);
create index if not exists requests_operator_idx on public.requests (operator_id);
create index if not exists requests_status_idx on public.requests (status);
create index if not exists bookings_request_idx on public.bookings (request_id);

-- Students no longer write requests directly; the functions below do it.
drop policy if exists requests_insert_own on public.requests;
drop policy if exists requests_update_own_open on public.requests;

drop policy if exists requests_read_staff on public.requests;
create policy requests_read_staff on public.requests
  for select to authenticated
  using (public.is_incharge() or operator_id = (select auth.uid()));

-- updated_at bookkeeping
create or replace function public.touch_updated_at()
returns trigger language plpgsql set search_path = '' as $$
begin new.updated_at := now(); return new; end $$;

drop trigger if exists requests_touch on public.requests;
create trigger requests_touch before update on public.requests
  for each row execute function public.touch_updated_at();
drop trigger if exists machines_touch on public.machines;
create trigger machines_touch before update on public.machines
  for each row execute function public.touch_updated_at();

-- ---------------------------------------------------------------------
-- Workflow functions. All writes to requests go through these so the
-- status rules live in one place.
-- ---------------------------------------------------------------------

-- Student submits a job request.
create or replace function public.submit_request(
  p_machine_id uuid,
  p_title text,
  p_purpose text,
  p_material text,
  p_quantity integer,
  p_faculty_guide text,
  p_preferred_date date,
  p_est_hours numeric
) returns public.requests
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_facility uuid;
  v_row public.requests;
begin
  if v_uid is null then raise exception 'Sign in to submit a request'; end if;
  if coalesce(trim(p_title), '') = '' then raise exception 'Give your job a title'; end if;
  if coalesce(trim(p_purpose), '') = '' then raise exception 'Describe what you need made'; end if;
  if p_preferred_date is not null and p_preferred_date < current_date then
    raise exception 'Preferred date cannot be in the past';
  end if;

  select facility_id into v_facility from public.machines
   where id = p_machine_id and active and status in ('available', 'in_use');
  if not found then raise exception 'That machine is not accepting requests'; end if;

  insert into public.requests (student_id, facility_id, machine_id, title, purpose, material,
    quantity, faculty_guide, preferred_date, est_hours, status)
  values (v_uid, v_facility, p_machine_id, trim(p_title), trim(p_purpose), nullif(trim(p_material), ''),
    p_quantity, nullif(trim(p_faculty_guide), ''), p_preferred_date, p_est_hours, 'pending_approval')
  returning * into v_row;
  return v_row;
end $$;

-- Student withdraws a request that has not started.
create or replace function public.cancel_request(p_request_id uuid)
returns public.requests
language plpgsql security definer set search_path = '' as $$
declare v_row public.requests;
begin
  update public.requests
     set status = 'cancelled'
   where id = p_request_id
     and student_id = auth.uid()
     and status in ('pending_approval', 'changes_requested', 'scheduled')
  returning * into v_row;
  if not found then raise exception 'This request can no longer be cancelled'; end if;
  delete from public.bookings where request_id = p_request_id;
  return v_row;
end $$;

-- In-charge approves (and schedules), rejects, or asks for changes.
create or replace function public.review_request(
  p_request_id uuid,
  p_decision text,            -- 'approve' | 'reject' | 'changes'
  p_note text,
  p_operator_id uuid default null,
  p_start timestamptz default null,
  p_end timestamptz default null
) returns public.requests
language plpgsql security definer set search_path = '' as $$
declare v_req public.requests; v_row public.requests;
begin
  if not public.is_incharge() then raise exception 'Only the workshop in-charge can review requests'; end if;

  select * into v_req from public.requests where id = p_request_id for update;
  if not found then raise exception 'Request not found'; end if;
  if v_req.status not in ('pending_approval', 'changes_requested', 'scheduled') then
    raise exception 'This request has already moved past review';
  end if;

  if p_decision = 'approve' then
    if p_operator_id is null then raise exception 'Choose an operator for this job'; end if;
    if p_start is null or p_end is null or p_end <= p_start then
      raise exception 'Choose a start and end time for this job';
    end if;
    if not exists (select 1 from public.profiles where id = p_operator_id and role = 'operator') then
      raise exception 'That person is not a machine operator';
    end if;

    delete from public.bookings where request_id = p_request_id;
    begin
      insert into public.bookings (request_id, machine_id, during)
      values (p_request_id, v_req.machine_id, tstzrange(p_start, p_end, '[)'));
    exception when exclusion_violation then
      raise exception 'The machine is already booked during that time';
    end;

    update public.requests
       set status = 'scheduled', operator_id = p_operator_id,
           scheduled_start = p_start, scheduled_end = p_end,
           incharge_note = nullif(trim(p_note), ''),
           reviewed_by = auth.uid(), reviewed_at = now()
     where id = p_request_id returning * into v_row;

  elsif p_decision in ('reject', 'changes') then
    if coalesce(trim(p_note), '') = '' then raise exception 'Add a note so the student knows why'; end if;
    delete from public.bookings where request_id = p_request_id;
    update public.requests
       set status = case when p_decision = 'reject' then 'rejected'::public.request_status
                         else 'changes_requested'::public.request_status end,
           incharge_note = trim(p_note), operator_id = null,
           scheduled_start = null, scheduled_end = null,
           reviewed_by = auth.uid(), reviewed_at = now()
     where id = p_request_id returning * into v_row;
  else
    raise exception 'Unknown decision %', p_decision;
  end if;
  return v_row;
end $$;

-- Student resubmits after the in-charge asked for changes.
create or replace function public.resubmit_request(
  p_request_id uuid, p_purpose text, p_material text, p_preferred_date date, p_est_hours numeric
) returns public.requests
language plpgsql security definer set search_path = '' as $$
declare v_row public.requests;
begin
  update public.requests
     set purpose = coalesce(nullif(trim(p_purpose), ''), purpose),
         material = nullif(trim(p_material), ''),
         preferred_date = p_preferred_date, est_hours = p_est_hours,
         status = 'pending_approval'
   where id = p_request_id and student_id = auth.uid() and status = 'changes_requested'
  returning * into v_row;
  if not found then raise exception 'This request is not waiting for changes'; end if;
  return v_row;
end $$;

-- Operator starts or completes a job assigned to them.
create or replace function public.operator_update_job(
  p_request_id uuid, p_action text, p_note text default null   -- 'start' | 'complete'
) returns public.requests
language plpgsql security definer set search_path = '' as $$
declare v_req public.requests; v_row public.requests;
begin
  select * into v_req from public.requests where id = p_request_id for update;
  if not found then raise exception 'Job not found'; end if;
  if v_req.operator_id is distinct from auth.uid() and not public.is_incharge() then
    raise exception 'This job is not assigned to you';
  end if;

  if p_action = 'start' then
    if v_req.status <> 'scheduled' then raise exception 'Only scheduled jobs can be started'; end if;
    update public.requests set status = 'in_progress', started_at = now(),
           operator_note = coalesce(nullif(trim(p_note), ''), operator_note)
     where id = p_request_id returning * into v_row;
    update public.machines set status = 'in_use' where id = v_req.machine_id and status = 'available';
  elsif p_action = 'complete' then
    if v_req.status <> 'in_progress' then raise exception 'Only running jobs can be completed'; end if;
    update public.requests set status = 'completed', completed_at = now(),
           operator_note = coalesce(nullif(trim(p_note), ''), operator_note)
     where id = p_request_id returning * into v_row;
    -- Free the machine unless another job is still running on it.
    update public.machines set status = 'available'
     where id = v_req.machine_id and status = 'in_use'
       and not exists (select 1 from public.requests
                        where machine_id = v_req.machine_id and status = 'in_progress');
  else
    raise exception 'Unknown action %', p_action;
  end if;
  return v_row;
end $$;

-- Operator (for their machines) or in-charge (any machine) sets machine status.
create or replace function public.set_machine_status(
  p_machine_id uuid, p_status public.machine_status, p_note text default null
) returns public.machines
language plpgsql security definer set search_path = '' as $$
declare v_row public.machines;
begin
  if not (public.is_incharge() or exists (
      select 1 from public.machine_operators
       where machine_id = p_machine_id and operator_id = auth.uid())) then
    raise exception 'You are not assigned to this machine';
  end if;
  update public.machines set status = p_status, status_note = nullif(trim(p_note), '')
   where id = p_machine_id returning * into v_row;
  return v_row;
end $$;

-- In-charge gives a signed-up user the operator role (or takes it away).
create or replace function public.set_staff_role(p_email text, p_role public.user_role)
returns public.profiles
language plpgsql security definer set search_path = '' as $$
declare v_row public.profiles;
begin
  if not public.is_incharge() then raise exception 'Only the workshop in-charge can manage staff'; end if;
  if p_role not in ('operator', 'student') then raise exception 'You can only add or remove operators here'; end if;
  update public.profiles set role = p_role
   where lower(email) = lower(trim(p_email)) and role in ('student', 'operator')
  returning * into v_row;
  if not found then raise exception 'No student or operator account uses that email. Ask them to sign up first.'; end if;
  if p_role = 'student' then delete from public.machine_operators where operator_id = v_row.id; end if;
  return v_row;
end $$;

-- Lock the functions down to signed-in users.
revoke execute on function public.submit_request(uuid, text, text, text, integer, text, date, numeric) from public, anon;
revoke execute on function public.cancel_request(uuid) from public, anon;
revoke execute on function public.review_request(uuid, text, text, uuid, timestamptz, timestamptz) from public, anon;
revoke execute on function public.resubmit_request(uuid, text, text, date, numeric) from public, anon;
revoke execute on function public.operator_update_job(uuid, text, text) from public, anon;
revoke execute on function public.set_machine_status(uuid, public.machine_status, text) from public, anon;
revoke execute on function public.set_staff_role(text, public.user_role) from public, anon;
grant execute on function public.submit_request(uuid, text, text, text, integer, text, date, numeric) to authenticated;
grant execute on function public.cancel_request(uuid) to authenticated;
grant execute on function public.review_request(uuid, text, text, uuid, timestamptz, timestamptz) to authenticated;
grant execute on function public.resubmit_request(uuid, text, text, date, numeric) to authenticated;
grant execute on function public.operator_update_job(uuid, text, text) to authenticated;
grant execute on function public.set_machine_status(uuid, public.machine_status, text) to authenticated;
grant execute on function public.set_staff_role(text, public.user_role) to authenticated;

-- ---------------------------------------------------------------------
-- Realtime: all three pages update live from these tables.
-- ---------------------------------------------------------------------
do $$ begin
  alter publication supabase_realtime add table public.machines;
exception when duplicate_object then null; end $$;
do $$ begin
  alter publication supabase_realtime add table public.requests;
exception when duplicate_object then null; end $$;
do $$ begin
  alter publication supabase_realtime add table public.bookings;
exception when duplicate_object then null; end $$;
do $$ begin
  alter publication supabase_realtime add table public.machine_operators;
exception when duplicate_object then null; end $$;

-- Students may see the name of the operator running their job.
-- (Defined after requests.operator_id exists.)
drop policy if exists profiles_read_my_operator on public.profiles;
create or replace function public.is_my_operator(p_profile_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.requests
                  where student_id = (select auth.uid()) and operator_id = p_profile_id)
$$;
create policy profiles_read_my_operator on public.profiles
  for select to authenticated using (public.is_my_operator(id));

-- The original requests/approvals policies referenced each other, which
-- Postgres rejects as infinite recursion. Route the approvals check through
-- a security definer helper instead.
create or replace function public.owns_request(p_request_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.requests
                  where id = p_request_id and student_id = (select auth.uid()))
$$;
create or replace function public.approves_request(p_request_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.approvals
                  where request_id = p_request_id and approver_id = (select auth.uid()))
$$;
drop policy if exists approvals_read on public.approvals;
create policy approvals_read on public.approvals for select to authenticated
  using (approver_id = (select auth.uid()) or public.has_role('admin') or public.owns_request(request_id));
drop policy if exists requests_read on public.requests;
create policy requests_read on public.requests for select to authenticated
  using (student_id = (select auth.uid()) or guide_id = (select auth.uid())
         or public.has_role('admin') or public.approves_request(id)
         or exists (select 1 from public.facilities f
                     where f.id = requests.facility_id and f.in_charge_id = (select auth.uid())));
