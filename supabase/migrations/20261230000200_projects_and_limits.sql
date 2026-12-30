-- Projects, shared limits, no-show pauses and offers of freed slots.
--
-- A request now belongs to a project. The guide comes from the project, and the
-- limits are shared by its team. Starting more projects does not help: a machine
-- can be requested once across all the projects a student is on, weekly hours
-- also follow the student, and no-shows follow the people on the team.
--   student starts a project -> the guide confirms it (approving its first
--   request also confirms it) -> requests share one allowance.

-- =====================================================================
-- 1. Rules
-- =====================================================================
alter table public.booking_rules
  add column if not exists max_open_machines integer not null default 2 check (max_open_machines between 1 and 20),
  add column if not exists weekly_hours numeric(5, 1) not null default 8 check (weekly_hours between 1 and 168),
  add column if not exists max_projects_per_student integer not null default 3 check (max_projects_per_student between 1 and 20),
  add column if not exists max_project_members integer not null default 8 check (max_project_members between 1 and 50),
  add column if not exists no_show_limit integer not null default 2 check (no_show_limit between 1 and 20),
  add column if not exists no_show_window_days integer not null default 30 check (no_show_window_days between 1 and 365),
  add column if not exists no_show_pause_days integer not null default 14 check (no_show_pause_days between 1 and 365),
  add column if not exists offer_hours integer not null default 12 check (offer_hours between 1 and 72),
  add column if not exists stale_days integer not null default 14 check (stale_days between 2 and 365);

-- The limits everyone may see (not the sign-up exceptions).
create or replace function public.get_booking_rules()
returns jsonb language sql stable security definer set search_path = '' as $$
  select to_jsonb(r) - 'id' - 'allowed_emails' - 'allowed_email_domains' from public.booking_rules r
$$;

