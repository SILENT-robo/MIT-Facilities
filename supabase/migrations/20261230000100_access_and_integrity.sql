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
  if new.is_head_incharge is distinct from old.is_head_incharge then
    perform public.write_audit('head_changed', 'profile', new.id,
      jsonb_build_object('email', new.email, 'from', old.is_head_incharge, 'to', new.is_head_incharge));
  end if;
  if new.email is distinct from old.email then
    perform public.write_audit('email_changed', 'profile', new.id, jsonb_build_object('from', old.email, 'to', new.email));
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

alter table public.machines add column if not exists down_until timestamptz;
create or replace function public.audit_rules()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform public.write_audit('rules_changed', 'rules', null, (
    select jsonb_object_agg(n.key, jsonb_build_object('from', o.value, 'to', n.value))
      from jsonb_each(to_jsonb(new)) n join jsonb_each(to_jsonb(old)) o using (key)
     where n.value is distinct from o.value and n.key <> 'updated_at'));
  return null;
end $$;
drop trigger if exists booking_rules_audit on public.booking_rules;
create trigger booking_rules_audit after update on public.booking_rules
  for each row when (to_jsonb(new) - 'updated_at' is distinct from to_jsonb(old) - 'updated_at') execute function public.audit_rules();

create or replace function public.audit_machine()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    perform public.write_audit('machine_added', 'machine', new.id, jsonb_build_object('code', new.code));
  elsif new.status is distinct from old.status or new.active is distinct from old.active
     or new.status_note is distinct from old.status_note or new.down_until is distinct from old.down_until then
    perform public.write_audit('machine_changed', 'machine', new.id, jsonb_build_object('code', new.code,
      'status_from', old.status, 'status_to', new.status, 'active_from', old.active, 'active_to', new.active,
      'note', new.status_note, 'back_by', new.down_until));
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
     or new.guide_id is distinct from old.guide_id or new.guide_email is distinct from old.guide_email
     or new.scheduled_start is distinct from old.scheduled_start or new.scheduled_end is distinct from old.scheduled_end then
    perform public.write_audit('request_changed', 'request', new.id, jsonb_build_object('ref', new.ref_code,
      'from', old.status, 'to', new.status, 'operator_id', new.operator_id, 'guide', new.guide_email,
      'start', new.scheduled_start, 'end', new.scheduled_end));
  end if;
  return null;
end $$;
drop trigger if exists requests_audit on public.requests;
create trigger requests_audit after insert or update on public.requests
  for each row execute function public.audit_request();

-- =====================================================================
-- 3. Role helpers. A session counts as staff only if it still exists (signing
--    out ends it at once) and has passed two-step sign-in whenever that person
--    has set it up, or the rules demand it.
-- =====================================================================
create or replace function public.mfa_ok()
returns boolean language sql stable security definer set search_path = '' as $$
  select ((select auth.jwt()) ->> 'session_id' is null
          or exists (select 1 from auth.sessions where id = ((select auth.jwt()) ->> 'session_id')::uuid
                                                   and user_id = (select auth.uid())))
     and (coalesce((select auth.jwt()) ->> 'aal', 'aal1') = 'aal2'
          or (not coalesce((select require_staff_mfa from public.booking_rules), false)
              and not exists (select 1 from auth.mfa_factors
                               where user_id = (select auth.uid()) and status = 'verified')))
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
-- The head in-charge runs every facility and manages staff and limits. It is a
-- flag of its own, so an in-charge who is not on any facility's list has no
-- access rather than all of it. Everyone who is in-charge today keeps what they have.
do $$ begin
  if not exists (select 1 from information_schema.columns
                  where table_schema = 'public' and table_name = 'profiles' and column_name = 'is_head_incharge') then
    alter table public.profiles add column is_head_incharge boolean not null default false;
    update public.profiles set is_head_incharge = true where role in ('incharge', 'admin');
  end if;
end $$;
create or replace function public.clear_head_flag()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.role not in ('incharge', 'admin') then new.is_head_incharge := false; end if;
  return new;
end $$;
drop trigger if exists profiles_clear_head_flag on public.profiles;
create trigger profiles_clear_head_flag before insert or update of role, is_head_incharge on public.profiles
  for each row execute function public.clear_head_flag();

-- Facilities an in-charge runs when they are not head.
create table if not exists public.facility_incharges (
  facility_id uuid not null references public.facilities (id) on delete cascade,
  profile_id uuid not null references public.profiles (id) on delete cascade,
  added_at timestamptz not null default now(),
  primary key (facility_id, profile_id)
);
create index if not exists facility_incharges_profile_idx on public.facility_incharges (profile_id);
alter table public.facility_incharges enable row level security;

create or replace function public.is_head()
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.profiles where id = (select auth.uid()) and role in ('incharge', 'admin')
                                                and is_head_incharge) and public.mfa_ok()
$$;
create or replace function public.my_facility_ids()
returns setof uuid language sql stable security definer set search_path = '' as $$
  select id from public.facilities where (select public.is_head())
  union
  select facility_id from public.facility_incharges where profile_id = (select auth.uid()) and (select public.is_incharge())
