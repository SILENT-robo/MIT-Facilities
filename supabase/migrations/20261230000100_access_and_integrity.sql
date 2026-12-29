-- Access and integrity: who can do what, and bookings that cannot contradict
-- each other. Deploy together with the matching front end, because direct table
-- writes the old pages used (machines, machine_operators) are closed here.
--
--  1. booking_rules     every limit in one place, changeable without new code
--  2. audit_log         who changed which role, machine, operator or request
--  3. role helpers      two-step sign-in aware, used by every policy
--  4. sign-up           college addresses only
--  5. faculty access    a removal sticks until the in-charge undoes it
--  6. profiles          registration numbers unique and locked; narrower reads
--  7. requests          size limits, re-checked roles, no lost requests
--  8. bookings          operators and broken machines cannot be double-booked
--  9. machines/staff    changed only through checked functions
-- 10. class groups      narrower roster, re-checked role
-- 11. grants            no direct writes; deny by default for new objects

-- =====================================================================
-- 1. Rules
-- =====================================================================
create table if not exists public.booking_rules (
  id boolean primary key default true check (id),
  allowed_email_domains text[] not null default array['learner.manipal.edu', 'manipal.edu'],
  allowed_emails text[] not null default '{}',          -- single exceptions, lower case
  require_staff_mfa boolean not null default false,     -- true: staff must use two-step sign-in
  max_open_per_student integer not null default 3 check (max_open_per_student between 1 and 50),
  max_requests_per_day integer not null default 10 check (max_requests_per_day between 1 and 100),
  booking_horizon_days integer not null default 30 check (booking_horizon_days between 1 and 365),
  late_cancel_hours integer not null default 24 check (late_cancel_hours between 0 and 168),
  no_show_grace_minutes integer not null default 15 check (no_show_grace_minutes between 0 and 240),
  early_start_minutes integer not null default 30 check (early_start_minutes between 0 and 1440),
  open_time time not null default '09:00',
  close_time time not null default '17:00',
  closed_weekdays integer[] not null default array[0],  -- 0 = Sunday
  updated_at timestamptz not null default now(),
  check (close_time > open_time)
);
insert into public.booking_rules (id) values (true) on conflict (id) do nothing;
alter table public.booking_rules enable row level security;
-- No policies: read through the functions below.

-- =====================================================================
-- 2. Audit log. Written by triggers, so changes made by hand in SQL show up too.
-- =====================================================================
create table if not exists public.audit_log (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  actor_id uuid,              -- no foreign key: the record outlives the account
  actor_email text,
  action text not null,
  subject_type text not null,
  subject_id uuid,
  detail jsonb not null default '{}'::jsonb
);
create index if not exists audit_log_at_idx on public.audit_log (at desc);
create index if not exists audit_log_subject_idx on public.audit_log (subject_id);
alter table public.audit_log enable row level security;

create or replace function public.write_audit(p_action text, p_type text, p_subject uuid, p_detail jsonb)
returns void language sql security definer set search_path = '' as $$
  insert into public.audit_log (actor_id, actor_email, action, subject_type, subject_id, detail)
  select auth.uid(), (select email from public.profiles where id = auth.uid()), p_action, p_type, p_subject, p_detail
$$;

create or replace function public.audit_profile()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.role is distinct from old.role then
    perform public.write_audit('role_changed', 'profile', new.id,
      jsonb_build_object('email', new.email, 'from', old.role, 'to', new.role));
  end if;
  if new.reg_no is distinct from old.reg_no then
    perform public.write_audit('reg_no_changed', 'profile', new.id,
      jsonb_build_object('email', new.email, 'from', old.reg_no, 'to', new.reg_no));
  end if;
  return null;
end $$;
drop trigger if exists profiles_audit on public.profiles;
create trigger profiles_audit after update on public.profiles
  for each row execute function public.audit_profile();

create or replace function public.audit_machine()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    perform public.write_audit('machine_added', 'machine', new.id, jsonb_build_object('code', new.code));
  elsif new.status is distinct from old.status or new.active is distinct from old.active then
    perform public.write_audit('machine_changed', 'machine', new.id, jsonb_build_object('code', new.code,
      'status_from', old.status, 'status_to', new.status, 'active_from', old.active, 'active_to', new.active,
      'note', new.status_note));
  end if;
  return null;
end $$;
drop trigger if exists machines_audit on public.machines;
create trigger machines_audit after insert or update on public.machines
  for each row execute function public.audit_machine();

create or replace function public.audit_machine_operator()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    perform public.write_audit('operator_assigned', 'machine', new.machine_id, jsonb_build_object('operator_id', new.operator_id));
  else
    perform public.write_audit('operator_unassigned', 'machine', old.machine_id, jsonb_build_object('operator_id', old.operator_id));
  end if;
  return null;
end $$;
drop trigger if exists machine_operators_audit on public.machine_operators;
create trigger machine_operators_audit after insert or delete on public.machine_operators
  for each row execute function public.audit_machine_operator();

create or replace function public.audit_request()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    perform public.write_audit('request_sent', 'request', new.id, jsonb_build_object('ref', new.ref_code, 'to', new.status));
  elsif new.status is distinct from old.status or new.operator_id is distinct from old.operator_id
     or new.guide_id is distinct from old.guide_id
     or new.scheduled_start is distinct from old.scheduled_start or new.scheduled_end is distinct from old.scheduled_end then
    perform public.write_audit('request_changed', 'request', new.id, jsonb_build_object('ref', new.ref_code,
      'from', old.status, 'to', new.status, 'operator_id', new.operator_id, 'guide_id', new.guide_id,
      'start', new.scheduled_start, 'end', new.scheduled_end));
  end if;
  return null;
end $$;
drop trigger if exists requests_audit on public.requests;
create trigger requests_audit after insert or update on public.requests
  for each row execute function public.audit_request();

-- =====================================================================
-- 3. Role helpers. A session counts as staff only if it has passed two-step
--    sign-in whenever that person has set it up (or the rules demand it).
-- =====================================================================
create or replace function public.mfa_ok()
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce((select auth.jwt()) ->> 'aal', 'aal1') = 'aal2'
      or (not coalesce((select require_staff_mfa from public.booking_rules), false)
          and not exists (select 1 from auth.mfa_factors
                           where user_id = (select auth.uid()) and status = 'verified'))
$$;