-- p_changes: only the settings to change, e.g. {"weekly_hours": 10}. Sign-up and
-- two-step settings are left out on purpose: those are changed in SQL only.
create or replace function public.update_booking_rules(p_changes jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  k text;
  v_allowed text[] := array['max_open_per_student', 'max_requests_per_day', 'booking_horizon_days', 'late_cancel_hours',
    'no_show_grace_minutes', 'early_start_minutes', 'max_open_machines', 'weekly_hours', 'max_projects_per_student',
    'max_project_members', 'no_show_limit', 'no_show_window_days', 'no_show_pause_days', 'offer_hours', 'stale_days'];
begin
  if not public.is_head() then raise exception 'Only the workshop in-charge can change the limits'; end if;
  if p_changes is null or jsonb_typeof(p_changes) <> 'object' then raise exception 'Nothing to change'; end if;
  for k in select jsonb_object_keys(p_changes) loop
    if not (k = any (v_allowed)) then raise exception 'That setting cannot be changed here'; end if;
    if jsonb_typeof(p_changes -> k) <> 'number' then raise exception 'Enter a number for every limit'; end if;
    begin
      execute format('update public.booking_rules set %I = ($1 #>> ''{}'')::numeric, updated_at = now()', k) using p_changes -> k;
    exception when check_violation or numeric_value_out_of_range then
      raise exception 'The value for % is outside the allowed range', replace(k, '_', ' ');
    end;
  end loop;
  return public.get_booking_rules();
end $$;

-- =====================================================================
-- 2. Projects
-- =====================================================================
create table if not exists public.projects (
  id uuid primary key default gen_random_uuid(),
  title text not null check (length(title) between 3 and 160),
  description text check (length(description) <= 2000),
  deadline date,
  status text not null default 'pending' check (status in ('pending', 'active', 'closed')),
  guide_id uuid references public.profiles (id) on delete set null,
  guide_email text,          -- set even before the professor has an account
  guide_name text,
  guide_note text check (length(guide_note) <= 2000),
  created_by uuid references public.profiles (id) on delete set null,
  no_show_cleared_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists projects_guide_idx on public.projects (guide_id);
create index if not exists projects_guide_email_waiting on public.projects (guide_email) where guide_id is null;
create index if not exists projects_created_by_idx on public.projects (created_by);

create table if not exists public.project_members (
  project_id uuid not null references public.projects (id) on delete cascade,
  student_id uuid not null references public.profiles (id) on delete cascade,
  status text not null default 'invited' check (status in ('invited', 'joined', 'left')),
  added_at timestamptz not null default now(),
  primary key (project_id, student_id)
);
create index if not exists project_members_student_idx on public.project_members (student_id);

alter table public.projects enable row level security;
alter table public.project_members enable row level security;
alter table public.requests add column if not exists project_id uuid references public.projects (id) on delete restrict;
create index if not exists requests_project_idx on public.requests (project_id, status);
alter table public.profiles add column if not exists no_show_cleared_at timestamptz;

drop trigger if exists projects_touch on public.projects;
create trigger projects_touch before update on public.projects for each row execute function public.touch_updated_at();

create or replace function public.is_project_member(p_project_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.project_members where project_id = p_project_id and student_id = (select auth.uid()) and status = 'joined')
$$;
create or replace function public.my_project_ids()
returns setof uuid language sql stable security definer set search_path = '' as $$
  select project_id from public.project_members where student_id = (select auth.uid()) and status = 'joined'
  union select id from public.projects where guide_id = (select auth.uid()) and (select public.is_faculty())
  union select project_id from public.requests where project_id is not null and (select public.is_incharge())
          and not (select public.is_head()) and facility_id in (select public.my_facility_ids())
$$;
-- The head in-charge, or the in-charge of a facility where the project has an open request.
create or replace function public.runs_project(p_project_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select public.is_head() or (public.is_incharge() and exists (select 1 from public.requests
    where project_id = p_project_id and facility_id in (select public.my_facility_ids())
      and status in ('faculty_review', 'pending_approval', 'changes_requested', 'scheduled', 'in_progress')))
$$;
create or replace function public.can_see_project(p_project_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select public.is_head() or exists (select 1 from public.my_project_ids() i where i = p_project_id)
$$;
drop policy if exists projects_read on public.projects;
create policy projects_read on public.projects for select to authenticated
  using ((select public.is_head()) or id in (select public.my_project_ids()));
drop policy if exists project_members_read on public.project_members;
create policy project_members_read on public.project_members for select to authenticated
  using ((select public.is_head()) or project_id in (select public.my_project_ids()));

create or replace function public.audit_project()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    perform public.write_audit('project_started', 'project', new.id, jsonb_build_object('title', new.title, 'guide', new.guide_email));
  elsif new.status is distinct from old.status or new.guide_email is distinct from old.guide_email
     or new.no_show_cleared_at is distinct from old.no_show_cleared_at then
    perform public.write_audit('project_changed', 'project', new.id, jsonb_build_object('title', new.title,
      'from', old.status, 'to', new.status, 'guide_from', old.guide_email, 'guide_to', new.guide_email));
  end if;
  return null;
end $$;
drop trigger if exists projects_audit on public.projects;
create trigger projects_audit after insert or update on public.projects
  for each row execute function public.audit_project();

create or replace function public.audit_project_member()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    perform public.write_audit('member_added', 'project', new.project_id, jsonb_build_object('student_id', new.student_id));
  elsif tg_op = 'UPDATE' then
    perform public.write_audit(case new.status when 'invited' then 'member_added' when 'joined' then 'member_joined' else 'member_removed' end,
      'project', new.project_id, jsonb_build_object('student_id', new.student_id));
  else
    perform public.write_audit('member_removed', 'project', old.project_id, jsonb_build_object('student_id', old.student_id));
  end if;
  return null;
end $$;
drop trigger if exists project_members_audit on public.project_members;
create trigger project_members_audit after insert or delete or update of status, added_at on public.project_members
  for each row execute function public.audit_project_member();

create index if not exists audit_log_actor_idx on public.audit_log (actor_id, at desc);

-- Invites one classmate by registration number. Their name stays hidden and
-- nothing counts against them until they accept. The caller has checked permission
-- and holds the project row.
create or replace function public.add_member_by_reg_no(p_project public.projects, p_reg_no text)
returns void language plpgsql security definer set search_path = '' as $$
declare v_reg text := upper(regexp_replace(coalesce(p_reg_no, ''), '\s', '', 'g')); v_student uuid; v_max integer; v_status text;
begin
  if v_reg = '' then return; end if;
  if (select count(*) from public.audit_log where actor_id = auth.uid() and action in ('member_added', 'member_not_found') and at > now() - interval '1 day') >= 20 then
    raise exception 'You have invited a lot of people today. Try again tomorrow';
  end if;
  select id into v_student from public.profiles
   where role = 'student' and upper(regexp_replace(reg_no, '\s', '', 'g')) = v_reg limit 1;
  if v_student is null then
    raise exception 'No student account has the registration number %. Ask them to sign up and add it to their details', left(v_reg, 20);
  end if;
  select status into v_status from public.project_members where project_id = p_project.id and student_id = v_student;
  if v_status = 'left' then raise exception 'That student left or declined this project, so they cannot be invited again'; end if;
  if v_status is not null then return; end if;
  select max_project_members into v_max from public.booking_rules;
  if (select count(*) from public.project_members where project_id = p_project.id and status <> 'left') >= v_max then
    raise exception 'A project can have up to % members', v_max;
  end if;
  insert into public.project_members (project_id, student_id) values (p_project.id, v_student);
  if v_student is distinct from auth.uid() then
    perform public.notify(v_student, null, 'You are invited to a project: ' || p_project.title,
      'Open the student page to join or decline.', '#/student');
  end if;
end $$;

create or replace function public.create_project(
  p_title text, p_guide_email text, p_deadline date default null, p_description text default null, p_member_reg_nos text[] default '{}'
) returns public.projects
language plpgsql security definer set search_path = '' as $$
declare v_me public.profiles; v_guide record; v_row public.projects; v_max integer; r text;
begin
  perform public.lock_schedule(false);
  select * into v_me from public.profiles where id = auth.uid() for no key update;
  if v_me.role is distinct from 'student' then raise exception 'Only student accounts can start a project'; end if;
  if nullif(trim(v_me.reg_no), '') is null then raise exception 'Add your registration number to your details first'; end if;
  if length(trim(coalesce(p_title, ''))) not between 3 and 160 or p_title !~ '[^[:space:]]' then raise exception 'Give your project a title of 3 to 160 characters'; end if;
  if length(p_description) > 2000 then raise exception 'Shorten the description to 2000 characters or fewer'; end if;
  if p_deadline < (now() at time zone 'Asia/Kolkata')::date then raise exception 'The deadline cannot be in the past'; end if;
  if p_deadline > current_date + 1830 then raise exception 'Choose a deadline within the next five years'; end if;
  if cardinality(p_member_reg_nos) > 50 then raise exception 'That is too many teammates'; end if;
  select max_projects_per_student into v_max from public.booking_rules;
  if (select count(*) from public.projects where created_by = v_me.id and status <> 'closed') >= v_max then
    raise exception 'You already have % open projects. Close one first', v_max;
  end if;
  if (select count(*) from public.projects where created_by = v_me.id and created_at > now() - interval '1 day') >= 5 then
    raise exception 'You have started several projects today. Try again tomorrow';
  end if;
  select * into v_guide from public.resolve_guide(null, p_guide_email, v_me.id);
  insert into public.projects (title, description, deadline, guide_id, guide_email, guide_name, created_by)
  values (trim(p_title), nullif(trim(p_description), ''), p_deadline, v_guide.guide_id, v_guide.guide_email, v_guide.guide_name, v_me.id)
  returning * into v_row;
  insert into public.project_members (project_id, student_id, status) values (v_row.id, v_me.id, 'joined');
  foreach r in array coalesce(p_member_reg_nos, '{}') loop perform public.add_member_by_reg_no(v_row, r); end loop;
  perform public.notify(v_row.guide_id, null, 'New project to confirm: ' || v_row.title,
    coalesce(v_me.full_name, 'A student') || ' named you as faculty guide.', '#/faculty');
  return v_row;
end $$;

create or replace function public.add_project_member(p_project_id uuid, p_reg_no text)
returns void language plpgsql security definer set search_path = '' as $$
declare v_row public.projects;
begin
  select * into v_row from public.projects where id = p_project_id and created_by = auth.uid() and status <> 'closed' for no key update;
  if not found then raise exception 'Only the student who started an open project can add teammates'; end if;
  if coalesce(trim(p_reg_no), '') = '' then raise exception 'Enter your teammate''s registration number'; end if;
  perform public.add_member_by_reg_no(v_row, p_reg_no);
end $$;

create or replace function public.respond_project_invite(p_project_id uuid, p_accept boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare v_row public.projects;
begin
  if p_accept is null then raise exception 'Choose whether to join'; end if;
  select * into v_row from public.projects where id = p_project_id for no key update;
  update public.project_members set status = case when p_accept then 'joined' else 'left' end
   where project_id = p_project_id and student_id = auth.uid() and status = 'invited' and (v_row.status <> 'closed' or not p_accept);
  if not found then raise exception 'That invitation is no longer open'; end if;
  if p_accept then
    perform public.notify(v_row.created_by, null, 'A teammate joined ' || v_row.title, null, '#/student');
  end if;
end $$;

-- The creator removes a teammate, or anyone else leaves.
create or replace function public.remove_project_member(p_project_id uuid, p_student_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare v_row public.projects;
begin
  select * into v_row from public.projects where id = p_project_id for no key update;
  if not found or auth.uid() is null
     or not (v_row.created_by is not distinct from auth.uid()
             or (p_student_id = auth.uid() and public.is_project_member(p_project_id))
             or (public.is_faculty() and v_row.guide_id = auth.uid())) then
    raise exception 'You cannot change this project''s team';
  end if;
  if p_student_id = v_row.created_by then raise exception 'The student who started the project cannot leave it. Close the project instead'; end if;
  if exists (select 1 from public.requests where project_id = p_project_id and student_id = p_student_id
      and status in ('faculty_review', 'pending_approval', 'changes_requested', 'scheduled', 'in_progress')) then
    raise exception 'They have an open request on this project. Finish or cancel it first';
  end if;
  -- Kept as "left", so someone who walked away cannot be pulled back in.
  update public.project_members set status = 'left' where project_id = p_project_id and student_id = p_student_id and status <> 'left';
  if not found then raise exception 'That student is not on this project'; end if;
end $$;

create or replace function public.close_project(p_project_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare v_row public.projects;
begin
  select * into v_row from public.projects where id = p_project_id for no key update;
  if not found or auth.uid() is null
     or not (v_row.created_by is not distinct from auth.uid() or public.is_head()
             or (public.is_faculty() and v_row.guide_id = auth.uid())) then
    raise exception 'You cannot close this project';
  end if;
  if v_row.status = 'closed' then raise exception 'This project is already closed'; end if;
  if exists (select 1 from public.requests where project_id = p_project_id
      and status in ('faculty_review', 'pending_approval', 'changes_requested', 'scheduled', 'in_progress')) then
    raise exception 'This project still has open requests. Finish or cancel them first';
  end if;
  update public.projects set status = 'closed' where id = p_project_id;
end $$;

-- The guide confirms the project, or declines it (which rejects its waiting requests).
create or replace function public.review_project(p_project_id uuid, p_decision text, p_note text default null)
returns public.projects
language plpgsql security definer set search_path = '' as $$
declare v_row public.projects;
begin
  perform public.lock_schedule(true);
  if not public.is_faculty() then raise exception 'Only faculty can review projects'; end if;
  if p_decision is null or p_decision not in ('confirm', 'decline') then raise exception 'Unknown decision %', p_decision; end if;
  if p_decision = 'decline' and coalesce(trim(p_note), '') = '' then raise exception 'Add a note so the students know why'; end if;
  if length(p_note) > 2000 then raise exception 'Shorten the note to 2000 characters or fewer'; end if;
  -- Requests before the project, the same order as faculty_review_request.
  perform 1 from public.requests where project_id = p_project_id and status = 'faculty_review' order by id for update;
  select * into v_row from public.projects where id = p_project_id and guide_id = auth.uid() for no key update;
  if not found then raise exception 'Only the faculty guide named on this project can review it'; end if;
  if v_row.status <> 'pending' then raise exception 'This project is not waiting for you'; end if;
  if p_decision = 'decline' and exists (select 1 from public.requests where project_id = p_project_id
      and status in ('pending_approval', 'scheduled', 'in_progress')) then
    -- An earlier guide approved work that is still going on, so the project stays
    -- open and the students name someone else.
    update public.requests set status = 'changes_requested', guide_id = null, guide_email = null, faculty_note = trim(p_note), faculty_reviewed_at = now()
     where project_id = p_project_id and status = 'faculty_review';
    update public.projects set guide_id = null, guide_email = null, guide_name = null, guide_note = trim(p_note)
     where id = p_project_id returning * into v_row;
    insert into public.notifications (user_id, title, body, link)
    select student_id, 'Choose a new guide for ' || v_row.title, v_row.guide_note, '#/student'
      from public.project_members where project_id = p_project_id and status = 'joined';
    return v_row;
  end if;
  if p_decision = 'decline' then
    update public.requests set status = 'rejected', faculty_note = trim(p_note), faculty_reviewed_at = now()
     where project_id = p_project_id and status in ('faculty_review', 'changes_requested');
  end if;
  update public.projects set status = case p_decision when 'confirm' then 'active' else 'closed' end,
         guide_note = nullif(trim(p_note), '')
   where id = p_project_id returning * into v_row;
  insert into public.notifications (user_id, title, body, link)
  select student_id, case p_decision when 'confirm' then 'Project confirmed: ' else 'Project declined: ' end || v_row.title,
         coalesce(v_row.guide_note, 'Your faculty guide confirmed it.'), '#/student'
    from public.project_members where project_id = p_project_id and status = 'joined';
  return v_row;
end $$;

-- The creator may name a new guide only after losing the old one. The in-charge
-- may do it at any time, for example when a professor never joins the portal.
create or replace function public.set_project_guide(p_project_id uuid, p_guide_email text)
returns public.projects
language plpgsql security definer set search_path = '' as $$
declare v_row public.projects; v_guide record; v_boss boolean := public.runs_project(p_project_id); v_old_guide uuid;
begin
  perform public.lock_schedule(true);
  perform 1 from public.requests where project_id = p_project_id
     and status in ('faculty_review', 'changes_requested') order by id for update;
  select * into v_row from public.projects where id = p_project_id for no key update;
  if not found or auth.uid() is null or not (v_boss or v_row.created_by is not distinct from auth.uid()) then
    raise exception 'You cannot change this project''s guide';
  end if;
  if v_row.status = 'closed' then raise exception 'This project is closed'; end if;
  v_old_guide := v_row.guide_id;
  if not v_boss and public.guide_ok(v_row.guide_id, v_row.guide_email) then
    raise exception 'Ask the workshop in-charge to change your guide';
  end if;
  select * into v_guide from public.resolve_guide(null, p_guide_email, v_row.created_by);
  if exists (select 1 from public.project_members where project_id = p_project_id and student_id = v_guide.guide_id and status <> 'left') then
    raise exception 'A team member cannot also be the guide';
  end if;
  update public.projects set guide_id = v_guide.guide_id, guide_email = v_guide.guide_email, guide_name = v_guide.guide_name, guide_note = null, status = 'pending'
   where id = p_project_id returning * into v_row;
  update public.requests set guide_id = v_guide.guide_id, guide_email = v_guide.guide_email, faculty_guide = v_guide.guide_name
   where project_id = p_project_id and status in ('faculty_review', 'changes_requested');
  perform public.notify(v_row.guide_id, null, 'New project to confirm: ' || v_row.title, 'You were named as its faculty guide.', '#/faculty');
  if v_boss then
    perform public.notify(v_old_guide, null, 'Project moved to another guide: ' || v_row.title, 'The workshop in-charge changed its faculty guide.', '#/faculty');
    insert into public.notifications (user_id, title, body, link)
    select student_id, 'New faculty guide for ' || v_row.title, 'The workshop in-charge set ' || coalesce(v_row.guide_name, v_row.guide_email) || ' as your guide.', '#/student'
      from public.project_members where project_id = p_project_id and status = 'joined';
  end if;
  return v_row;
end $$;

-- =====================================================================
-- 3. No-show pauses. The last N no-shows inside the window pause new requests,
--    for the student and for the project they happened on.
-- =====================================================================
create or replace function public.pause_until(p_student_id uuid, p_project_id uuid)
returns timestamptz language sql stable security definer set search_path = '' as $$
  with r as (select * from public.booking_rules),
  own as (
    select no_show_at from public.requests
     where student_id = p_student_id and status = 'no_show' and p_student_id is not null
       and no_show_at > coalesce((select no_show_cleared_at from public.profiles where id = p_student_id), '-infinity')
     order by no_show_at desc limit (select no_show_limit from r)),
  team as (   -- on this project, or by anyone on its team anywhere
    select q.no_show_at from public.requests q left join public.profiles s on s.id = q.student_id
     where q.status = 'no_show' and p_project_id is not null
       and (q.project_id = p_project_id or q.student_id in (select student_id from public.project_members where project_id = p_project_id and status = 'joined'))
       and q.no_show_at > coalesce((select no_show_cleared_at from public.projects where id = p_project_id), '-infinity')
       and q.no_show_at > coalesce(s.no_show_cleared_at, '-infinity')
     order by no_show_at desc limit (select no_show_limit from r)),
  ends as (
    select max(no_show_at) + make_interval(days => (select no_show_pause_days from r)) as until
      from own having count(*) >= (select no_show_limit from r)
        and max(no_show_at) - min(no_show_at) <= make_interval(days => (select no_show_window_days from r))
    union all
    select max(no_show_at) + make_interval(days => (select no_show_pause_days from r))
      from team having count(*) >= (select no_show_limit from r)
        and max(no_show_at) - min(no_show_at) <= make_interval(days => (select no_show_window_days from r)))
  select max(until) from ends where until > now()
$$;

create or replace function public.lift_pause(p_student_id uuid default null, p_project_id uuid default null)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_head() then raise exception 'Only the workshop in-charge can lift a pause'; end if;
  if p_student_id is null and p_project_id is null then raise exception 'Choose a student or a project'; end if;
  if (p_student_id is not null and not exists (select 1 from public.profiles where id = p_student_id))
     or (p_project_id is not null and not exists (select 1 from public.projects where id = p_project_id)) then
    raise exception 'Student or project not found';
  end if;
  update public.profiles set no_show_cleared_at = now() where id = p_student_id;
  update public.projects set no_show_cleared_at = now() where id = p_project_id;
  perform public.write_audit('pause_lifted', case when p_student_id is null then 'project' else 'profile' end,
    coalesce(p_student_id, p_project_id), '{}'::jsonb);
  perform public.notify(p_student_id, null, 'You can send requests again', 'The workshop in-charge lifted your booking pause.', '#/student');
end $$;

-- =====================================================================
-- 4. What a project is using. One shape for the student, the guide and the in-charge.
-- =====================================================================
-- Two halves rather than one "or", so each can use its index.
create or replace function public.hours_in_week(p_project_id uuid, p_student_id uuid, p_at timestamptz, p_except uuid)
returns numeric language sql stable security definer set search_path = '' as $$
  select coalesce(sum(extract(epoch from (q.scheduled_end - q.scheduled_start)) / 3600), 0)::numeric(7, 1) from (
    select id, facility_id, status, scheduled_start, scheduled_end from public.requests where project_id = p_project_id
    union all
    select id, facility_id, status, scheduled_start, scheduled_end from public.requests
     where p_project_id is null and student_id = p_student_id) q
   where q.status in ('scheduled', 'in_progress', 'completed', 'no_show')
     and q.id is distinct from p_except
     and q.facility_id not in (select id from public.facilities where kind = 'room')   -- rooms do not use up machine hours
     and date_trunc('week', q.scheduled_start at time zone 'Asia/Kolkata') = date_trunc('week', p_at at time zone 'Asia/Kolkata')
$$;

-- What each person may see of a project's requests: the team and the guide all of
-- them, the in-charge of one facility only that facility's.
create or replace function public.project_summary(p public.projects)
returns jsonb language sql stable security definer set search_path = '' as $$
  with v as (select public.is_incharge() and not public.is_head() as part,
                    public.is_faculty() or public.is_incharge() as reviewer),
  seen as (select r.* from public.requests r, v where r.project_id = p.id
             and (not v.part or r.facility_id in (select public.my_facility_ids())))
  select jsonb_build_object(
    'id', p.id, 'title', p.title, 'description', p.description, 'deadline', p.deadline, 'status', p.status, 'my_status', 'joined',
    'guide_id', p.guide_id, 'guide_name', p.guide_name, 'guide_email', p.guide_email, 'guide_note', p.guide_note,
    'created_by', p.created_by, 'created_at', p.created_at,
    'needs_guide', p.status <> 'closed' and not public.guide_ok(p.guide_id, p.guide_email),
    'paused_until', public.pause_until(null, p.id),
    'members', (select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'reg_no', s.reg_no, 'status', m.status,
        'full_name', case when m.status = 'joined' then s.full_name end,
        'is_me', s.id = (select auth.uid()), 'is_creator', s.id is not distinct from p.created_by) order by m.added_at, s.reg_no), '[]')
      from public.project_members m join public.profiles s on s.id = m.student_id where m.project_id = p.id and m.status <> 'left'),
    'open_requests', (select coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'ref_code', r.ref_code, 'title', r.title,
        'status', r.status, 'machine_id', r.machine_id, 'machine_code', mc.code, 'machine_name', mc.name,
        'student_name', s.full_name, 'scheduled_start', r.scheduled_start, 'scheduled_end', r.scheduled_end) order by r.created_at), '[]')
      from seen r left join public.machines mc on mc.id = r.machine_id left join public.profiles s on s.id = r.student_id
      where r.status in ('faculty_review', 'pending_approval', 'changes_requested', 'scheduled', 'in_progress')),
    -- Reviewers also see what the team had rejected on other projects.
    'rejections', (select coalesce(jsonb_agg(jsonb_build_object('ref_code', r.ref_code, 'title', r.title, 'other_project', r.project_id is distinct from p.id,
        'by', case when r.reviewed_at is null then 'faculty' else 'incharge' end,
        'note', case when r.reviewed_at is null then r.faculty_note else r.incharge_note end, 'at', r.updated_at) order by r.updated_at desc), '[]')
      from (select r.* from public.requests r, v where r.status = 'rejected'
             and (r.project_id = p.id or (v.reviewer and r.updated_at > now() - interval '180 days'
                  and r.student_id in (select student_id from public.project_members where project_id = p.id and status = 'joined')))
             and (not v.part or r.facility_id in (select public.my_facility_ids()))
            order by r.updated_at desc limit 20) r),
    'hours_this_week', public.hours_in_week(p.id, null, now(), null),
    'hours_total', (select coalesce(sum(extract(epoch from (scheduled_end - scheduled_start)) / 3600), 0)::numeric(9, 1)
      from public.requests where project_id = p.id and status in ('scheduled', 'in_progress', 'completed', 'no_show')),
    'no_shows', (select count(*) from public.requests where project_id = p.id and status = 'no_show'))
$$;

-- An invitation shows just enough to decide.
create or replace function public.invite_summary(p public.projects)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id', p.id, 'title', p.title, 'status', p.status, 'my_status', 'invited', 'deadline', p.deadline,
    'guide_name', p.guide_name, 'invited_by', (select full_name from public.profiles where id = p.created_by),
    'created_at', p.created_at, 'needs_guide', false, 'members', '[]'::jsonb, 'open_requests', '[]'::jsonb, 'rejections', '[]'::jsonb,
    'hours_this_week', 0, 'hours_total', 0, 'no_shows', 0)