$$;
create or replace function public.manages_facility(p_facility_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.my_facility_ids() f where f = p_facility_id)
$$;
drop policy if exists facility_incharges_read on public.facility_incharges;
create policy facility_incharges_read on public.facility_incharges for select to authenticated using ((select public.is_incharge()));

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

-- Actions that change who works, which machines run or what is booked take this
-- lock alone; sending and approving requests share it. Every function takes it
-- first, so two of them can never wait on each other in a circle, and nobody can
-- be booked, removed or named as guide halfway through another change.
-- Each hold lasts a few milliseconds.
create or replace function public.lock_schedule(p_alone boolean)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if p_alone then perform pg_advisory_xact_lock(hashtextextended('schedule', 0));
  else perform pg_advisory_xact_lock_shared(hashtextextended('schedule', 0)); end if;
end $$;

create or replace function public.has_role(r public.user_role)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.profiles where id = (select auth.uid()) and role = r) and (r = 'student' or public.mfa_ok())
$$;

drop policy if exists audit_log_read on public.audit_log;
create policy audit_log_read on public.audit_log for select to authenticated using ((select public.is_head()));

-- =====================================================================
-- 4. Sign-up: college addresses only. Enforced on auth.users itself, so it
--    holds for every way of creating an account. Existing accounts are untouched.
-- =====================================================================
-- "+" is refused too: name+1@ and name+2@ are one mailbox but would be two accounts.
create or replace function public.signup_email_allowed(p_email text)
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce((
    select lower(trim(p_email)) = any (r.allowed_emails)
        or (lower(trim(p_email)) ~ '^[a-z0-9][a-z0-9._%''-]*@[a-z0-9.-]+$'
            and split_part(lower(trim(p_email)), '@', 2) = any (r.allowed_email_domains))
      from public.booking_rules r), false)
$$;

create or replace function public.enforce_signup_email()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'UPDATE' and lower(new.email) is not distinct from lower(old.email) then return new; end if;
  if new.email is distinct from trim(new.email) or not public.signup_email_allowed(new.email) then
    raise exception 'Use your Manipal college email address';
  end if;
  return new;
end $$;
drop trigger if exists enforce_signup_email on auth.users;
create trigger enforce_signup_email before insert or update of email on auth.users
  for each row execute function public.enforce_signup_email();

-- Keep profiles.email in step when someone changes their sign-in address. The time
-- matters too: a session from before the change says nothing about the new mailbox.
alter table public.profiles add column if not exists email_changed_at timestamptz;
create or replace function public.sync_profile_email()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  update public.profiles set email = new.email, email_changed_at = now() where id = new.id and email is distinct from new.email;
  return null;
end $$;
drop trigger if exists sync_profile_email on auth.users;
create trigger sync_profile_email after update of email on auth.users
  for each row when (old.email is distinct from new.email) execute function public.sync_profile_email();

-- =====================================================================
-- 5. Faculty access
-- =====================================================================
-- Kept by address, so a new account with the same address does not undo a removal.
create table if not exists public.faculty_removals (
  email text primary key check (email = lower(email)),
  removed_at timestamptz not null default now()
);
alter table public.faculty_removals enable row level security;  -- no policies: only the functions below use it

-- A directory professor turns their own account into a faculty account by opening
-- a link sent to their mailbox and then choosing a new password in that session.
-- Both steps matter: whoever created the account may not be the mailbox owner.
drop trigger if exists on_auth_user_confirmed on auth.users;
drop function if exists public.auth_user_confirmed();
drop trigger if exists profiles_faculty_sync on public.profiles;
drop function if exists public.claim_faculty_role(uuid);

create table if not exists public.faculty_claims (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  password_mark text not null,
  session_id uuid not null,
  started_at timestamptz not null default now()
);
alter table public.faculty_claims enable row level security;  -- no policies: only the function below uses it

-- p_step: 'check', 'begin' (before setting the password) or 'finish' (after).
-- Returns 'none' (nothing to claim), 'email_link' (open the link we email you),
-- 'password' (now choose a password) or 'done'.
create or replace function public.claim_faculty_access(p_step text default 'check')
returns text language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid(); v_user auth.users; v_me public.profiles; v_mark text;
  v_session text := auth.jwt() ->> 'session_id';
