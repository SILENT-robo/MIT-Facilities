-- Faculty approval stage.
-- Flow: student submits -> faculty_review (their faculty guide) ->
--       pending_approval (workshop in-charge) -> scheduled -> in_progress -> completed.

alter table public.requests
  add column if not exists faculty_note text,
  add column if not exists faculty_reviewed_at timestamptz;

create index if not exists requests_guide_idx on public.requests (guide_id);

-- ---------------------------------------------------------------------
-- Helpers and read access
-- ---------------------------------------------------------------------
create or replace function public.is_faculty()
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.profiles where id = (select auth.uid()) and role = 'faculty')
$$;

-- A faculty member may read the profile of a student whose request they guide.
create or replace function public.is_my_student(p_profile_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.requests
                  where guide_id = (select auth.uid()) and student_id = p_profile_id)
$$;

drop policy if exists profiles_read_faculty on public.profiles;
create policy profiles_read_faculty on public.profiles
  for select to authenticated using (role = 'faculty');

drop policy if exists profiles_read_my_students on public.profiles;
create policy profiles_read_my_students on public.profiles
  for select to authenticated using (public.is_my_student(id));

-- requests_read already lets the guide (guide_id) read the request.

-- ---------------------------------------------------------------------
-- Student submits: now names a faculty guide, and starts at faculty_review.
-- ---------------------------------------------------------------------
drop function if exists public.submit_request(uuid, text, text, text, integer, text, date, numeric);

create or replace function public.submit_request(
  p_machine_id uuid, p_guide_id uuid, p_title text, p_purpose text, p_material text,
  p_quantity integer, p_preferred_date date, p_est_hours numeric
) returns public.requests
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_facility uuid;
  v_guide_name text;
  v_row public.requests;
begin
  if v_uid is null then raise exception 'Sign in to submit a request'; end if;
  if coalesce(trim(p_title), '') = '' then raise exception 'Give your job a title'; end if;
  if coalesce(trim(p_purpose), '') = '' then raise exception 'Describe what you need made'; end if;
  if p_preferred_date is not null and p_preferred_date < current_date then
    raise exception 'Preferred date cannot be in the past';
  end if;

  select full_name into v_guide_name from public.profiles where id = p_guide_id and role = 'faculty';
  if not found then raise exception 'Choose your faculty guide from the list'; end if;

  select facility_id into v_facility from public.machines
   where id = p_machine_id and active and status in ('available', 'in_use');
  if not found then raise exception 'That machine is not accepting requests'; end if;

  insert into public.requests (student_id, facility_id, machine_id, guide_id, faculty_guide, title, purpose,
    material, quantity, preferred_date, est_hours, status)
  values (v_uid, v_facility, p_machine_id, p_guide_id, v_guide_name, trim(p_title), trim(p_purpose),
    nullif(trim(p_material), ''), p_quantity, p_preferred_date, p_est_hours, 'faculty_review')
  returning * into v_row;
  return v_row;
end $$;

-- ---------------------------------------------------------------------
-- Faculty decision: approve (on to the in-charge), ask for changes, or reject.
-- ---------------------------------------------------------------------
create or replace function public.faculty_review_request(
  p_request_id uuid, p_decision text, p_note text default null   -- 'approve' | 'changes' | 'reject'
) returns public.requests
language plpgsql security definer set search_path = '' as $$
declare v_req public.requests; v_row public.requests;
begin
  select * into v_req from public.requests where id = p_request_id for update;
  if not found then raise exception 'Request not found'; end if;
  if v_req.guide_id is distinct from auth.uid() then
    raise exception 'Only the faculty guide named on this request can review it';
  end if;
  if v_req.status <> 'faculty_review' then
    raise exception 'This request is not waiting for faculty approval';
  end if;
  if p_decision in ('changes', 'reject') and coalesce(trim(p_note), '') = '' then
    raise exception 'Add a note so the student knows why';
  end if;

  update public.requests
     set status = case p_decision
                    when 'approve' then 'pending_approval'::public.request_status
                    when 'changes' then 'changes_requested'::public.request_status
                    when 'reject'  then 'rejected'::public.request_status
                  end,
         faculty_note = nullif(trim(p_note), ''),
         faculty_reviewed_at = now()
   where id = p_request_id and p_decision in ('approve', 'changes', 'reject')
  returning * into v_row;
  if not found then raise exception 'Unknown decision %', p_decision; end if;
  return v_row;
end $$;

-- ---------------------------------------------------------------------
-- Existing functions updated for the new stage.
-- ---------------------------------------------------------------------
create or replace function public.cancel_request(p_request_id uuid)
returns public.requests
language plpgsql security definer set search_path = '' as $$
declare v_row public.requests;
begin
  update public.requests set status = 'cancelled'
   where id = p_request_id and student_id = auth.uid()
     and status in ('faculty_review', 'pending_approval', 'changes_requested', 'scheduled')
  returning * into v_row;
  if not found then raise exception 'This request can no longer be cancelled'; end if;
  delete from public.bookings where request_id = p_request_id;
  return v_row;
end $$;

-- Resubmitting goes back to the faculty guide first.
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
         status = case when guide_id is not null then 'faculty_review'::public.request_status
                       else 'pending_approval'::public.request_status end
   where id = p_request_id and student_id = auth.uid() and status = 'changes_requested'
  returning * into v_row;
  if not found then raise exception 'This request is not waiting for changes'; end if;
  return v_row;
end $$;

-- In-charge reviews only requests that faculty has passed on (or already scheduled).
create or replace function public.review_request(
  p_request_id uuid, p_decision text, p_note text,
  p_operator_id uuid default null, p_start timestamptz default null, p_end timestamptz default null
) returns public.requests
language plpgsql security definer set search_path = '' as $$
declare v_req public.requests; v_row public.requests;
begin
  if not public.is_incharge() then raise exception 'Only the workshop in-charge can review requests'; end if;
  select * into v_req from public.requests where id = p_request_id for update;
  if not found then raise exception 'Request not found'; end if;
  if v_req.status not in ('pending_approval', 'scheduled') then
    raise exception 'This request is not waiting for the in-charge';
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

-- In-charge can now also grant the faculty role.
create or replace function public.set_staff_role(p_email text, p_role public.user_role)
returns public.profiles
language plpgsql security definer set search_path = '' as $$
declare v_row public.profiles;
begin
  if not public.is_incharge() then raise exception 'Only the workshop in-charge can manage staff'; end if;
  if p_role not in ('operator', 'faculty', 'student') then
    raise exception 'You can only add or remove operators and faculty here';
  end if;
  update public.profiles set role = p_role
   where lower(email) = lower(trim(p_email)) and role in ('student', 'operator', 'faculty')
  returning * into v_row;
  if not found then raise exception 'No student, operator or faculty account uses that email. Ask them to sign up first.'; end if;
  if p_role <> 'operator' then delete from public.machine_operators where operator_id = v_row.id; end if;
  return v_row;
end $$;

revoke execute on function public.submit_request(uuid, uuid, text, text, text, integer, date, numeric) from public, anon;
revoke execute on function public.faculty_review_request(uuid, text, text) from public, anon;
grant execute on function public.submit_request(uuid, uuid, text, text, text, integer, date, numeric) to authenticated;
grant execute on function public.faculty_review_request(uuid, text, text) to authenticated;
