-- Class groups, no-show tracking and in-app notifications.
-- Run 20261209000100_no_show_status.sql first (it adds the 'no_show' status).

-- =====================================================================
-- 1. Class roster: each student records their class and division.
-- =====================================================================
alter table public.profiles add column if not exists class_name text;
create index if not exists profiles_class_idx on public.profiles (class_name) where role = 'student';

-- Students may now edit their class as well.
grant update (full_name, reg_no, department, class_name) on public.profiles to authenticated;

-- Faculty can read student profiles so they can group a whole class.
drop policy if exists profiles_read_students_for_faculty on public.profiles;
create policy profiles_read_students_for_faculty on public.profiles
  for select to authenticated using (role = 'student' and public.is_faculty());

-- =====================================================================
-- 2. Class groups. A faculty member splits a class into groups, edits them
--    while they are a draft, then publishes. Published groups are locked.
-- =====================================================================
create table if not exists public.class_groupings (
  id uuid primary key default gen_random_uuid(),
  faculty_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  class_name text not null,
  title text not null,
  status text not null default 'draft' check (status in ('draft', 'published')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  published_at timestamptz
);
create index if not exists class_groupings_faculty_idx on public.class_groupings (faculty_id);

create table if not exists public.class_group_members (
  grouping_id uuid not null references public.class_groupings (id) on delete cascade,
  group_no integer not null check (group_no > 0),
  student_id uuid not null references public.profiles (id) on delete cascade,
  primary key (grouping_id, student_id)
);
create index if not exists class_group_members_student_idx on public.class_group_members (student_id);

alter table public.class_groupings enable row level security;
alter table public.class_group_members enable row level security;

drop trigger if exists class_groupings_touch on public.class_groupings;
create trigger class_groupings_touch before update on public.class_groupings
  for each row execute function public.touch_updated_at();

create or replace function public.owns_grouping(p_grouping_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.class_groupings
                  where id = p_grouping_id and faculty_id = (select auth.uid()))
$$;
create or replace function public.in_published_grouping(p_grouping_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.class_group_members m
                   join public.class_groupings g on g.id = m.grouping_id
                  where m.grouping_id = p_grouping_id and g.status = 'published'
                    and m.student_id = (select auth.uid()))
$$;

-- Read: the faculty who made it, the in-charge, and students in a published one.
drop policy if exists class_groupings_read on public.class_groupings;
create policy class_groupings_read on public.class_groupings for select to authenticated
  using (faculty_id = (select auth.uid()) or public.is_incharge() or public.in_published_grouping(id));
drop policy if exists class_group_members_read on public.class_group_members;
create policy class_group_members_read on public.class_group_members for select to authenticated
  using (public.owns_grouping(grouping_id) or public.is_incharge() or public.in_published_grouping(grouping_id));
-- All writes go through the functions below.

-- Save (create or replace) a draft. p_members: [{"student_id": "...", "group_no": 1}, ...]
create or replace function public.save_class_grouping(
  p_grouping_id uuid, p_class_name text, p_title text, p_members jsonb
) returns public.class_groupings
language plpgsql security definer set search_path = '' as $$
declare v_row public.class_groupings;
begin
  if not public.is_faculty() then raise exception 'Only faculty can make class groups'; end if;
  if coalesce(trim(p_class_name), '') = '' then raise exception 'Choose a class'; end if;
  if jsonb_typeof(p_members) <> 'array' or jsonb_array_length(p_members) = 0 then
    raise exception 'There are no students to group';
  end if;

  if p_grouping_id is null then
    insert into public.class_groupings (faculty_id, class_name, title)
    values (auth.uid(), trim(p_class_name), coalesce(nullif(trim(p_title), ''), trim(p_class_name) || ' groups'))
    returning * into v_row;
  else
    update public.class_groupings
       set class_name = trim(p_class_name),
           title = coalesce(nullif(trim(p_title), ''), title)
     where id = p_grouping_id and faculty_id = auth.uid() and status = 'draft'
    returning * into v_row;
    if not found then raise exception 'These groups are published and locked, or they are not yours'; end if;
    delete from public.class_group_members where grouping_id = v_row.id;
  end if;

  insert into public.class_group_members (grouping_id, group_no, student_id)
  select v_row.id, (m->>'group_no')::integer, (m->>'student_id')::uuid
    from jsonb_array_elements(p_members) m
    join public.profiles p on p.id = (m->>'student_id')::uuid and p.role = 'student';
  return v_row;
end $$;

-- Publish: locks the groups and tells each student their group.
create or replace function public.publish_class_grouping(p_grouping_id uuid)
returns public.class_groupings
language plpgsql security definer set search_path = '' as $$
declare v_row public.class_groupings;
begin
  update public.class_groupings set status = 'published', published_at = now()
   where id = p_grouping_id and faculty_id = auth.uid() and status = 'draft'
  returning * into v_row;
  if not found then raise exception 'These groups are already published, or they are not yours'; end if;

  insert into public.notifications (user_id, title, body, link)
  select m.student_id,
         'You are in group ' || m.group_no || ' for ' || v_row.title,
         'Your faculty published the groups for ' || v_row.class_name || '. Open the student page to see your group.',
         '#/student'
    from public.class_group_members m where m.grouping_id = v_row.id;
  return v_row;
end $$;

-- Drafts can be deleted. Published groups stay as a record.
create or replace function public.delete_class_grouping(p_grouping_id uuid)
returns void
language plpgsql security definer set search_path = '' as $$
begin
  delete from public.class_groupings
   where id = p_grouping_id and faculty_id = auth.uid() and status = 'draft';
  if not found then raise exception 'Only your draft groups can be deleted'; end if;
end $$;

-- A student's published groups, with teammates' names.
create or replace function public.my_class_groups()
returns table (grouping_id uuid, title text, class_name text, faculty_name text, group_no integer,
               member_name text, member_reg_no text, member_email text, is_me boolean)
language sql stable security definer set search_path = '' as $$
  select g.id, g.title, g.class_name, f.full_name, mine.group_no,
         p.full_name, p.reg_no, p.email, p.id = (select auth.uid())
    from public.class_group_members mine
    join public.class_groupings g on g.id = mine.grouping_id and g.status = 'published'
    left join public.profiles f on f.id = g.faculty_id
    join public.class_group_members other on other.grouping_id = mine.grouping_id and other.group_no = mine.group_no
    join public.profiles p on p.id = other.student_id
   where mine.student_id = (select auth.uid())
   order by g.published_at desc, p.full_name
$$;

-- =====================================================================
-- 3. Notifications (in-app).
-- =====================================================================
create table if not exists public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  request_id uuid references public.requests (id) on delete cascade,
  title text not null,
  body text,
  link text,
  read_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists notifications_user_idx on public.notifications (user_id, created_at desc);
alter table public.notifications enable row level security;

drop policy if exists notifications_read_own on public.notifications;
create policy notifications_read_own on public.notifications for select to authenticated
  using (user_id = (select auth.uid()));
drop policy if exists notifications_update_own on public.notifications;
create policy notifications_update_own on public.notifications for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
revoke insert, update, delete on public.notifications from authenticated, anon;
grant select on public.notifications to authenticated;
grant update (read_at) on public.notifications to authenticated;

create or replace function public.notify(p_user uuid, p_request uuid, p_title text, p_body text, p_link text)
returns void language sql security definer set search_path = '' as $$
  insert into public.notifications (user_id, request_id, title, body, link)
  select p_user, p_request, p_title, p_body, p_link where p_user is not null
$$;
revoke execute on function public.notify(uuid, uuid, text, text, text) from public, anon, authenticated;

create or replace function public.notify_incharges(p_request uuid, p_title text, p_body text)
returns void language sql security definer set search_path = '' as $$
  insert into public.notifications (user_id, request_id, title, body, link)
  select id, p_request, p_title, p_body, '#/incharge' from public.profiles where role in ('incharge', 'admin')
$$;
revoke execute on function public.notify_incharges(uuid, text, text) from public, anon, authenticated;

-- One trigger turns every request step into notifications.
create or replace function public.notify_request_change()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_job text := coalesce(new.ref_code, 'Request') || ' ' || coalesce(new.title, '');
  v_student text;
  v_slot text;
  v_old text := case when tg_op = 'UPDATE' then old.status::text end;
begin
  select coalesce(full_name, email) into v_student from public.profiles where id = new.student_id;
  if new.scheduled_start is not null then
    v_slot := to_char(new.scheduled_start at time zone 'Asia/Kolkata', 'DD Mon YYYY, HH12:MI AM')
              || ' to ' || to_char(new.scheduled_end at time zone 'Asia/Kolkata', 'HH12:MI AM');
  end if;

  if tg_op = 'INSERT' then
    if new.status = 'faculty_review' then
      perform public.notify(new.guide_id, new.id, 'New request to approve: ' || v_job,
        coalesce(v_student, 'A student') || ' named you as faculty guide.', '#/faculty');
      perform public.notify(new.student_id, new.id, 'Request sent: ' || v_job,
        'Your request is waiting for ' || coalesce(new.faculty_guide, 'your faculty guide') || '.', '#/student');
    end if;
    return new;
  end if;

  -- Rescheduled without a status change.
  if new.status = 'scheduled' and v_old = 'scheduled'
     and (new.scheduled_start is distinct from old.scheduled_start or new.scheduled_end is distinct from old.scheduled_end) then
    perform public.notify(new.student_id, new.id, 'Slot changed: ' || v_job, 'New slot: ' || v_slot || '.', '#/student');
    perform public.notify(new.operator_id, new.id, 'Job rescheduled: ' || v_job, 'New slot: ' || v_slot || '.', '#/operator');
    return new;
  end if;

  if new.status = old.status then return new; end if;

  case new.status
    when 'faculty_review' then
      perform public.notify(new.guide_id, new.id, 'Request resubmitted: ' || v_job,
        coalesce(v_student, 'The student') || ' made the changes you asked for.', '#/faculty');
    when 'pending_approval' then
      if v_old = 'faculty_review' then
        perform public.notify(new.student_id, new.id, 'Approved by your faculty guide: ' || v_job,
          'It is now with the workshop in-charge for a machine slot.', '#/student');
      end if;
      perform public.notify_incharges(new.id, 'New request to schedule: ' || v_job,
        coalesce(v_student, 'A student') || ' needs a machine slot.');
    when 'changes_requested' then
      perform public.notify(new.student_id, new.id, 'Changes requested: ' || v_job,
        coalesce(case when v_old = 'faculty_review' then new.faculty_note else new.incharge_note end, 'Open the request to see what to change.'),
        '#/student');
    when 'rejected' then
      perform public.notify(new.student_id, new.id, 'Request rejected: ' || v_job,
        coalesce(case when v_old = 'faculty_review' then new.faculty_note else new.incharge_note end, ''), '#/student');
    when 'scheduled' then
      perform public.notify(new.student_id, new.id, 'Slot confirmed: ' || v_job,
        'Your machine slot is ' || coalesce(v_slot, 'set') || '.', '#/student');
      perform public.notify(new.operator_id, new.id, 'New job assigned: ' || v_job,
        'Slot: ' || coalesce(v_slot, 'set') || '.', '#/operator');
    when 'in_progress' then
      perform public.notify(new.student_id, new.id, 'On the machine now: ' || v_job, null, '#/student');
    when 'completed' then
      perform public.notify(new.student_id, new.id, 'Job completed: ' || v_job,
        'Your part is ready to collect from the machine shop.', '#/student');
    when 'cancelled' then
      perform public.notify(new.guide_id, new.id, 'Request cancelled: ' || v_job,
        coalesce(v_student, 'The student') || ' cancelled it.', '#/faculty');
      if v_old = 'scheduled' then
        perform public.notify(old.operator_id, new.id, 'Job cancelled: ' || v_job, 'The slot ' || coalesce(v_slot, '') || ' is free again.', '#/operator');
      end if;
      if v_old in ('pending_approval', 'scheduled') then
        perform public.notify_incharges(new.id, 'Request cancelled: ' || v_job, coalesce(v_student, 'The student') || ' cancelled it.');
      end if;
    when 'no_show' then
      perform public.notify(new.student_id, new.id, 'Marked as no-show: ' || v_job,
        'You did not turn up for your slot. Repeated no-shows move your future requests down the queue.', '#/student');
      perform public.notify(new.guide_id, new.id, 'Student no-show: ' || v_job,
        coalesce(v_student, 'The student') || ' missed the slot ' || coalesce(v_slot, '') || '.', '#/faculty');
    else null;
  end case;
  return new;
end $$;

drop trigger if exists requests_notify on public.requests;
create trigger requests_notify after insert or update on public.requests
  for each row execute function public.notify_request_change();

-- =====================================================================
-- 4. No-shows. The in-charge or the job's operator marks a scheduled
--    slot that has started without the student.
-- =====================================================================
alter table public.requests
  add column if not exists no_show_at timestamptz,
  add column if not exists no_show_by uuid references public.profiles (id) on delete set null;

create or replace function public.mark_no_show(p_request_id uuid, p_note text default null)
returns public.requests
language plpgsql security definer set search_path = '' as $$
declare v_req public.requests; v_row public.requests;
begin
  select * into v_req from public.requests where id = p_request_id for update;
  if not found then raise exception 'Request not found'; end if;
  if not (public.is_incharge() or v_req.operator_id = auth.uid()) then
    raise exception 'Only the in-charge or the job''s operator can mark a no-show';
  end if;
  if v_req.status <> 'scheduled' then raise exception 'Only a scheduled job that has not started can be a no-show'; end if;
  if v_req.scheduled_start > now() then raise exception 'The slot has not started yet'; end if;

  update public.requests
     set status = 'no_show', no_show_at = now(), no_show_by = auth.uid(),
         operator_note = coalesce(nullif(trim(p_note), ''), operator_note)
   where id = p_request_id returning * into v_row;
  -- Free whatever is left of the slot.
  delete from public.bookings where request_id = p_request_id and upper(during) > now();
  return v_row;
end $$;

revoke execute on function public.save_class_grouping(uuid, text, text, jsonb) from public, anon;
revoke execute on function public.publish_class_grouping(uuid) from public, anon;
revoke execute on function public.delete_class_grouping(uuid) from public, anon;
revoke execute on function public.my_class_groups() from public, anon;
revoke execute on function public.mark_no_show(uuid, text) from public, anon;
grant execute on function public.save_class_grouping(uuid, text, text, jsonb) to authenticated;
grant execute on function public.publish_class_grouping(uuid) to authenticated;
grant execute on function public.delete_class_grouping(uuid) to authenticated;
grant execute on function public.my_class_groups() to authenticated;
grant execute on function public.mark_no_show(uuid, text) to authenticated;

-- =====================================================================
-- 5. Realtime for the new tables.
-- =====================================================================
do $$ begin
  alter publication supabase_realtime add table public.notifications;
exception when duplicate_object then null; end $$;
do $$ begin
  alter publication supabase_realtime add table public.class_groupings;
exception when duplicate_object then null; end $$;
do $$ begin
  alter publication supabase_realtime add table public.class_group_members;
exception when duplicate_object then null; end $$;