begin
  if p_step in ('begin', 'finish') then perform public.lock_schedule(true); end if;
  select * into v_me from public.profiles where id = v_uid for no key update;
  select * into v_user from auth.users where id = v_uid;
  if v_me.role is distinct from 'student' or v_user.email_confirmed_at is null
     or lower(v_user.email) is distinct from lower(v_me.email)
     or exists (select 1 from public.faculty_removals where email = lower(v_user.email))
     or not exists (select 1 from public.faculty_directory where email = lower(v_user.email)) then
    return 'none';
  end if;
  if v_session is null or not exists (select 1 from auth.sessions where id = v_session::uuid and user_id = v_uid
                                        and created_at > coalesce(v_me.email_changed_at, '-infinity'))
     or not exists (select 1 from jsonb_array_elements(case jsonb_typeof(auth.jwt() -> 'amr') when 'array' then auth.jwt() -> 'amr' else '[]' end) m
                     where m ->> 'method' in ('otp', 'magiclink', 'recovery', 'invite', 'email/signup')) then
    return 'email_link';
  end if;
  if p_step = 'begin' then
    -- Clear out whatever was on the account before the mailbox owner arrived: other
    -- devices, authenticator apps and the old password. From here only this session
    -- can choose the password; if it is abandoned, a new emailed link starts again.
    delete from auth.sessions where user_id = v_uid and id <> v_session::uuid;
    delete from auth.mfa_factors where user_id = v_uid;
    update auth.users set encrypted_password = extensions.crypt(gen_random_uuid()::text || gen_random_uuid()::text, extensions.gen_salt('bf'))
     where id = v_uid returning encrypted_password into v_mark;
    insert into public.faculty_claims (user_id, password_mark, session_id) values (v_uid, md5(v_mark), v_session::uuid)
    on conflict (user_id) do update set password_mark = excluded.password_mark, session_id = excluded.session_id, started_at = now();
    return 'password';
  end if;
  v_mark := md5(coalesce(v_user.encrypted_password, ''));
  if p_step is distinct from 'finish'
     or not exists (select 1 from public.faculty_claims where user_id = v_uid and session_id = v_session::uuid
                       and password_mark <> v_mark and started_at > now() - interval '1 hour') then
    return 'password';
  end if;
  if exists (select 1 from public.requests where student_id = v_uid
      and status in ('faculty_review', 'pending_approval', 'changes_requested', 'scheduled', 'in_progress')) then
    raise exception 'Finish or cancel your open requests as a student first';
  end if;
  delete from auth.sessions where user_id = v_uid and id <> v_session::uuid;
  delete from auth.mfa_factors where user_id = v_uid;
  delete from public.faculty_claims where user_id = v_uid;
  update public.profiles set role = 'faculty' where id = v_uid;
  return 'done';
end $$;

create or replace function public.profiles_faculty_sync()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform public.link_faculty_requests(new.id);
  return null;
end $$;
create trigger profiles_faculty_sync after update of role on public.profiles
  for each row when (new.role = 'faculty' and old.role is distinct from 'faculty') execute function public.profiles_faculty_sync();

-- Can this guide still approve? False once they are removed, or their account and
-- directory entry are both gone.
create or replace function public.guide_ok(p_guide_id uuid, p_guide_email text)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.profiles where id = p_guide_id and role = 'faculty')
      or (p_guide_id is null and p_guide_email is not null
          and exists (select 1 from public.faculty_directory where email = lower(p_guide_email))
          and not exists (select 1 from public.faculty_removals where email = lower(p_guide_email)))
$$;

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
      if exists (select 1 from public.faculty_removals f where f.email = v_email) then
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
       and auth.uid() is not null and not public.is_head() then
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
  if not public.is_head() then raise exception 'Only the workshop in-charge can change registration numbers'; end if;
  -- Works for staff accounts too: a blank number frees one they no longer need.
  update public.profiles set reg_no = p_reg_no where lower(email) = lower(trim(p_email))
     and (role <> 'student' or nullif(trim(p_reg_no), '') is not null);
  if not found then raise exception 'No account uses that email, or the number is blank for a student'; end if;
end $$;

-- Reads: yourself; the in-charge sees everyone; everyone else sees only the
-- people on requests they are part of. my_contacts() runs once per query, not
-- once per row, so this stays quick with many thousands of accounts.
create or replace function public.my_contacts()
returns setof uuid language sql stable security definer set search_path = '' as $$
  select guide_id from public.requests where student_id = (select auth.uid()) and guide_id is not null
  union select operator_id from public.requests where student_id = (select auth.uid()) and operator_id is not null
  union select student_id from public.requests where guide_id = (select auth.uid()) and (select public.is_faculty())
  union select student_id from public.requests where operator_id = (select auth.uid()) and (select public.is_operator())
  union select guide_id from public.requests where operator_id = (select auth.uid()) and guide_id is not null and (select public.is_operator())
  -- An in-charge of some facilities: everyone on their requests, and all operators to choose from.
  union select unnest(array[student_id, guide_id, operator_id]) from public.requests
         where facility_id in (select public.my_facility_ids()) and (select public.is_incharge()) and not (select public.is_head())
  union select id from public.profiles where role = 'operator' and (select public.is_incharge())
$$;

drop policy if exists profiles_read_own_or_staff on public.profiles;
drop policy if exists profiles_read_faculty on public.profiles;
drop policy if exists profiles_read_students_for_faculty on public.profiles;
drop policy if exists profiles_read_my_operator on public.profiles;
drop policy if exists profiles_read_my_students on public.profiles;
drop function if exists public.is_my_operator(uuid);
drop function if exists public.is_my_student(uuid);
drop policy if exists profiles_read_own_or_incharge on public.profiles;
create policy profiles_read_own_or_incharge on public.profiles for select to authenticated
  using (id = (select auth.uid()) or (select public.is_head()) or id in (select public.my_contacts()));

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