$$;

-- Students: invitations, then projects they are on. Faculty: projects they guide.
-- In-charge: all that are open, or the ones with requests at their facility.
create or replace function public.my_projects()
returns setof jsonb language sql stable security definer set search_path = '' as $$
  select j from (
    select public.invite_summary(p) j, 0 o, p.created_at from public.projects p
     where p.status <> 'closed' and p.id in (select project_id from public.project_members where student_id = (select auth.uid()) and status = 'invited')
    union all
    select public.project_summary(p), case when p.status = 'closed' then 2 else 1 end, p.created_at from public.projects p
     where p.id in (select public.my_project_ids()
                    union select id from public.projects where status <> 'closed' and (select public.is_head()))
  ) q order by o, created_at desc limit 500
$$;
create or replace function public.project_details(p_project_id uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select public.project_summary(p) from public.projects p where p.id = p_project_id and public.can_see_project(p.id)
$$;
-- Is this student paused right now?
create or replace function public.my_pause()
returns timestamptz language sql stable security definer set search_path = '' as $$
  select public.pause_until((select auth.uid()), null)
$$;
-- In-charge: who is paused, so it can be lifted.
create or replace function public.list_pauses()
returns table (student_id uuid, project_id uuid, name text, reg_no text, paused_until timestamptz)
language sql stable security definer set search_path = '' as $$
  select * from (
    select p.id, null::uuid, p.full_name, p.reg_no, public.pause_until(p.id, null) as until from public.profiles p
     where exists (select 1 from public.requests r where r.student_id = p.id and r.status = 'no_show')
    union all
    select null, j.id, j.title, null, public.pause_until(null, j.id) from public.projects j
     where j.status <> 'closed' and exists (select 1 from public.requests r where r.status = 'no_show'
       and (r.project_id = j.id or r.student_id in (select m.student_id from public.project_members m where m.project_id = j.id and m.status = 'joined')))
  ) q where q.until is not null and public.is_head()
$$;

-- In-charge: one row per no-show that still counts, so the queue can put those students later.
create or replace function public.counted_no_shows()
returns table (student_id uuid) language sql stable security definer set search_path = '' as $$
  select r.student_id from public.requests r join public.profiles p on p.id = r.student_id
   where r.status = 'no_show' and (select public.is_incharge())
     and r.no_show_at > now() - make_interval(days => (select no_show_window_days from public.booking_rules))
     and r.no_show_at > coalesce(p.no_show_cleared_at, '-infinity')
   order by r.id
$$;
-- In-charge: hours the request's project (or student) already has in the week of p_at, across every facility.
create or replace function public.booked_hours_that_week(p_request_id uuid, p_at timestamptz)
returns numeric language sql stable security definer set search_path = '' as $$
  select greatest(public.hours_in_week(r.project_id, r.student_id, p_at, r.id), public.hours_in_week(null, r.student_id, p_at, r.id)) from public.requests r
   where r.id = p_request_id and public.manages_facility(r.facility_id)
$$;

-- =====================================================================
-- 5. Requests belong to a project
-- =====================================================================
drop function if exists public.submit_request(uuid, uuid, text, text, text, integer, date, numeric, text, text, text);
create or replace function public.submit_request(
  p_project_id uuid, p_machine_id uuid, p_title text, p_purpose text, p_material text default null,
  p_quantity integer default null, p_preferred_date date default null, p_est_hours numeric default null,
  p_file_url text default null, p_file_name text default null,
  p_safety_confirmed boolean default false, p_client_key uuid default null
) returns public.requests
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_me public.profiles; v_rules public.booking_rules; v_project public.projects; v_guide record;
  v_facility uuid; v_pause timestamptz; v_room boolean; v_url text := nullif(trim(p_file_url), ''); v_row public.requests;
  v_open public.request_status[] := array['faculty_review', 'pending_approval', 'changes_requested', 'scheduled', 'in_progress']::public.request_status[];
begin
  perform public.lock_schedule(false);
  if v_uid is null then raise exception 'Sign in to submit a request'; end if;
  select * into v_me from public.profiles where id = v_uid for no key update;
  if v_me.role is distinct from 'student' then raise exception 'Only student accounts can send requests'; end if;
  -- Already saved by an earlier try whose reply was lost.
  select * into v_row from public.requests where student_id = v_uid and client_key = p_client_key;
  if found then return v_row; end if;
  if nullif(trim(v_me.reg_no), '') is null then raise exception 'Add your registration number to your details first'; end if;
  if p_title is null or p_title !~ '[^[:space:]]' then raise exception 'Give your job a title'; end if;
  if length(trim(p_title)) > 160 then raise exception 'Shorten the title to 160 characters or fewer'; end if;
  if p_purpose is null or p_purpose !~ '[^[:space:]]' then raise exception 'Describe what you need made'; end if;
  perform public.check_request_input(p_purpose, p_material, p_quantity, p_preferred_date, p_est_hours, p_file_url);

  -- Holding the project row makes teammates' requests queue up behind each other,
  -- so two sent at the same moment cannot both fit under the limit.
  select * into v_project from public.projects where id = p_project_id and public.is_project_member(id) for no key update;
  if not found then raise exception 'Choose one of your projects'; end if;
  -- Asked again now that the row is held: they may have been removed while waiting.
  if not public.is_project_member(v_project.id) then raise exception 'Choose one of your projects'; end if;
  if v_project.status = 'closed' then raise exception 'This project is closed'; end if;
  if not public.guide_ok(v_project.guide_id, v_project.guide_email) then
    raise exception 'This project needs a new faculty guide first';
  end if;
  select * into v_guide from public.resolve_guide(v_project.guide_id, v_project.guide_email, v_uid);

  select * into v_rules from public.booking_rules;
  v_pause := public.pause_until(v_uid, v_project.id);
  if v_pause is not null then
    raise exception 'New requests are paused until % because of missed slots. Speak to the workshop in-charge if this is wrong',
      to_char(v_pause at time zone 'Asia/Kolkata', 'DD Mon YYYY');
  end if;
  v_room := exists (select 1 from public.machines m join public.facilities f on f.id = m.facility_id where m.id = p_machine_id and f.kind = 'room');
  if exists (select 1 from public.requests where machine_id = p_machine_id and status = any (v_open)
             and (student_id = v_uid or project_id in (select project_id from public.project_members where student_id = v_uid and status = 'joined'))) then
    raise exception 'You or your team already have an open request for this machine';
  end if;
  if (select count(distinct machine_id) from public.requests where project_id = v_project.id and status = any (v_open)
        and facility_id not in (select id from public.facilities where kind = 'room'))
     >= v_rules.max_open_machines and not v_room then
    raise exception 'Your team already has open requests on % machines. Finish or cancel one first', v_rules.max_open_machines;
  end if;
  if (select count(*) from public.requests where student_id = v_uid and status = any (v_open)) >= v_rules.max_open_per_student then
    raise exception 'You already have % open requests. Finish or cancel one first', v_rules.max_open_per_student;
  end if;
  if (select count(*) from public.requests where student_id = v_uid and created_at > now() - interval '1 day')
     >= v_rules.max_requests_per_day then
    raise exception 'You have sent a lot of requests today. Try again tomorrow';
  end if;

  select facility_id into v_facility from public.machines
   where id = p_machine_id and active and status in ('available', 'in_use');
  if not found then raise exception 'That machine is not accepting requests'; end if;

  insert into public.requests (student_id, project_id, facility_id, machine_id, guide_id, guide_email, faculty_guide, title, purpose,
    material, quantity, preferred_date, est_hours, status, file_url, file_name, safety_confirmed, client_key)
  values (v_uid, v_project.id, v_facility, p_machine_id, v_guide.guide_id, v_guide.guide_email, v_guide.guide_name, trim(p_title), trim(p_purpose),
    nullif(trim(p_material), ''), p_quantity, p_preferred_date, p_est_hours, 'faculty_review',
    v_url, case when v_url is null then null else left(nullif(trim(p_file_name), ''), 255) end,
    coalesce(p_safety_confirmed, false), p_client_key)
  returning * into v_row;
  return v_row;
end $$;

-- A request on a project always uses the project's guide, including a guide that
-- changed while it was waiting. p_guide_email is only for requests made before projects.
create or replace function public.use_project_guide()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_p public.projects;
begin
  select * into v_p from public.projects where id = new.project_id;
  if v_p.guide_email is null then raise exception 'This project needs a new faculty guide first'; end if;
  new.guide_id := v_p.guide_id; new.guide_email := v_p.guide_email; new.faculty_guide := v_p.guide_name;
  return new;
end $$;
drop trigger if exists requests_use_project_guide on public.requests;
create trigger requests_use_project_guide before update of status on public.requests
  for each row when (new.project_id is not null and new.status = 'faculty_review' and old.status = 'changes_requested')
  execute function public.use_project_guide();

-- resubmit_request checks the guide first, so give it the project's guide to check.
-- p_quantity null keeps the quantity as it is.
drop function if exists public.resubmit_request(uuid, text, text, date, numeric, text, text, text);
create or replace function public.resubmit_request(
  p_request_id uuid, p_purpose text, p_material text, p_preferred_date date, p_est_hours numeric,
  p_file_url text default null, p_file_name text default null, p_guide_email text default null, p_quantity integer default null
) returns public.requests
language plpgsql security definer set search_path = '' as $$
declare v_req public.requests; v_row public.requests; v_project public.projects; v_guide record;
begin
  perform public.lock_schedule(false);
  select * into v_req from public.requests where id = p_request_id and student_id = auth.uid() for update;
  if not found or v_req.status <> 'changes_requested' then raise exception 'This request is not waiting for changes'; end if;
  perform public.check_request_input(p_purpose, p_material, p_quantity, p_preferred_date, p_est_hours, p_file_url);
  if v_req.project_id is not null then
    select * into v_project from public.projects where id = v_req.project_id;
    if not public.guide_ok(v_project.guide_id, v_project.guide_email) then raise exception 'This project needs a new faculty guide first'; end if;
    select * into v_guide from public.resolve_guide(v_project.guide_id, v_project.guide_email, auth.uid());
  elsif not public.guide_ok(v_req.guide_id, v_req.guide_email) then
    select * into v_guide from public.resolve_guide(null, p_guide_email, auth.uid());
  else
    select * into v_guide from public.resolve_guide(v_req.guide_id, v_req.guide_email, auth.uid());
  end if;
  update public.requests
     set purpose = coalesce(nullif(trim(p_purpose), ''), purpose),
         material = nullif(trim(p_material), ''),
         quantity = coalesce(p_quantity, quantity),
         preferred_date = p_preferred_date, est_hours = p_est_hours,
         file_url = case when p_file_url is null then file_url else nullif(trim(p_file_url), '') end,
         file_name = case when p_file_url is null then file_name
                          when nullif(trim(p_file_url), '') is null then null
                          else left(nullif(trim(p_file_name), ''), 255) end,
         guide_id = v_guide.guide_id, guide_email = v_guide.guide_email, faculty_guide = v_guide.guide_name,
         faculty_reviewed_at = null, reviewed_at = null, reviewed_by = null,
         status = 'faculty_review'
   where id = p_request_id returning * into v_row;
  return v_row;
end $$;

-- Approving a project's first request confirms the project.
create or replace function public.confirm_project_on_approval()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  update public.projects set status = 'active' where id = new.project_id and status = 'pending' and guide_id = new.guide_id;
  return null;
end $$;
drop trigger if exists requests_confirm_project on public.requests;
create trigger requests_confirm_project after update of status on public.requests
  for each row when (new.project_id is not null and old.status = 'faculty_review' and new.status = 'pending_approval')
  execute function public.confirm_project_on_approval();

-- One guide per project: the in-charge changes it on the project, not on one request.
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
  if v_req.project_id is not null then
    perform public.set_project_guide(v_req.project_id, p_guide_email);
    select * into v_row from public.requests where id = p_request_id;
  else
    select * into v_guide from public.resolve_guide(null, p_guide_email, v_req.student_id);
    update public.requests set guide_id = v_guide.guide_id, guide_email = v_guide.guide_email, faculty_guide = v_guide.guide_name
     where id = p_request_id returning * into v_row;
  end if;
  if v_row.status = 'faculty_review' and v_row.guide_id is distinct from v_req.guide_id then
    perform public.notify(v_row.guide_id, v_row.id, 'New request to approve: ' || coalesce(v_row.ref_code, '') || ' ' || coalesce(v_row.title, ''),
      'The workshop in-charge passed this request to you.', '#/faculty');
  end if;
  return v_row;
end $$;

-- A project whose starter goes away passes to the teammate who has been on it longest.
create or replace function public.hand_over_projects(p_student uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  update public.projects p set created_by = (select m.student_id from public.project_members m
      where m.project_id = p.id and m.status = 'joined' and m.student_id <> p_student order by m.added_at, m.student_id limit 1)
   where p.created_by = p_student and p.status <> 'closed';
  delete from public.project_members where student_id = p_student;
  -- Nobody left on it and nothing going on.
  update public.projects p set status = 'closed'
   where (p.created_by is null and p.status <> 'closed'
     and not exists (select 1 from public.project_members m where m.project_id = p.id and m.status = 'joined')
     and not exists (select 1 from public.requests r where r.project_id = p.id
           and r.status in ('faculty_review', 'pending_approval', 'changes_requested', 'scheduled', 'in_progress')));
end $$;
create or replace function public.hand_over_before_delete()
returns trigger language plpgsql security definer set search_path = '' as $$
begin perform public.hand_over_projects(old.id); return old; end $$;
drop trigger if exists profiles_hand_over_projects on public.profiles;
create trigger profiles_hand_over_projects before delete on public.profiles
  for each row execute function public.hand_over_before_delete();

-- A professor joining, leaving or being removed carries their projects along.
create or replace function public.projects_follow_guide()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'UPDATE' and old.role = 'student' and new.role <> 'student' then perform public.hand_over_projects(new.id); end if;
  if new.role = 'faculty' then
    update public.projects set guide_id = new.id where guide_id is null and guide_email = lower(new.email) and status <> 'closed';
    if found then
      perform public.notify(new.id, null, 'Projects are waiting for you', 'Students named you as faculty guide. Open the Projects tab to confirm.', '#/faculty');
    end if;
  elsif tg_op = 'UPDATE' and old.role = 'faculty' then
    insert into public.notifications (user_id, title, body, link)
    select created_by, 'Choose a new guide for ' || title, 'Your faculty guide is no longer on the portal. Open the project to name another.', '#/student'
      from public.projects where guide_id = new.id and status <> 'closed' and created_by is not null;
    update public.projects set guide_id = null, guide_email = null, guide_name = null, status = 'pending'
     where guide_id = new.id and status <> 'closed';
  end if;
  return null;
end $$;
drop trigger if exists profiles_projects_follow_guide on public.profiles;
create trigger profiles_projects_follow_guide after insert or update of role on public.profiles
  for each row execute function public.projects_follow_guide();

-- =====================================================================
-- 6. Weekly hours, checked when the in-charge books the slot
-- =====================================================================
create or replace function public.check_booking_limits(p_request public.requests, p_start timestamptz, p_end timestamptz)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_rules public.booking_rules; v_total numeric;
begin
  -- One at a time per project, so two bookings cannot both fit under the limit.
  perform 1 from public.projects where id = p_request.project_id for no key update;
  select * into v_rules from public.booking_rules;
  perform public.check_opening_hours(p_request.facility_id, p_start, p_end);
  -- The project's hours or the student's own across all projects, whichever is more.
  v_total := greatest(public.hours_in_week(p_request.project_id, p_request.student_id, p_start, p_request.id),
                      public.hours_in_week(null, p_request.student_id, p_start, p_request.id)) + extract(epoch from (p_end - p_start)) / 3600;
  if v_total > v_rules.weekly_hours
     and not exists (select 1 from public.facilities where id = p_request.facility_id and kind = 'room') then
    raise exception 'That would take this % to % hours that week, and the limit is %. Tick "Allow outside normal limits" if you mean it',
      case when p_request.project_id is null then 'student' else 'student or project' end,
      trim_scale(round(v_total, 1)), trim_scale(v_rules.weekly_hours);
  end if;
end $$;

-- =====================================================================
-- 7. Offers. When a booked slot is freed, the longest-waiting student with a
--    later slot on the same machine is offered it. Only jobs the in-charge has
--    already approved are moved; if there is none, the in-charge is told.
-- =====================================================================
create table if not exists public.slot_offers (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null references public.requests (id) on delete cascade,
  machine_id uuid not null references public.machines (id) on delete cascade,
  operator_id uuid references public.profiles (id) on delete cascade,   -- null for rooms and machines that need no operator
  during tstzrange not null,
  status text not null default 'open' check (status in ('open', 'accepted', 'declined', 'expired', 'withdrawn')),
  expires_at timestamptz not null,
  created_at timestamptz not null default now(),
  decided_at timestamptz
);
create unique index if not exists slot_offers_one_open on public.slot_offers (request_id) where status = 'open';
create index if not exists slot_offers_machine_idx on public.slot_offers (machine_id, status);
alter table public.slot_offers enable row level security;
drop policy if exists slot_offers_read on public.slot_offers;
create policy slot_offers_read on public.slot_offers for select to authenticated
  using (public.owns_request(request_id)
         or machine_id in (select id from public.machines where facility_id in (select public.my_facility_ids())));

create or replace function public.offer_slot(p_machine_id uuid, p_operator_id uuid, p_start timestamptz, p_end timestamptz)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_machine public.machines; v_req public.requests; v_during tstzrange; v_hours integer; v_when text; v_waiting integer;
begin
  if p_start is null or p_end is null or p_start < now() + interval '3 hours' then return; end if;
  v_during := tstzrange(p_start, p_end, '[)');
  select * into v_machine from public.machines where id = p_machine_id;
  if not found or not v_machine.active or v_machine.status in ('maintenance', 'out_of_service') then return; end if;
  if exists (select 1 from public.bookings where machine_id = p_machine_id and during && v_during) then return; end if;
  if exists (select 1 from public.slot_offers where machine_id = p_machine_id and during && v_during and status = 'open') then return; end if;
  begin perform public.check_opening_hours(v_machine.facility_id, p_start, p_end);
  exception when raise_exception then return; end;   -- a slot that was allowed as an exception
  v_when := to_char(p_start at time zone 'Asia/Kolkata', 'DD Mon YYYY, HH12:MI AM');

  if (exists (select 1 from public.profiles where id = p_operator_id and role = 'operator')
      or (p_operator_id is null and not v_machine.needs_operator))
     and not exists (select 1 from public.bookings where operator_id = p_operator_id and during && v_during) then
    select r.* into v_req from public.requests r
     where r.machine_id = p_machine_id and r.status = 'scheduled'
       and r.scheduled_start >= p_end and r.scheduled_end - r.scheduled_start <= p_end - p_start
       and not exists (select 1 from public.slot_offers o where o.request_id = r.id
                        and (o.status = 'open' or (o.machine_id = p_machine_id and o.during && v_during)))
       and public.pause_until(r.student_id, r.project_id) is null
     order by r.created_at limit 1;
    if v_req.id is not null then
      select offer_hours into v_hours from public.booking_rules;
      insert into public.slot_offers (request_id, machine_id, operator_id, during, expires_at)
      values (v_req.id, p_machine_id, p_operator_id, v_during,
              least(now() + make_interval(hours => v_hours), p_start - interval '2 hours'))
      on conflict do nothing;
      perform public.notify(v_req.student_id, v_req.id, 'An earlier slot is free: ' || coalesce(v_req.ref_code, '') || ' ' || coalesce(v_req.title, ''),
        'You can move to ' || v_when || '. Open your requests to accept it.', '#/student');
      return;
    end if;
  end if;

  select count(*) into v_waiting from public.requests where machine_id = p_machine_id and status = 'pending_approval';
  if v_waiting > 0 then
    perform public.notify_facility(v_machine.facility_id, null, 'A slot is free on ' || coalesce(v_machine.code || ' ', '') || v_machine.name,
      v_when || '. ' || v_waiting || case when v_waiting = 1 then ' request is' else ' requests are' end || ' waiting for this machine.');
  end if;
end $$;

-- Moves expired offers on to the next student, and clears out requests that were
-- sent back and forgotten. Runs every 10 minutes where pg_cron is available, and
-- whenever a student looks at their offers.
create or replace function public.run_housekeeping()
returns void language plpgsql security definer set search_path = '' as $$
declare o record;
begin
  -- Nothing to do is the usual case, so look before taking the lock.
  if not exists (select 1 from public.slot_offers where status = 'open' and expires_at <= now())
     and not exists (select 1 from public.requests where status = 'scheduled' and operator_id is null and scheduled_end <= now() - interval '1 day'
       and machine_id in (select id from public.machines where not needs_operator))
     and not exists (select 1 from public.requests where status = 'changes_requested'
       and updated_at < now() - make_interval(days => (select stale_days from public.booking_rules))) then return; end if;
  perform public.lock_schedule(true);
  for o in
    update public.slot_offers set status = 'expired', decided_at = now()
     where status = 'open' and expires_at <= now() returning *
  loop
    perform public.offer_slot(o.machine_id, o.operator_id, lower(o.during), upper(o.during));
  end loop;
  -- Rooms and other bookings without an operator finish by themselves. The day's
  -- grace leaves the in-charge time to mark a no-show.
  update public.requests set status = 'completed', started_at = scheduled_start, completed_at = scheduled_end
   where status = 'scheduled' and operator_id is null and scheduled_end <= now() - interval '1 day'
     and machine_id in (select id from public.machines where not needs_operator);
  for o in update public.requests set status = 'cancelled',
         incharge_note = 'Cancelled automatically because the changes asked for were not sent in time.'
   where id in (select id from public.requests where status = 'changes_requested'
                  and updated_at < now() - make_interval(days => (select stale_days from public.booking_rules))
                 for update skip locked) returning *
  loop
    perform public.notify(o.student_id, o.id, 'Request closed: ' || coalesce(o.ref_code, '') || ' ' || coalesce(o.title, ''),
      'The changes asked for were not sent in time. Send a new request when you are ready.', '#/student');
  end loop;
end $$;

create or replace function public.my_slot_offers()
returns table (id uuid, request_id uuid, starts_at timestamptz, ends_at timestamptz, expires_at timestamptz)
language plpgsql security definer set search_path = '' as $$
begin
  perform public.run_housekeeping();
  return query select o.id, o.request_id, lower(o.during),
      lower(o.during) + (r.scheduled_end - r.scheduled_start), o.expires_at
    from public.slot_offers o join public.requests r on r.id = o.request_id
   where r.student_id = auth.uid() and r.status = 'scheduled' and o.status = 'open' and o.expires_at > now();
end $$;

-- Returns 'accepted', 'declined' or 'gone' (someone took the slot first).
create or replace function public.respond_slot_offer(p_offer_id uuid, p_accept boolean)
returns text language plpgsql security definer set search_path = '' as $$
declare v_o public.slot_offers; v_r public.requests; v_m public.machines; v_end timestamptz;
begin
  perform public.lock_schedule(true);
  if p_accept is null then raise exception 'Choose whether to take the slot'; end if;
  -- The request first, then the offer: the same order everything else uses.
  select r.* into v_r from public.requests r join public.slot_offers o on o.request_id = r.id
   where o.id = p_offer_id and r.student_id = auth.uid() for update of r;
  if not found then raise exception 'That offer is not yours'; end if;
  select * into v_o from public.slot_offers where id = p_offer_id for update;
  if v_o.status <> 'open' or v_o.expires_at <= now() or v_r.status <> 'scheduled' then return 'gone'; end if;

  if not p_accept then
    update public.slot_offers set status = 'declined', decided_at = now() where id = p_offer_id;
    perform public.offer_slot(v_o.machine_id, v_o.operator_id, lower(v_o.during), upper(v_o.during));
    return 'declined';
  end if;

  select * into v_m from public.machines where id = v_o.machine_id for share;
  v_end := lower(v_o.during) + (v_r.scheduled_end - v_r.scheduled_start);
  if v_end > upper(v_o.during) or lower(v_o.during) >= v_r.scheduled_start or not v_m.active or v_m.status in ('maintenance', 'out_of_service')
     or not (exists (select 1 from public.profiles where id = v_o.operator_id and role = 'operator')
             or (v_o.operator_id is null and not v_m.needs_operator)) then
    update public.slot_offers set status = 'withdrawn', decided_at = now() where id = p_offer_id;
    return 'gone';
  end if;
  begin
    perform public.check_booking_limits(v_r, lower(v_o.during), v_end);
    delete from public.bookings where request_id = v_r.id;
    insert into public.bookings (request_id, machine_id, operator_id, during)
    values (v_r.id, v_o.machine_id, v_o.operator_id, tstzrange(lower(v_o.during), v_end, '[)'));
  exception when exclusion_violation or raise_exception then
    -- Taken, or over this week's limit. The block is undone, so the student keeps their original booking.
    update public.slot_offers set status = 'withdrawn', decided_at = now() where id = p_offer_id;
    return 'gone';
  end;
  update public.slot_offers set status = 'accepted', decided_at = now() where id = p_offer_id;
  update public.requests set operator_id = v_o.operator_id, scheduled_start = lower(v_o.during), scheduled_end = v_end where id = v_r.id;
  if v_r.operator_id is distinct from v_o.operator_id then
    perform public.notify(v_r.operator_id, v_r.id, 'Job moved to another operator: ' || coalesce(v_r.ref_code, ''), null, '#/operator');
  end if;
  -- Their old slot is free now, so pass it on.
  perform public.offer_slot(v_o.machine_id, v_r.operator_id, v_r.scheduled_start, v_r.scheduled_end);
  return 'accepted';
end $$;

-- An offer dies when the booking it was made against ends or moves.
create or replace function public.withdraw_offers()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  update public.slot_offers set status = 'withdrawn', decided_at = now() where request_id = new.id and status = 'open';
  return null;
end $$;
drop trigger if exists requests_withdraw_offers on public.requests;
create trigger requests_withdraw_offers after update on public.requests
  for each row when (old.status = 'scheduled' and (new.status <> 'scheduled'
    or new.scheduled_start is distinct from old.scheduled_start or new.scheduled_end is distinct from old.scheduled_end)) execute function public.withdraw_offers();

-- Offer the slot when a student cancels, or the in-charge turns a booked job away.
create or replace function public.offer_freed_slot()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform public.offer_slot(old.machine_id, old.operator_id, old.scheduled_start, old.scheduled_end);
  return null;
end $$;
drop trigger if exists requests_offer_freed_slot on public.requests;
-- Deferred to the end of the transaction, after the booking row is gone.
create constraint trigger requests_offer_freed_slot after update on public.requests
  deferrable initially deferred for each row
  when (old.status = 'scheduled' and new.status in ('cancelled', 'rejected', 'changes_requested'))
  execute function public.offer_freed_slot();

-- Requests already waiting for changes get the full time from today.
update public.requests set updated_at = now() where status = 'changes_requested';

-- =====================================================================
-- 8. Grants, live updates, schedule
-- =====================================================================
revoke all on public.projects, public.project_members, public.slot_offers from anon, authenticated;
grant select on public.projects, public.project_members, public.slot_offers to authenticated;

do $$
declare t text;
begin
  foreach t in array array['projects', 'project_members', 'slot_offers'] loop
    begin execute format('alter publication supabase_realtime add table public.%I', t);
    exception when duplicate_object then null; end;
  end loop;
end $$;

do $$ begin
  create extension if not exists pg_cron;
  perform cron.schedule('housekeeping', '*/10 * * * *', 'select public.run_housekeeping()');
exception when others then
  raise notice 'pg_cron is not available, so offers move on when students open their page: %', sqlerrm;
end $$;

do $$
declare f record;
  v_signed_in text[] := array['get_booking_rules', 'update_booking_rules', 'is_project_member', 'my_project_ids', 'runs_project', 'respond_project_invite', 'can_see_project',
    'create_project', 'add_project_member', 'remove_project_member', 'close_project', 'review_project', 'set_project_guide',
    'lift_pause', 'my_projects', 'project_details', 'my_pause', 'list_pauses', 'counted_no_shows', 'booked_hours_that_week', 'submit_request', 'resubmit_request', 'my_slot_offers', 'respond_slot_offer'];
  v_internal text[] := array['audit_project', 'audit_project_member', 'add_member_by_reg_no', 'pause_until', 'hours_in_week',
    'project_summary', 'invite_summary', 'hand_over_projects', 'hand_over_before_delete', 'use_project_guide', 'confirm_project_on_approval', 'projects_follow_guide', 'check_booking_limits',
    'offer_slot', 'run_housekeeping', 'withdraw_offers', 'offer_freed_slot'];
begin
  for f in select p.oid::regprocedure as sig, p.proname from pg_proc p
            where p.pronamespace = 'public'::regnamespace and p.proname = any (v_signed_in || v_internal)
  loop
    execute format('revoke execute on function %s from public, anon, authenticated', f.sig);
    if f.proname = any (v_signed_in) then execute format('grant execute on function %s to authenticated', f.sig); end if;
  end loop;
end $$;

notify pgrst, 'reload schema';