create or replace function public.is_staff()
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.profiles
                  where id = (select auth.uid()) and role in ('incharge', 'operator', 'admin')) and public.mfa_ok()
$$;
create or replace function public.is_incharge()
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.profiles
                  where id = (select auth.uid()) and role in ('incharge', 'admin')) and public.mfa_ok()
$$;
create or replace function public.is_operator()
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.profiles
                  where id = (select auth.uid()) and role = 'operator') and public.mfa_ok()
$$;
create or replace function public.is_faculty()
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.profiles
                  where id = (select auth.uid()) and role = 'faculty') and public.mfa_ok()
$$;

drop policy if exists audit_log_read on public.audit_log;
create policy audit_log_read on public.audit_log for select to authenticated using (public.is_incharge());

-- =====================================================================
-- 4. Sign-up: college addresses only. Enforced on auth.users itself, so it
--    holds for every way of creating an account. Existing accounts are untouched.
-- =====================================================================
create or replace function public.signup_email_allowed(p_email text)
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce((
    select lower(trim(p_email)) = any (r.allowed_emails)
        or (lower(trim(p_email)) ~ '^[^@[:space:]]+@[^@[:space:]]+$'
            and split_part(lower(trim(p_email)), '@', 2) = any (r.allowed_email_domains))
      from public.booking_rules r), false)
$$;

create or replace function public.enforce_signup_email()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'UPDATE' and lower(new.email) is not distinct from lower(old.email) then return new; end if;
  if not public.signup_email_allowed(new.email) then
    raise exception 'Use your Manipal college email address';
  end if;
  return new;
end $$;
drop trigger if exists enforce_signup_email on auth.users;
create trigger enforce_signup_email before insert or update of email on auth.users
  for each row execute function public.enforce_signup_email();

-- Keep profiles.email in step when someone changes their sign-in address.
create or replace function public.sync_profile_email()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  update public.profiles set email = new.email where id = new.id and email is distinct from new.email;
  return null;
end $$;
drop trigger if exists sync_profile_email on auth.users;
create trigger sync_profile_email after update of email on auth.users
  for each row when (old.email is distinct from new.email) execute function public.sync_profile_email();

-- =====================================================================
-- 5. Faculty access
-- =====================================================================
alter table public.profiles add column if not exists faculty_revoked_at timestamptz;