-- MS-0001 ... MS-9999, MS-10000 and on. The old default cut numbers to four
-- digits, so request 10,000 would have clashed with MS-1000.
create or replace function public.next_request_ref()
returns text language sql volatile security definer set search_path = '' as $$
  select 'MS-' || lpad(n::text, greatest(4, length(n::text)), '0') from nextval('public.request_ref_seq') n
$$;
alter table public.requests alter column ref_code set default public.next_request_ref();

-- Bring old rows within the limits first. A rule that an old row breaks would
-- otherwise block every later change to that row, even finishing the job.
update public.requests set title = left(title, 160), purpose = left(purpose, 5000), material = left(material, 500),
    faculty_note = left(faculty_note, 2000), incharge_note = left(incharge_note, 2000), operator_note = left(operator_note, 2000),
    quantity = case when quantity between 1 and 10000 then quantity end,
    est_hours = case when est_hours > 0 and est_hours <= 99 then est_hours end
 where length(title) > 160 or length(purpose) > 5000 or length(material) > 500 or length(faculty_note) > 2000
    or length(incharge_note) > 2000 or length(operator_note) > 2000
    or quantity not between 1 and 10000 or not (est_hours > 0 and est_hours <= 99);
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
    execute format('alter table public.requests add constraint %I check (%s)', c.name, c.body);
  end loop;
end $$;

-- The form sends the same key when it retries, so a lost reply cannot create a second request.
alter table public.requests add column if not exists client_key uuid;
create unique index if not exists requests_client_key_idx on public.requests (student_id, client_key) where client_key is not null;
alter table public.requests add column if not exists safety_confirmed boolean not null default false;
-- Until now the confirmation was a line at the end of the description.
update public.requests set safety_confirmed = true
 where not safety_confirmed and purpose like '%Safety induction: completed (confirmed by the student).%';

-- One running job per machine. Skipped, with a notice, if today's data already breaks it.
do $$ begin
  create unique index if not exists requests_one_running on public.requests (machine_id) where status = 'in_progress';
exception when unique_violation then raise notice 'Two jobs are running on one machine; finish one, then add requests_one_running';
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
  if p_est_hours is not null and not (p_est_hours >= 0.5 and p_est_hours <= 99) then
    raise exception 'Estimated hours must be between 0.5 and 99';
  end if;
  if p_preferred_date < v_today then raise exception 'Preferred date cannot be in the past'; end if;
  if p_preferred_date > v_today + v_horizon then
    raise exception 'Choose a preferred date within the next % days', v_horizon;
  end if;
  if nullif(trim(p_file_url), '') is not null
     and (trim(p_file_url) !~ '^https://[A-Za-z0-9]([A-Za-z0-9.-]*[A-Za-z0-9])?(:[0-9]{1,5})?([/?#][^[:space:][:cntrl:]\\]*)?$' or length(trim(p_file_url)) > 2000) then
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
  perform public.lock_schedule(false);
  if v_uid is null then raise exception 'Sign in to submit a request'; end if;
  -- Locks the student's row, so two requests sent together cannot both slip under a limit.
  select * into v_me from public.profiles where id = v_uid for no key update;
  if v_me.role is distinct from 'student' then raise exception 'Only student accounts can send requests'; end if;
  if nullif(trim(v_me.reg_no), '') is null then
    raise exception 'Add your registration number to your details first';
  end if;
  if p_title is null or p_title !~ '[^[:space:]]' then raise exception 'Give your job a title'; end if;
  if length(trim(p_title)) > 160 then raise exception 'Shorten the title to 160 characters or fewer'; end if;
  if p_purpose is null or p_purpose !~ '[^[:space:]]' then raise exception 'Describe what you need made'; end if;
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
  perform public.lock_schedule(false);
  select * into v_req from public.requests where id = p_request_id and student_id = auth.uid() for update;
  if not found or v_req.status <> 'changes_requested' then raise exception 'This request is not waiting for changes'; end if;
  perform public.check_request_input(p_purpose, p_material, null, p_preferred_date, p_est_hours, p_file_url);
  -- The guide can only be changed when the old one can no longer approve.
  if not public.guide_ok(v_req.guide_id, v_req.guide_email) then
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
  perform public.lock_schedule(true);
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
  perform public.lock_schedule(false);
  if not public.is_faculty() then raise exception 'Only faculty can review requests'; end if;
  if p_decision is null or p_decision not in ('approve', 'changes', 'reject') then raise exception 'Unknown decision %', p_decision; end if;
  if p_decision <> 'approve' and coalesce(trim(p_note), '') = '' then
    raise exception 'Add a note so the student knows why';
  end if;
  if length(p_note) > 2000 then raise exception 'Shorten the note to 2000 characters or fewer'; end if;
  -- "Not found" and "not yours" read the same, so ids cannot be probed.
  select * into v_req from public.requests where id = p_request_id and guide_id = auth.uid() for update;
  if not found then raise exception 'Only the faculty guide named on this request can review it'; end if;
  if v_req.student_id = auth.uid() then raise exception 'You cannot review your own request'; end if;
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
  perform public.lock_schedule(true);
  if not public.is_incharge() then raise exception 'Only the workshop in-charge can change a guide'; end if;
  select * into v_req from public.requests where id = p_request_id for update;
  if not found or not public.manages_facility(v_req.facility_id) then raise exception 'Request not found'; end if;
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

-- The queues, the calendar and the usage log ask for these.
create index if not exists requests_status_created_idx on public.requests (status, created_at desc);
create index if not exists requests_updated_idx on public.requests (updated_at desc, id);
create index if not exists requests_scheduled_idx on public.requests (scheduled_start) where scheduled_start is not null;
create index if not exists requests_student_created_idx on public.requests (student_id, created_at desc);
create index if not exists requests_no_show_idx on public.requests (student_id, no_show_at desc) where status = 'no_show';
create index if not exists profiles_role_idx on public.profiles (role) where role <> 'student';
create index if not exists profiles_reg_no_idx on public.profiles (upper(regexp_replace(reg_no, '\s', '', 'g')));
create index if not exists profiles_email_lower_idx on public.profiles (lower(email));

-- Reads end when the role ends.
drop policy if exists requests_read on public.requests;
create policy requests_read on public.requests for select to authenticated
  using (student_id = (select auth.uid())
         or (guide_id = (select auth.uid()) and (select public.is_faculty())));
drop policy if exists requests_read_staff on public.requests;
create policy requests_read_staff on public.requests for select to authenticated
  using (facility_id in (select public.my_facility_ids()) or (operator_id = (select auth.uid()) and (select public.is_operator())));

-- =====================================================================
-- 8. Bookings
-- =====================================================================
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
-- Blank means "use the general hours".
alter table public.facilities
  add column if not exists kind text not null default 'workshop',   -- 'workshop' | 'lab' | 'printing' | 'room'
  add column if not exists open_time time,
  add column if not exists close_time time,
  add column if not exists closed_weekdays integer[];

create or replace function public.check_opening_hours(p_facility_id uuid, p_start timestamptz, p_end timestamptz)
returns void language plpgsql stable security definer set search_path = '' as $$
declare
  v_open time; v_close time; v_closed integer[];
  v_from timestamp := p_start at time zone 'Asia/Kolkata'; v_to timestamp := p_end at time zone 'Asia/Kolkata';
begin
  select coalesce(f.open_time, r.open_time), coalesce(f.close_time, r.close_time), coalesce(f.closed_weekdays, r.closed_weekdays)
    into v_open, v_close, v_closed from public.booking_rules r left join public.facilities f on f.id = p_facility_id;
  if v_from::date <> v_to::date or v_from::time < v_open or v_to::time > v_close
     or extract(dow from v_from)::integer = any (v_closed) then
    raise exception 'That slot is outside workshop hours. Tick "Allow outside normal limits" if you mean it';
  end if;
end $$;

create or replace function public.check_booking_limits(p_request public.requests, p_start timestamptz, p_end timestamptz)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform public.check_opening_hours(p_request.facility_id, p_start, p_end);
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
  perform public.lock_schedule(true);
  if not public.is_incharge() then raise exception 'Only the workshop in-charge can review requests'; end if;
  if length(p_note) > 2000 then raise exception 'Shorten the note to 2000 characters or fewer'; end if;
  select * into v_req from public.requests where id = p_request_id for update;
  if not found or not public.manages_facility(v_req.facility_id) then raise exception 'Request not found'; end if;
  if v_req.student_id = auth.uid() then raise exception 'You cannot review your own request'; end if;
  if v_req.status not in ('pending_approval', 'scheduled') then
    raise exception 'This request is not waiting for the in-charge';
  end if;
  if p_seen_updated_at is not null and v_req.updated_at is distinct from p_seen_updated_at then
    raise exception 'Someone else changed this request while you had it open. Close this and look at it again';
  end if;

  if p_decision = 'approve' then
    -- machine_id never changes, so it is safe to read before locking.
    select * into v_machine from public.machines where id = v_req.machine_id for share;
    if v_machine.id is null then raise exception 'This old request has no machine. Reject it and ask the student to send a new one'; end if;
    if p_operator_id is null and v_machine.needs_operator then raise exception 'Choose an operator for this job'; end if;
    if p_start is null or p_end is null or p_end <= p_start then
      raise exception 'Choose a start and end time for this job';
    end if;
    if p_start < now() - interval '5 minutes' then raise exception 'That start time has already passed'; end if;
    if p_end - p_start > interval '7 days' then raise exception 'A booking cannot be longer than 7 days'; end if;
    if p_start > now() + interval '1 year' then raise exception 'That date is too far ahead'; end if;
    if p_operator_id is not null and not exists (select 1 from public.profiles where id = p_operator_id and role = 'operator') then
      raise exception 'That person is not a machine operator';
    end if;

    if not v_machine.active then raise exception 'This machine has been taken out of service'; end if;
    if v_machine.status in ('maintenance', 'out_of_service') and (v_machine.down_until is null or p_start < v_machine.down_until) then
      raise exception 'This machine is down. %', case when v_machine.down_until is null
        then 'Mark it available before booking it'
        else 'Choose a time after ' || to_char(v_machine.down_until at time zone 'Asia/Kolkata', 'DD Mon YYYY, HH12:MI AM') end;
    end if;

    if coalesce(p_override, false) then
      perform public.write_audit('limits_overridden', 'request', p_request_id, jsonb_build_object('ref', v_req.ref_code, 'start', p_start, 'end', p_end));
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