-- Promote only when the address was proven by a confirmation or invite email.
-- If "Confirm email" is ever switched off, accounts are confirmed without any
-- email being sent, and this then promotes nobody.
create or replace function public.claim_faculty_role(p_user uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  update public.profiles p set role = 'faculty'
   where p.id = p_user and p.role = 'student' and p.faculty_revoked_at is null
     and exists (select 1 from public.faculty_directory d where d.email = lower(p.email))
     and exists (select 1 from auth.users u
                  where u.id = p_user and lower(u.email) = lower(p.email)
                    and u.email_confirmed_at is not null
                    and coalesce(u.confirmation_sent_at, u.invited_at) is not null);
end $$;

-- Claims happen once, when the account is created or confirmed. A later role
-- change never re-claims; it only links requests to a newly added guide.
create or replace function public.profiles_faculty_sync()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' and new.role = 'student' then
    perform public.claim_faculty_role(new.id);
  elsif new.role = 'faculty' and (tg_op = 'INSERT' or old.role is distinct from 'faculty') then
    perform public.link_faculty_requests(new.id);
  end if;
  return null;
end $$;
drop trigger if exists profiles_faculty_sync on public.profiles;
create trigger profiles_faculty_sync after insert or update of role on public.profiles
  for each row execute function public.profiles_faculty_sync();

-- Works out who the student means, and refuses people who cannot approve.
create or replace function public.resolve_guide(
  p_guide_id uuid, p_guide_email text, p_student uuid,
  out guide_id uuid, out guide_name text, out guide_email text
) language plpgsql stable security definer set search_path = '' as $$
declare v_email text := lower(nullif(trim(p_guide_email), ''));
begin
  if p_guide_id is not null then
    select p.id, coalesce(p.full_name, p.email), lower(p.email) into guide_id, guide_name, guide_email
      from public.profiles p where p.id = p_guide_id and p.role = 'faculty';
  elsif v_email is not null then
    select p.id, coalesce(p.full_name, p.email), lower(p.email) into guide_id, guide_name, guide_email
      from public.profiles p where lower(p.email) = v_email and p.role = 'faculty';
    if guide_id is null then
      if exists (select 1 from public.profiles p where lower(p.email) = v_email and p.faculty_revoked_at is not null) then
        raise exception 'That professor is not approving requests on the portal. Choose another faculty guide';
      end if;
      select d.name, d.email into guide_name, guide_email from public.faculty_directory d where d.email = v_email;
    end if;
  end if;
  if guide_email is null then raise exception 'Choose your faculty guide from the list'; end if;
  if guide_id = p_student or guide_email = (select lower(p.email) from public.profiles p where p.id = p_student) then
    raise exception 'You cannot name yourself as faculty guide';
  end if;
end $$;

-- =====================================================================
-- 6. Profiles
-- =====================================================================
create or replace function public.guard_profile()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  new.full_name := nullif(trim(new.full_name), '');
  if tg_op = 'INSERT' then new.full_name := left(new.full_name, 120); end if;  -- never block a sign-up
  if length(new.full_name) > 120 then raise exception 'That name is too long'; end if;
  if length(new.department) > 120 then raise exception 'That department name is too long'; end if;
  if length(new.class_name) > 60 then raise exception 'That class name is too long'; end if;

  if tg_op = 'INSERT' or new.reg_no is distinct from old.reg_no then
    new.reg_no := nullif(upper(regexp_replace(coalesce(new.reg_no, ''), '\s', '', 'g')), '');
    if tg_op = 'UPDATE' and new.reg_no is not distinct from upper(regexp_replace(old.reg_no, '\s', '', 'g')) then
      return new;  -- only spacing or case changed
    end if;
    if tg_op = 'UPDATE' and nullif(trim(old.reg_no), '') is not null
       and auth.uid() is not null and not public.is_incharge() then
      raise exception 'Your registration number is already set. Ask the workshop in-charge to correct it';
    end if;
    if new.reg_no is not null then
      if new.reg_no !~ '^[A-Z0-9/-]{4,20}$' then
        raise exception 'Enter your registration number as printed on your ID card';
      end if;
      -- One at a time per number, so two people cannot take it together.
      perform pg_advisory_xact_lock(hashtextextended('reg_no:' || new.reg_no, 0));
      if exists (select 1 from public.profiles
                  where id <> new.id and upper(regexp_replace(reg_no, '\s', '', 'g')) = new.reg_no) then
        raise exception 'Another account already uses that registration number. Ask the workshop in-charge to sort it out';
      end if;
    end if;
  end if;
  return new;
end $$;
drop trigger if exists profiles_guard on public.profiles;
create trigger profiles_guard before insert or update of full_name, department, class_name, reg_no on public.profiles
  for each row execute function public.guard_profile();

create or replace function public.set_student_reg_no(p_email text, p_reg_no text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_incharge() then raise exception 'Only the workshop in-charge can change registration numbers'; end if;
  update public.profiles set reg_no = p_reg_no where lower(email) = lower(trim(p_email)) and role = 'student';
  if not found then raise exception 'No student account uses that email'; end if;
end $$;

-- Reads: yourself; the in-charge sees everyone; everyone else sees only the
-- people on requests they are part of.
create or replace function public.is_my_operator(p_profile_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.requests where student_id = (select auth.uid()) and operator_id = p_profile_id)
$$;
create or replace function public.is_my_guide(p_profile_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.requests where student_id = (select auth.uid()) and guide_id = p_profile_id)
$$;
create or replace function public.is_my_student(p_profile_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select public.is_faculty() and exists (select 1 from public.requests
    where guide_id = (select auth.uid()) and student_id = p_profile_id)
$$;
create or replace function public.is_on_my_job(p_profile_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select public.is_operator() and exists (select 1 from public.requests
    where operator_id = (select auth.uid()) and p_profile_id in (student_id, guide_id))
$$;

drop policy if exists profiles_read_own_or_staff on public.profiles;
drop policy if exists profiles_read_faculty on public.profiles;
drop policy if exists profiles_read_students_for_faculty on public.profiles;
drop policy if exists profiles_read_own_or_incharge on public.profiles;
create policy profiles_read_own_or_incharge on public.profiles for select to authenticated
  using (id = (select auth.uid()) or public.is_incharge());
drop policy if exists profiles_read_my_guide on public.profiles;
create policy profiles_read_my_guide on public.profiles for select to authenticated using (public.is_my_guide(id));
drop policy if exists profiles_read_on_my_job on public.profiles;
create policy profiles_read_on_my_job on public.profiles for select to authenticated using (public.is_on_my_job(id));
-- profiles_read_my_operator and profiles_read_my_students stay as they are.

create or replace function public.list_faculty()
returns table (id uuid, full_name text, email text, department text)
language sql stable security definer set search_path = '' as $$
  select p.id, p.full_name, p.email, p.department from public.profiles p
   where p.role = 'faculty' and (select auth.uid()) is not null order by p.full_name
$$;

-- =====================================================================
-- 7. Requests
-- =====================================================================
alter table public.requests add column if not exists late_cancel boolean not null default false;

-- NOT VALID: old rows are left alone, new and changed rows must fit.
do $$
declare c record;
begin
  for c in select * from (values
    ('requests_title_len',    'length(title) <= 160'),
    ('requests_purpose_len',  'length(purpose) <= 5000'),
    ('requests_material_len', 'length(material) <= 500'),
    ('requests_quantity_ok',  'quantity between 1 and 10000'),
    ('requests_hours_ok',     'est_hours > 0 and est_hours <= 99'),
    ('requests_notes_len',    'length(faculty_note) <= 2000 and length(incharge_note) <= 2000 and length(operator_note) <= 2000')
  ) as v(name, body)
  loop
    execute format('alter table public.requests drop constraint if exists %I', c.name);
    execute format('alter table public.requests add constraint %I check (%s) not valid', c.name, c.body);
  end loop;
end $$;

-- Deleting an account must not silently delete its job history.
alter table public.requests drop constraint if exists requests_student_id_fkey;
alter table public.requests add constraint requests_student_id_fkey
  foreign key (student_id) references public.profiles (id) on delete restrict;

-- Shared input checks with readable messages.
create or replace function public.check_request_input(
  p_purpose text, p_material text, p_quantity integer, p_preferred_date date, p_est_hours numeric, p_file_url text
) returns void language plpgsql stable security definer set search_path = '' as $$
declare
  v_today date := (now() at time zone 'Asia/Kolkata')::date;
  v_horizon integer := (select booking_horizon_days from public.booking_rules);
begin
  if length(p_purpose) > 5000 then raise exception 'Shorten the description to 5000 characters or fewer'; end if;
  if length(p_material) > 500 then raise exception 'Shorten the material details to 500 characters or fewer'; end if;
  if p_quantity is not null and p_quantity not between 1 and 10000 then
    raise exception 'Quantity must be between 1 and 10000';
  end if;
  if p_est_hours is not null and not (p_est_hours > 0 and p_est_hours <= 99) then
    raise exception 'Estimated hours must be between 0.5 and 99';
  end if;
  if p_preferred_date < v_today then raise exception 'Preferred date cannot be in the past'; end if;
  if p_preferred_date > v_today + v_horizon then
    raise exception 'Choose a preferred date within the next % days', v_horizon;
  end if;
  if nullif(trim(p_file_url), '') is not null
     and (trim(p_file_url) !~* '^https://[^/@[:space:]]+(/[^[:space:]]*)?$' or length(trim(p_file_url)) > 2000) then
    raise exception 'The file link must be a full address starting with https://';
  end if;
end $$;

create or replace function public.submit_request(
  p_machine_id uuid, p_guide_id uuid, p_title text, p_purpose text, p_material text,
  p_quantity integer, p_preferred_date date, p_est_hours numeric,
  p_file_url text default null, p_file_name text default null, p_guide_email text default null
) returns public.requests
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_me public.profiles;
  v_rules public.booking_rules;
  v_facility uuid;
  v_guide record;
  v_url text := nullif(trim(p_file_url), '');
  v_row public.requests;
begin
  if v_uid is null then raise exception 'Sign in to submit a request'; end if;
  -- Locks the student's row, so two requests sent together cannot both slip under a limit.
  select * into v_me from public.profiles where id = v_uid for update;
  if v_me.role is distinct from 'student' then raise exception 'Only student accounts can send requests'; end if;
  if nullif(trim(v_me.reg_no), '') is null then
    raise exception 'Add your registration number to your details first';
  end if;
  if coalesce(trim(p_title), '') = '' then raise exception 'Give your job a title'; end if;
  if length(trim(p_title)) > 160 then raise exception 'Shorten the title to 160 characters or fewer'; end if;
  if coalesce(trim(p_purpose), '') = '' then raise exception 'Describe what you need made'; end if;
  perform public.check_request_input(p_purpose, p_material, p_quantity, p_preferred_date, p_est_hours, p_file_url);

  select * into v_rules from public.booking_rules;
  if (select count(*) from public.requests where student_id = v_uid
        and status in ('faculty_review', 'pending_approval', 'changes_requested', 'scheduled', 'in_progress'))
     >= v_rules.max_open_per_student then
    raise exception 'You already have % open requests. Finish or cancel one first', v_rules.max_open_per_student;
  end if;
  if exists (select 1 from public.requests where student_id = v_uid and machine_id = p_machine_id
        and status in ('faculty_review', 'pending_approval', 'changes_requested', 'scheduled', 'in_progress')) then
    raise exception 'You already have an open request for this machine';
  end if;
  if (select count(*) from public.requests where student_id = v_uid and created_at > now() - interval '1 day')
     >= v_rules.max_requests_per_day then
    raise exception 'You have sent a lot of requests today. Try again tomorrow';
  end if;

  select * into v_guide from public.resolve_guide(p_guide_id, p_guide_email, v_uid);

  select facility_id into v_facility from public.machines
   where id = p_machine_id and active and status in ('available', 'in_use');
  if not found then raise exception 'That machine is not accepting requests'; end if;

  insert into public.requests (student_id, facility_id, machine_id, guide_id, guide_email, faculty_guide, title, purpose,
    material, quantity, preferred_date, est_hours, status, file_url, file_name)
  values (v_uid, v_facility, p_machine_id, v_guide.guide_id, v_guide.guide_email, v_guide.guide_name, trim(p_title), trim(p_purpose),
    nullif(trim(p_material), ''), p_quantity, p_preferred_date, p_est_hours, 'faculty_review',
    v_url, case when v_url is null then null else left(nullif(trim(p_file_name), ''), 255) end)
  returning * into v_row;
  return v_row;
end $$;

drop function if exists public.resubmit_request(uuid, text, text, date, numeric, text, text);
create or replace function public.resubmit_request(
  p_request_id uuid, p_purpose text, p_material text, p_preferred_date date, p_est_hours numeric,
  p_file_url text default null, p_file_name text default null, p_guide_email text default null
) returns public.requests
language plpgsql security definer set search_path = '' as $$
declare v_req public.requests; v_row public.requests; v_guide record;
begin
  select * into v_req from public.requests where id = p_request_id and student_id = auth.uid() for update;
  if not found or v_req.status <> 'changes_requested' then raise exception 'This request is not waiting for changes'; end if;
  perform public.check_request_input(p_purpose, p_material, null, p_preferred_date, p_est_hours, p_file_url);
  -- The guide can only be changed when the old one can no longer approve.
  if v_req.guide_id is null and v_req.guide_email is null then
    select * into v_guide from public.resolve_guide(null, p_guide_email, auth.uid());
  else
    select * into v_guide from public.resolve_guide(v_req.guide_id, v_req.guide_email, auth.uid());
  end if;
  update public.requests
     set purpose = coalesce(nullif(trim(p_purpose), ''), purpose),
         material = nullif(trim(p_material), ''),
         preferred_date = p_preferred_date, est_hours = p_est_hours,
         file_url = case when p_file_url is null then file_url else nullif(trim(p_file_url), '') end,
         file_name = case when p_file_url is null then file_name
                          when nullif(trim(p_file_url), '') is null then null
                          else left(nullif(trim(p_file_name), ''), 255) end,
         guide_id = v_guide.guide_id, guide_email = v_guide.guide_email, faculty_guide = v_guide.guide_name,
         -- The job changed, so any earlier approval no longer stands.
         faculty_reviewed_at = null,
         status = 'faculty_review'
   where id = p_request_id returning * into v_row;
  return v_row;
end $$;

create or replace function public.cancel_request(p_request_id uuid)
returns public.requests
language plpgsql security definer set search_path = '' as $$
declare v_req public.requests; v_row public.requests;
begin
  select * into v_req from public.requests where id = p_request_id and student_id = auth.uid() for update;
  if not found or v_req.status not in ('faculty_review', 'pending_approval', 'changes_requested', 'scheduled') then
    raise exception 'This request can no longer be cancelled';
  end if;
  if v_req.status = 'scheduled' and v_req.scheduled_start <= now() then
    raise exception 'Your slot has already started. Speak to the operator or the workshop in-charge';
  end if;
  update public.requests
     set status = 'cancelled',
         late_cancel = (v_req.status = 'scheduled' and v_req.scheduled_start < now()
           + make_interval(hours => (select late_cancel_hours from public.booking_rules)))
   where id = p_request_id returning * into v_row;
  delete from public.bookings where request_id = p_request_id;
  return v_row;
end $$;

create or replace function public.faculty_review_request(
  p_request_id uuid, p_decision text, p_note text default null   -- 'approve' | 'changes' | 'reject'
) returns public.requests
language plpgsql security definer set search_path = '' as $$
declare v_req public.requests; v_row public.requests;
begin
  if not public.is_faculty() then raise exception 'Only faculty can review requests'; end if;
  if p_decision is null or p_decision not in ('approve', 'changes', 'reject') then raise exception 'Unknown decision %', p_decision; end if;
  if p_decision <> 'approve' and coalesce(trim(p_note), '') = '' then
    raise exception 'Add a note so the student knows why';
  end if;
  if length(p_note) > 2000 then raise exception 'Shorten the note to 2000 characters or fewer'; end if;
  -- "Not found" and "not yours" read the same, so ids cannot be probed.
  select * into v_req from public.requests where id = p_request_id and guide_id = auth.uid() for update;
  if not found then raise exception 'Only the faculty guide named on this request can review it'; end if;
  if v_req.status <> 'faculty_review' then raise exception 'This request is not waiting for faculty approval'; end if;

  update public.requests
     set status = case p_decision
                    when 'approve' then 'pending_approval'::public.request_status
                    when 'changes' then 'changes_requested'::public.request_status
                    else 'rejected'::public.request_status end,
         faculty_note = nullif(trim(p_note), ''),
         faculty_reviewed_at = now()
   where id = p_request_id returning * into v_row;
  return v_row;
end $$;

create or replace function public.reassign_guide(p_request_id uuid, p_guide_email text)
returns public.requests
language plpgsql security definer set search_path = '' as $$
declare v_req public.requests; v_row public.requests; v_guide record;
begin
  if not public.is_incharge() then raise exception 'Only the workshop in-charge can change a guide'; end if;
  select * into v_req from public.requests where id = p_request_id for update;
  if not found then raise exception 'Request not found'; end if;
  if v_req.status not in ('faculty_review', 'changes_requested') then
    raise exception 'The guide can only be changed before they have approved';
  end if;
  select * into v_guide from public.resolve_guide(null, p_guide_email, v_req.student_id);
  update public.requests set guide_id = v_guide.guide_id, guide_email = v_guide.guide_email, faculty_guide = v_guide.guide_name
   where id = p_request_id returning * into v_row;
  if v_row.status = 'faculty_review' and v_row.guide_id is distinct from v_req.guide_id then
    perform public.notify(v_row.guide_id, v_row.id, 'New request to approve: ' || coalesce(v_row.ref_code, '') || ' ' || coalesce(v_row.title, ''),
      'The workshop in-charge passed this request to you.', '#/faculty');
  end if;
  return v_row;
end $$;

-- Reads end when the role ends.
drop policy if exists requests_read on public.requests;
create policy requests_read on public.requests for select to authenticated
  using (student_id = (select auth.uid())
         or (guide_id = (select auth.uid()) and public.is_faculty()));
drop policy if exists requests_read_staff on public.requests;
create policy requests_read_staff on public.requests for select to authenticated
  using (public.is_incharge() or (operator_id = (select auth.uid()) and public.is_operator()));

-- =====================================================================
-- 8. Bookings
-- =====================================================================
alter table public.machines add column if not exists down_until timestamptz;
alter table public.bookings add column if not exists operator_id uuid references public.profiles (id) on delete set null;

-- Existing clashes keep a blank operator, so the rule below can always be added.
update public.bookings b set operator_id = r.operator_id
  from public.requests r
 where r.id = b.request_id and b.operator_id is null and r.operator_id is not null
   and not exists (select 1 from public.bookings b2 join public.requests r2 on r2.id = b2.request_id
                    where b2.id <> b.id and r2.operator_id = r.operator_id and b2.during && b.during);
create extension if not exists btree_gist with schema extensions;
do $$ begin
  alter table public.bookings add constraint bookings_operator_no_overlap
    exclude using gist (operator_id with =, during with &&) where (operator_id is not null);
exception when duplicate_object or duplicate_table then null; end $$;

-- Sends booked jobs back to the in-charge. p_until null = every job still to come.
create or replace function public.release_jobs(p_machine_id uuid, p_operator_id uuid, p_until timestamptz, p_reason text)
returns integer language plpgsql security definer set search_path = '' as $$
declare v_ids uuid[];
begin
  select array_agg(id) into v_ids from (
    select id from public.requests
     where status = 'scheduled'
       and (p_machine_id is null or machine_id = p_machine_id)
       and (p_operator_id is null or operator_id = p_operator_id)
       and (p_until is null or scheduled_start < p_until)
     order by id for update) q;
  if v_ids is null then return 0; end if;
  delete from public.bookings where request_id = any (v_ids);
  update public.requests
     set status = 'pending_approval', operator_id = null, scheduled_start = null, scheduled_end = null,
         incharge_note = left(p_reason, 2000)
   where id = any (v_ids);
  return cardinality(v_ids);
end $$;

-- Limits the in-charge can knowingly step over with p_override.
create or replace function public.check_booking_limits(p_request public.requests, p_start timestamptz, p_end timestamptz)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_rules public.booking_rules;
  v_from timestamp := p_start at time zone 'Asia/Kolkata'; v_to timestamp := p_end at time zone 'Asia/Kolkata';
begin
  select * into v_rules from public.booking_rules;
  if v_from::date <> v_to::date or v_from::time < v_rules.open_time or v_to::time > v_rules.close_time
     or extract(dow from v_from)::integer = any (v_rules.closed_weekdays) then
    raise exception 'That slot is outside workshop hours. Tick "Allow outside normal limits" if you mean it';
  end if;
end $$;

drop function if exists public.review_request(uuid, text, text, uuid, timestamptz, timestamptz);
create or replace function public.review_request(
  p_request_id uuid, p_decision text, p_note text,          -- 'approve' | 'reject' | 'changes'
  p_operator_id uuid default null, p_start timestamptz default null, p_end timestamptz default null,
  p_override boolean default false,                          -- allow outside opening hours
  p_seen_updated_at timestamptz default null                 -- refuse if the request changed since it was opened
) returns public.requests
language plpgsql security definer set search_path = '' as $$
declare
  v_req public.requests; v_row public.requests; v_machine public.machines; v_constraint text;
begin
  if not public.is_incharge() then raise exception 'Only the workshop in-charge can review requests'; end if;
  if length(p_note) > 2000 then raise exception 'Shorten the note to 2000 characters or fewer'; end if;
  select * into v_req from public.requests where id = p_request_id for update;
  if not found then raise exception 'Request not found'; end if;
  if v_req.status not in ('pending_approval', 'scheduled') then
    raise exception 'This request is not waiting for the in-charge';
  end if;
  if p_seen_updated_at is not null and v_req.updated_at is distinct from p_seen_updated_at then
    raise exception 'Someone else changed this request while you had it open. Close this and look at it again';
  end if;

  if p_decision = 'approve' then
    if p_operator_id is null then raise exception 'Choose an operator for this job'; end if;
    if p_start is null or p_end is null or p_end <= p_start then
      raise exception 'Choose a start and end time for this job';
    end if;
    if p_start < now() - interval '5 minutes' then raise exception 'That start time has already passed'; end if;
    if p_end - p_start > interval '7 days' then raise exception 'A booking cannot be longer than 7 days'; end if;
    if p_start > now() + interval '1 year' then raise exception 'That date is too far ahead'; end if;
    perform 1 from public.profiles where id = p_operator_id and role = 'operator' for share;
    if not found then raise exception 'That person is not a machine operator'; end if;

    -- Shared lock: the machine cannot be taken down while this is being booked.
    select * into v_machine from public.machines where id = v_req.machine_id for share;
    if not v_machine.active then raise exception 'This machine has been taken out of service'; end if;
    if v_machine.status in ('maintenance', 'out_of_service') and (v_machine.down_until is null or p_start < v_machine.down_until) then
      raise exception 'This machine is down. %', case when v_machine.down_until is null
        then 'Mark it available before booking it'
        else 'Choose a time after ' || to_char(v_machine.down_until at time zone 'Asia/Kolkata', 'DD Mon YYYY, HH12:MI AM') end;
    end if;

    if not coalesce(p_override, false) then perform public.check_booking_limits(v_req, p_start, p_end); end if;

    delete from public.bookings where request_id = p_request_id;
    begin
      insert into public.bookings (request_id, machine_id, operator_id, during)
      values (p_request_id, v_req.machine_id, p_operator_id, tstzrange(p_start, p_end, '[)'));
    exception when exclusion_violation then
      get stacked diagnostics v_constraint = constraint_name;
      if v_constraint = 'bookings_operator_no_overlap' then
        raise exception 'That operator already has another job during that time';
      end if;
      raise exception 'The machine is already booked during that time';
    end;
    update public.requests
       set status = 'scheduled', operator_id = p_operator_id, scheduled_start = p_start, scheduled_end = p_end,
           incharge_note = nullif(trim(p_note), ''), reviewed_by = auth.uid(), reviewed_at = now()
     where id = p_request_id returning * into v_row;
  elsif p_decision in ('reject', 'changes') then
    if coalesce(trim(p_note), '') = '' then raise exception 'Add a note so the student knows why'; end if;
    delete from public.bookings where request_id = p_request_id;
    update public.requests
       set status = case when p_decision = 'reject' then 'rejected'::public.request_status
                         else 'changes_requested'::public.request_status end,
           incharge_note = trim(p_note), operator_id = null, scheduled_start = null, scheduled_end = null,
           reviewed_by = auth.uid(), reviewed_at = now()
     where id = p_request_id returning * into v_row;
  else
    raise exception 'Unknown decision %', p_decision;
  end if;
  return v_row;
end $$;

create or replace function public.operator_update_job(
  p_request_id uuid, p_action text, p_note text default null   -- 'start' | 'complete' | 'stop'
) returns public.requests
language plpgsql security definer set search_path = '' as $$
declare v_req public.requests; v_row public.requests; v_machine public.machines; v_early integer;
begin
  if length(p_note) > 2000 then raise exception 'Shorten the note to 2000 characters or fewer'; end if;
  select * into v_req from public.requests where id = p_request_id
     and (public.is_incharge() or (operator_id = auth.uid() and public.is_operator())) for update;
  if not found then raise exception 'This job is not assigned to you'; end if;
  select * into v_machine from public.machines where id = v_req.machine_id for update;

  if p_action = 'start' then
    if v_req.status <> 'scheduled' then raise exception 'Only scheduled jobs can be started'; end if;
    select early_start_minutes into v_early from public.booking_rules;
    if v_req.scheduled_start > now() + make_interval(mins => v_early) then
      raise exception 'It is too early to start this job. You can start it % minutes before its slot', v_early;
    end if;
    if not v_machine.active or v_machine.status in ('maintenance', 'out_of_service') then
      raise exception 'This machine is marked as down. Mark it available before starting a job';
    end if;
    if exists (select 1 from public.requests where machine_id = v_req.machine_id and status = 'in_progress') then
      raise exception 'Another job is still running on this machine. Complete it first';
    end if;
    update public.requests set status = 'in_progress', started_at = now(),
           operator_note = coalesce(nullif(trim(p_note), ''), operator_note)
     where id = p_request_id returning * into v_row;
    update public.machines set status = 'in_use' where id = v_req.machine_id;
  elsif p_action in ('complete', 'stop') then
    if v_req.status <> 'in_progress' then raise exception 'Only running jobs can be %', case p_action when 'stop' then 'stopped' else 'completed' end; end if;
    if p_action = 'stop' and coalesce(trim(p_note), '') = '' then raise exception 'Add a note saying why the job stopped'; end if;
    -- Free whatever is left of the slot.
    delete from public.bookings where request_id = p_request_id and (p_action = 'stop' or upper(during) > now());
    if p_action = 'complete' then
      update public.requests set status = 'completed', completed_at = now(),
             operator_note = coalesce(nullif(trim(p_note), ''), operator_note)
       where id = p_request_id returning * into v_row;
    else
      -- Back to the in-charge for a new slot; it does not need approving again.
      update public.requests set status = 'pending_approval', started_at = null, operator_id = null,
             scheduled_start = null, scheduled_end = null, operator_note = trim(p_note)
       where id = p_request_id returning * into v_row;
    end if;
    update public.machines set status = 'available' where id = v_req.machine_id and status = 'in_use';
  else
    raise exception 'Unknown action %', p_action;
  end if;
  return v_row;
end $$;

create or replace function public.mark_no_show(p_request_id uuid, p_note text default null)
returns public.requests
language plpgsql security definer set search_path = '' as $$
declare v_req public.requests; v_row public.requests; v_grace integer := (select no_show_grace_minutes from public.booking_rules);
begin
  if length(p_note) > 2000 then raise exception 'Shorten the note to 2000 characters or fewer'; end if;
  select * into v_req from public.requests where id = p_request_id
     and (public.is_incharge() or (operator_id = auth.uid() and public.is_operator())) for update;
  if not found then raise exception 'Only the in-charge or the job''s operator can mark a no-show'; end if;
  if v_req.status <> 'scheduled' then raise exception 'Only a scheduled job that has not started can be a no-show'; end if;
  if v_req.scheduled_start > now() then raise exception 'The slot has not started yet'; end if;
  if v_req.scheduled_start + make_interval(mins => v_grace) > now() then
    raise exception 'Give the student % minutes from the start of the slot first', v_grace;
  end if;
  update public.requests
     set status = 'no_show', no_show_at = now(), no_show_by = auth.uid(),
         operator_note = coalesce(nullif(trim(p_note), ''), operator_note)
   where id = p_request_id returning * into v_row;
  delete from public.bookings where request_id = p_request_id and upper(during) > now();
  return v_row;
end $$;

-- =====================================================================
-- 9. Machines and staff
-- =====================================================================
drop function if exists public.set_machine_status(uuid, public.machine_status, text);
create or replace function public.set_machine_status(
  p_machine_id uuid, p_status public.machine_status, p_note text default null, p_until timestamptz default null
) returns public.machines
language plpgsql security definer set search_path = '' as $$
declare v_row public.machines; v_status public.machine_status := p_status; v_down boolean;
begin
  if not (public.is_incharge() or (public.is_operator() and exists (
      select 1 from public.machine_operators where machine_id = p_machine_id and operator_id = auth.uid()))) then
    raise exception 'You are not assigned to this machine';
  end if;
  if p_status is null then raise exception 'Choose a status'; end if;
  if length(p_note) > 300 then raise exception 'Shorten the note to 300 characters or fewer'; end if;
  v_down := p_status in ('maintenance', 'out_of_service');
  if v_down and p_until <= now() then raise exception 'The "back by" time must be in the future'; end if;

  select * into v_row from public.machines where id = p_machine_id for update;
  if not found then raise exception 'Machine not found'; end if;
  -- "In use" follows the jobs rather than being chosen by hand.
  if not v_down then
    v_status := case when exists (select 1 from public.requests where machine_id = p_machine_id and status = 'in_progress')
                     then 'in_use'::public.machine_status else 'available'::public.machine_status end;
  end if;
  update public.machines
     set status = v_status, status_note = nullif(trim(p_note), ''), down_until = case when v_down then p_until end
   where id = p_machine_id returning * into v_row;
  if v_down then
    perform public.release_jobs(p_machine_id, null, p_until,
      v_row.name || ' is down' || coalesce(': ' || v_row.status_note, '') || '. The in-charge will give this job a new slot.');
  end if;
  return v_row;
end $$;

create or replace function public.set_machine_active(p_machine_id uuid, p_active boolean)
returns public.machines
language plpgsql security definer set search_path = '' as $$
declare v_row public.machines;
begin
  if not public.is_incharge() then raise exception 'Only the workshop in-charge can change machines'; end if;
  if p_active is null then raise exception 'Choose whether the machine is in service'; end if;
  perform 1 from public.machines where id = p_machine_id for update;
  if not found then raise exception 'Machine not found'; end if;
  if not p_active and exists (select 1 from public.requests where machine_id = p_machine_id and status = 'in_progress') then
    raise exception 'A job is running on this machine. Complete or stop it first';
  end if;
  update public.machines set active = p_active where id = p_machine_id returning * into v_row;
  if not p_active then
    perform public.release_jobs(p_machine_id, null, null,
      v_row.name || ' was taken out of service. The in-charge will decide what happens to this job.');
  end if;
  return v_row;
end $$;

create or replace function public.add_machine(
  p_facility_id uuid, p_code text, p_name text, p_category text default null, p_description text default null
) returns public.machines
language plpgsql security definer set search_path = '' as $$
declare v_row public.machines; v_code text := upper(trim(p_code));
begin
  if not public.is_incharge() then raise exception 'Only the workshop in-charge can add machines'; end if;
  if coalesce(v_code, '') = '' or length(v_code) > 20 then raise exception 'Give the machine a code of up to 20 characters'; end if;
  if coalesce(trim(p_name), '') = '' or length(trim(p_name)) > 120 then raise exception 'Give the machine a name of up to 120 characters'; end if;
  if length(p_category) > 80 or length(p_description) > 1000 then raise exception 'Shorten the category or description'; end if;
  insert into public.machines (facility_id, code, name, category, description, sort_order)
  values (p_facility_id, v_code, trim(p_name), nullif(trim(p_category), ''), nullif(trim(p_description), ''), 500)
  returning * into v_row;
  return v_row;
exception when unique_violation then
  raise exception 'Another machine already uses the code %', v_code;
end $$;

create or replace function public.assign_operator(p_machine_id uuid, p_operator_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_incharge() then raise exception 'Only the workshop in-charge can assign operators'; end if;
  perform 1 from public.profiles where id = p_operator_id and role = 'operator' for share;
  if not found then raise exception 'That person is not a machine operator'; end if;
  insert into public.machine_operators (machine_id, operator_id) values (p_machine_id, p_operator_id) on conflict do nothing;
end $$;

create or replace function public.unassign_operator(p_machine_id uuid, p_operator_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_incharge() then raise exception 'Only the workshop in-charge can assign operators'; end if;
  delete from public.machine_operators where machine_id = p_machine_id and operator_id = p_operator_id;
end $$;

-- 'operator' or 'faculty' adds the role, 'student' removes it.
create or replace function public.set_staff_role(p_email text, p_role public.user_role)
returns public.profiles
language plpgsql security definer set search_path = '' as $$
declare v_old public.profiles; v_row public.profiles;
begin
  if not public.is_incharge() then raise exception 'Only the workshop in-charge can manage staff'; end if;
  if p_role is null or p_role not in ('operator', 'faculty', 'student') then
    raise exception 'You can only add or remove operators and faculty here';
  end if;
  select * into v_old from public.profiles
   where lower(email) = lower(trim(p_email)) and role in ('student', 'operator', 'faculty') for update;
  if not found then raise exception 'No student, operator or faculty account uses that email. Ask them to sign up first.'; end if;
  if p_role <> 'student' and not exists (select 1 from auth.users where id = v_old.id and email_confirmed_at is not null) then
    raise exception 'That person has not confirmed their email address yet';
  end if;

  if v_old.role = 'operator' and p_role <> 'operator' then
    if exists (select 1 from public.requests where operator_id = v_old.id and status = 'in_progress') then
      raise exception 'This operator has a job running. Complete or stop it first';
    end if;
    perform public.release_jobs(null, v_old.id, null, 'The operator for this job is no longer available. The in-charge will give it a new slot.');
    delete from public.machine_operators where operator_id = v_old.id;
  end if;
  if v_old.role = 'student' and p_role <> 'student' and exists (select 1 from public.requests
      where student_id = v_old.id and status in ('faculty_review', 'pending_approval', 'changes_requested', 'scheduled', 'in_progress')) then
    raise exception 'This person still has open requests as a student. Finish or cancel those first';
  end if;

  update public.profiles
     set role = p_role,
         faculty_revoked_at = case when p_role = 'faculty' then null
                                   when v_old.role = 'faculty' then now()
                                   else faculty_revoked_at end
   where id = v_old.id returning * into v_row;

  if v_old.role = 'faculty' and p_role <> 'faculty' then
    -- Requests they had not approved yet go back so the student can name someone else.
    update public.requests
       set status = 'changes_requested', guide_id = null, guide_email = null, faculty_reviewed_at = now(),
           faculty_note = 'Your faculty guide is no longer approving requests on the portal. Choose another guide and send this again.'
     where guide_id = v_old.id and status = 'faculty_review';
    update public.requests set guide_id = null, guide_email = null
     where guide_id = v_old.id and status = 'changes_requested';
  end if;
  return v_row;
end $$;

-- Tell the student when a booked or running job goes back to the in-charge.
create or replace function public.notify_job_released()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform public.notify(new.student_id, new.id,
    'Your slot was released: ' || coalesce(new.ref_code, 'Request') || ' ' || coalesce(new.title, ''),
    coalesce(case when old.status = 'in_progress' then new.operator_note else new.incharge_note end, 'The in-charge will give you a new slot.'),
    '#/student');
  if old.operator_id is distinct from auth.uid() then
    perform public.notify(old.operator_id, new.id,
      'Job taken off your list: ' || coalesce(new.ref_code, 'Request') || ' ' || coalesce(new.title, ''), null, '#/operator');
  end if;
  return null;
end $$;
drop trigger if exists requests_notify_released on public.requests;
create trigger requests_notify_released after update of status on public.requests
  for each row when (new.status = 'pending_approval' and old.status in ('scheduled', 'in_progress'))
  execute function public.notify_job_released();

-- =====================================================================
-- 10. Class groups
-- =====================================================================
create or replace function public.class_roster()
returns table (id uuid, full_name text, email text, reg_no text, department text, class_name text)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_faculty() then raise exception 'Only faculty can see the class list'; end if;
  return query select p.id, p.full_name, p.email, p.reg_no, p.department, p.class_name
    from public.profiles p where p.role = 'student' order by p.full_name;
end $$;

create or replace function public.owns_grouping(p_grouping_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select public.is_faculty() and exists (select 1 from public.class_groupings
    where id = p_grouping_id and faculty_id = (select auth.uid()))
$$;
drop policy if exists class_groupings_read on public.class_groupings;
create policy class_groupings_read on public.class_groupings for select to authenticated
  using ((faculty_id = (select auth.uid()) and public.is_faculty()) or public.is_incharge() or public.in_published_grouping(id));

create or replace function public.guard_grouping()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  -- auth.uid() is null only for work done by hand in SQL.
  if auth.uid() is not null and not public.is_faculty() then raise exception 'Only faculty can change class groups'; end if;
  if tg_op = 'DELETE' then return old; end if;
  if length(new.title) > 160 or length(new.class_name) > 60 then raise exception 'Shorten the title or class name'; end if;
  return new;
end $$;
drop trigger if exists class_groupings_guard on public.class_groupings;
create trigger class_groupings_guard before insert or update or delete on public.class_groupings
  for each row execute function public.guard_grouping();

-- =====================================================================
-- 11. Grants. The API roles may read (row rules still apply) and call the
--     functions below. Nothing is written directly except your own details
--     and marking your own notifications read.
-- =====================================================================
drop policy if exists machines_incharge_write on public.machines;
drop policy if exists machine_operators_incharge_write on public.machine_operators;

revoke insert, update, delete, truncate, references, trigger, maintain on all tables in schema public from anon, authenticated;
grant update (full_name, reg_no, department, class_name) on public.profiles to authenticated;
grant update (read_at) on public.notifications to authenticated;
revoke all on public.booking_rules from anon, authenticated;
revoke all on public.audit_log from anon;
-- The operator on a booking is not public; everything else about it is.
revoke select on public.bookings from anon, authenticated;
grant select (id, machine_id, request_id, during) on public.bookings to anon, authenticated;
revoke usage, select, update on all sequences in schema public from anon, authenticated;

alter default privileges in schema public revoke insert, update, delete, truncate, references, trigger, maintain on tables from anon, authenticated;
alter default privileges in schema public revoke execute on functions from anon, authenticated;
alter default privileges revoke execute on functions from public;

do $$
declare f record;
  v_signed_in text[] := array[
    'mfa_ok', 'is_staff', 'is_incharge', 'is_operator', 'is_faculty',
    'is_my_operator', 'is_my_guide', 'is_my_student', 'is_on_my_job',
    'owns_request', 'approves_request', 'owns_grouping', 'in_published_grouping',
    'list_faculty', 'class_roster', 'my_class_groups',
    'submit_request', 'resubmit_request', 'cancel_request', 'faculty_review_request', 'reassign_guide',
    'review_request', 'operator_update_job', 'mark_no_show',
    'set_machine_status', 'set_machine_active', 'add_machine', 'assign_operator', 'unassign_operator',
    'set_staff_role', 'set_student_reg_no',
    'save_class_grouping', 'publish_class_grouping', 'delete_class_grouping'];
  v_internal text[] := array[
    'write_audit', 'audit_profile', 'audit_machine', 'audit_machine_operator', 'audit_request',
    'enforce_signup_email', 'sync_profile_email', 'claim_faculty_role', 'link_faculty_requests',
    'profiles_faculty_sync', 'auth_user_confirmed', 'resolve_guide', 'guard_profile', 'check_request_input',
    'release_jobs', 'check_booking_limits', 'notify', 'notify_incharges', 'notify_request_change', 'notify_job_released',
    'guard_grouping', 'touch_updated_at'];
begin
  for f in select p.oid::regprocedure as sig, p.proname from pg_proc p
            where p.pronamespace = 'public'::regnamespace
              and p.proname = any (v_signed_in || v_internal || array['signup_email_allowed'])
  loop
    execute format('revoke execute on function %s from public, anon, authenticated', f.sig);
    if f.proname = any (v_signed_in) then
      execute format('grant execute on function %s to authenticated', f.sig);
    elsif f.proname = 'signup_email_allowed' then
      execute format('grant execute on function %s to anon, authenticated', f.sig);
    end if;
  end loop;
end $$;

notify pgrst, 'reload schema';