-- Gives back the rest of a slot but keeps the part that was used, so the calendar
-- still shows it. A job that finished before its slot began leaves nothing.
create or replace function public.end_booking(p_request_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  delete from public.bookings where request_id = p_request_id and lower(during) >= now();
  update public.bookings set during = tstzrange(lower(during), now(), '[)') where request_id = p_request_id and upper(during) > now();
end $$;

create or replace function public.operator_update_job(
  p_request_id uuid, p_action text, p_note text default null   -- 'start' | 'complete' | 'stop'
) returns public.requests
language plpgsql security definer set search_path = '' as $$
declare v_req public.requests; v_row public.requests; v_machine public.machines; v_early integer;
begin
  perform public.lock_schedule(true);
  if length(p_note) > 2000 then raise exception 'Shorten the note to 2000 characters or fewer'; end if;
  select * into v_req from public.requests where id = p_request_id
     and (public.manages_facility(facility_id) or (operator_id = auth.uid() and public.is_operator())) for update;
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
    if exists (select 1 from public.bookings where machine_id = v_req.machine_id and request_id <> p_request_id and during @> now()) then
      raise exception 'Another job has this machine booked right now. Ask the in-charge for a new slot';
    end if;
    update public.requests set status = 'in_progress', started_at = now(),
           operator_note = coalesce(nullif(trim(p_note), ''), operator_note)
     where id = p_request_id returning * into v_row;
    update public.machines set status = 'in_use' where id = v_req.machine_id;
  elsif p_action in ('complete', 'stop') then
    if v_req.status <> 'in_progress' then raise exception 'Only running jobs can be %', case p_action when 'stop' then 'stopped' else 'completed' end; end if;
    if p_action = 'stop' and coalesce(trim(p_note), '') = '' then raise exception 'Add a note saying why the job stopped'; end if;
    -- Free whatever is left of the slot.
    if p_action = 'stop' then delete from public.bookings where request_id = p_request_id;
    else perform public.end_booking(p_request_id); end if;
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
    update public.machines set status = 'available' where id = v_req.machine_id and status = 'in_use'
       and not exists (select 1 from public.requests where machine_id = v_req.machine_id and status = 'in_progress');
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
  perform public.lock_schedule(true);
  if length(p_note) > 2000 then raise exception 'Shorten the note to 2000 characters or fewer'; end if;
  select * into v_req from public.requests where id = p_request_id
     and (public.manages_facility(facility_id) or (operator_id = auth.uid() and public.is_operator())) for update;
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
  perform public.end_booking(p_request_id);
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
  perform public.lock_schedule(true);
  if not (public.manages_facility((select facility_id from public.machines where id = p_machine_id)) or (public.is_operator() and exists (
      select 1 from public.machine_operators where machine_id = p_machine_id and operator_id = auth.uid()))) then
    raise exception 'You are not assigned to this machine';
  end if;
  if p_status is null then raise exception 'Choose a status'; end if;
  if length(p_note) > 300 then raise exception 'Shorten the note to 300 characters or fewer'; end if;
  v_down := p_status in ('maintenance', 'out_of_service');
  if p_until > now() + interval '1 year' then raise exception 'Choose a "back by" time within a year'; end if;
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
  perform public.lock_schedule(true);
  if not public.manages_facility((select facility_id from public.machines where id = p_machine_id)) then raise exception 'Only the workshop in-charge can change machines'; end if;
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
  if not public.manages_facility(p_facility_id) then raise exception 'Choose one of your facilities for the machine'; end if;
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
  perform public.lock_schedule(true);
  if not public.manages_facility((select facility_id from public.machines where id = p_machine_id)) then raise exception 'Only the workshop in-charge can assign operators'; end if;
  perform 1 from public.profiles where id = p_operator_id and role = 'operator' for share;
  if not found then raise exception 'That person is not a machine operator'; end if;
  insert into public.machine_operators (machine_id, operator_id) values (p_machine_id, p_operator_id) on conflict do nothing;
end $$;

create or replace function public.unassign_operator(p_machine_id uuid, p_operator_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.manages_facility((select facility_id from public.machines where id = p_machine_id)) then raise exception 'Only the workshop in-charge can assign operators'; end if;
  delete from public.machine_operators where machine_id = p_machine_id and operator_id = p_operator_id;
end $$;

-- 'operator' or 'faculty' adds the role, 'student' removes it.
create or replace function public.set_staff_role(p_email text, p_role public.user_role)
returns public.profiles
language plpgsql security definer set search_path = '' as $$
declare v_old public.profiles; v_row public.profiles;
begin
  perform public.lock_schedule(true);
  if not public.is_head() then raise exception 'Only the workshop in-charge can manage staff'; end if;
  if p_role is null or p_role not in ('operator', 'faculty', 'student') then
    raise exception 'You can only add or remove operators and faculty here';
  end if;
  select * into v_old from public.profiles
   where lower(email) = lower(trim(p_email)) and role in ('student', 'operator', 'faculty') for no key update;
  if not found then raise exception 'No student, operator or faculty account uses that email. Ask them to sign up first.'; end if;
  if p_role <> 'student' and not exists (select 1 from auth.users where id = v_old.id and email_confirmed_at is not null) then
    raise exception 'That person has not confirmed their email address yet';
  end if;

  if v_old.role = 'faculty' and p_role = 'operator' then
    raise exception 'That person is faculty. Remove their faculty role first';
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

  if p_role = 'faculty' then
    delete from public.faculty_removals where email = lower(v_old.email);
  elsif v_old.role = 'faculty' then
    insert into public.faculty_removals (email) values (lower(v_old.email)) on conflict (email) do update set removed_at = now();
    perform public.release_guide(v_old.id);
  end if;
  update public.profiles set role = p_role where id = v_old.id returning * into v_row;
  return v_row;
end $$;

-- Requests a guide had not approved yet go back so the student can name someone else.
create or replace function public.release_guide(p_guide_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  insert into public.notifications (user_id, request_id, title, body, link)
  select student_id, id, 'Choose a new guide: ' || coalesce(ref_code, 'Request') || ' ' || coalesce(title, ''),
         'Your faculty guide is no longer on the portal. Name another when you send this again.', '#/student'
    from public.requests where guide_id = p_guide_id and status = 'changes_requested';
  update public.requests set guide_id = null, guide_email = null
   where guide_id = p_guide_id and status = 'changes_requested';
  update public.requests
     set status = 'changes_requested', guide_id = null, guide_email = null, faculty_reviewed_at = now(),
         faculty_note = 'Your faculty guide is no longer approving requests on the portal. Choose another guide and send this again.'
   where guide_id = p_guide_id and status = 'faculty_review';
end $$;

-- Deleting a staff account must not strand the jobs it was holding.
create or replace function public.release_before_delete()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if old.role = 'operator' then
    perform public.release_jobs(null, old.id, null, 'The operator for this job is no longer available. The in-charge will give it a new slot.');
  elsif old.role = 'faculty' then
    perform public.release_guide(old.id);
  end if;
  return old;
end $$;
drop trigger if exists profiles_release_before_delete on public.profiles;
create trigger profiles_release_before_delete before delete on public.profiles
  for each row execute function public.release_before_delete();

-- Tell the people who run the facility the request is for (and the head in-charge).
create or replace function public.notify_facility(p_facility_id uuid, p_request uuid, p_title text, p_body text)
returns void language sql security definer set search_path = '' as $$
  insert into public.notifications (user_id, request_id, title, body, link)
  select p.id, p_request, p_title, p_body, '#/incharge' from public.profiles p
   where p.role in ('incharge', 'admin')
     and (p_facility_id is null or p.is_head_incharge
          or exists (select 1 from public.facility_incharges where profile_id = p.id and facility_id = p_facility_id))
$$;
create or replace function public.notify_incharges(p_request uuid, p_title text, p_body text)
returns void language sql security definer set search_path = '' as $$
  select public.notify_facility((select facility_id from public.requests where id = p_request), p_request, p_title, p_body)
$$;

-- Tell the student when a booked or running job goes back to the in-charge, and
-- both operators when a job changes hands.
create or replace function public.notify_job_released()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_job text := coalesce(new.ref_code, 'Request') || ' ' || coalesce(new.title, '');
begin
  if new.status = 'pending_approval' then
    perform public.notify(new.student_id, new.id, 'Your slot was released: ' || v_job,
      coalesce(case when old.status = 'in_progress' then new.operator_note else new.incharge_note end, 'The in-charge will give you a new slot.'),
      '#/student');
  end if;
  if old.operator_id is not null and old.operator_id is distinct from new.operator_id and old.operator_id is distinct from auth.uid() then
    perform public.notify(old.operator_id, new.id, 'Job taken off your list: ' || v_job, null, '#/operator');
  end if;
  if new.status = 'scheduled' and new.operator_id is distinct from old.operator_id
     and new.scheduled_start is not distinct from old.scheduled_start and new.scheduled_end is not distinct from old.scheduled_end then
    perform public.notify(new.operator_id, new.id, 'New job assigned: ' || v_job, 'Open your page to see the slot.', '#/operator');
  end if;
  return null;
end $$;
drop trigger if exists requests_notify_released on public.requests;
create trigger requests_notify_released after update on public.requests
  for each row when (old.status in ('scheduled', 'in_progress')
    and (new.operator_id is distinct from old.operator_id or new.status = 'pending_approval'))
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
    from public.profiles p where p.role = 'student' order by p.full_name, p.id;
end $$;

create or replace function public.save_class_grouping(
  p_grouping_id uuid, p_class_name text, p_title text, p_members jsonb   -- [{"student_id": "...", "group_no": 1}, ...]
) returns public.class_groupings
language plpgsql security definer set search_path = '' as $$
declare v_row public.class_groupings;
begin
  if not public.is_faculty() then raise exception 'Only faculty can make class groups'; end if;
  if coalesce(trim(p_class_name), '') = '' then raise exception 'Choose a class'; end if;
  if p_members is null or jsonb_typeof(p_members) <> 'array' or jsonb_array_length(p_members) = 0 then
    raise exception 'There are no students to group';
  end if;
  if jsonb_array_length(p_members) > 2000 then raise exception 'That is too many students for one set of groups'; end if;
  if p_grouping_id is null then
    if (select count(*) from public.class_groupings where faculty_id = auth.uid() and status = 'draft') >= 50 then
      raise exception 'You have 50 drafts. Delete some you no longer need';
    end if;
    insert into public.class_groupings (faculty_id, class_name, title)
    values (auth.uid(), trim(p_class_name), coalesce(nullif(trim(p_title), ''), trim(p_class_name) || ' groups'))
    returning * into v_row;
  else
    update public.class_groupings set class_name = trim(p_class_name), title = coalesce(nullif(trim(p_title), ''), title)
     where id = p_grouping_id and faculty_id = auth.uid() and status = 'draft' returning * into v_row;
    if not found then raise exception 'These groups are published and locked, or they are not yours'; end if;
    delete from public.class_group_members where grouping_id = v_row.id;
  end if;
  begin
    insert into public.class_group_members (grouping_id, group_no, student_id)
    select v_row.id, (m ->> 'group_no')::integer, p.id from jsonb_array_elements(p_members) m
      join public.profiles p on p.id = (m ->> 'student_id')::uuid and p.role = 'student';
  exception when unique_violation then raise exception 'A student appears in more than one group';
    when check_violation or not_null_violation or invalid_text_representation or numeric_value_out_of_range then
      raise exception 'The groups could not be read. Reload the page and try again';
  end;
  return v_row;
end $$;

create or replace function public.owns_grouping(p_grouping_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select public.is_faculty() and exists (select 1 from public.class_groupings
    where id = p_grouping_id and faculty_id = (select auth.uid()))
$$;
drop policy if exists class_groupings_read on public.class_groupings;
create policy class_groupings_read on public.class_groupings for select to authenticated
  using ((faculty_id = (select auth.uid()) and (select public.is_faculty())) or (select public.is_incharge()) or public.in_published_grouping(id));

create or replace function public.guard_grouping()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  -- auth.uid() is null only for work done by hand in SQL.
  if auth.uid() is not null and not public.is_faculty() then raise exception 'Only faculty can change class groups'; end if;
  if tg_op = 'DELETE' then return old; end if;
  if length(new.title) > 160 or length(new.class_name) > 60 then raise exception 'Shorten the title or class name'; end if;
  -- Publishing notifies every student in the group, so it cannot be used to flood people.
  if tg_op = 'UPDATE' and new.status = 'published' and old.status <> 'published' then
    if (select count(*) from public.class_groupings where faculty_id = new.faculty_id and published_at > now() - interval '1 day') >= 20 then
      raise exception 'You have published 20 sets of groups today. Try again tomorrow';
    end if;
  end if;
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

alter default privileges in schema public revoke all on tables from anon, authenticated;
alter default privileges in schema public revoke all on sequences from anon, authenticated;
alter default privileges in schema public revoke execute on functions from anon, authenticated;
alter default privileges revoke execute on functions from public;

do $$
declare f record;
  v_signed_in text[] := array[
    'mfa_ok', 'has_role', 'is_staff', 'is_incharge', 'is_head', 'my_facility_ids', 'manages_facility', 'is_operator', 'is_faculty',
    'my_contacts',
    'owns_request', 'approves_request', 'owns_grouping', 'in_published_grouping',
    'list_faculty', 'class_roster', 'my_class_groups',
    'submit_request', 'resubmit_request', 'cancel_request', 'faculty_review_request', 'reassign_guide',
    'review_request', 'operator_update_job', 'mark_no_show',
    'set_machine_status', 'set_machine_active', 'add_machine', 'assign_operator', 'unassign_operator',
    'set_staff_role', 'set_student_reg_no', 'claim_faculty_access',
    'save_class_grouping', 'publish_class_grouping', 'delete_class_grouping'];
  v_internal text[] := array[
    'write_audit', 'audit_profile', 'audit_machine', 'audit_machine_operator', 'audit_request',
    'enforce_signup_email', 'sync_profile_email', 'link_faculty_requests',
    'profiles_faculty_sync', 'resolve_guide', 'guide_ok', 'guard_profile', 'check_request_input',
    'release_jobs', 'end_booking', 'release_guide', 'release_before_delete', 'lock_schedule', 'next_request_ref', 'clear_head_flag', 'audit_rules', 'check_opening_hours', 'check_booking_limits', 'notify', 'notify_facility', 'notify_incharges', 'notify_request_change', 'notify_job_released',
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
