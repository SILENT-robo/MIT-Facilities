-- The first schema, recovered from the live project's migration history so the
-- database can be rebuilt from this folder. Already applied to production.

create extension if not exists btree_gist;

create type public.user_role as enum ('student','faculty','technician','admin');
create type public.request_status as enum ('draft','pending_approval','changes_requested','approved','rejected','scheduled','in_progress','completed','cancelled');
create type public.approval_decision as enum ('pending','approved','rejected','changes_requested','skipped');

-- PROFILES
create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text not null unique,
  full_name text,
  reg_no text,
  department text,
  role public.user_role not null default 'student',
  created_at timestamptz not null default now()
);

create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id, email, full_name)
  values (new.id, new.email, coalesce(new.raw_user_meta_data->>'full_name', split_part(new.email, '@', 1)));
  return new;
end $$;
revoke all on function public.handle_new_user() from public, anon, authenticated;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

create or replace function public.has_role(r public.user_role)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.profiles where id = (select auth.uid()) and role = r)
$$;
revoke all on function public.has_role(public.user_role) from public, anon;
grant execute on function public.has_role(public.user_role) to authenticated;

-- FACILITIES
create table public.facilities (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique,
  name text not null,
  description text,
  rules text,
  location_text text,
  location_map_url text,
  photo_url text,
  opening_hours text,
  in_charge_id uuid references public.profiles(id) on delete set null,
  form_schema jsonb not null default '[]'::jsonb,
  active boolean not null default true,
  created_at timestamptz not null default now()
);
create index on public.facilities (in_charge_id);

create table public.workflow_steps (
  id uuid primary key default gen_random_uuid(),
  facility_id uuid not null references public.facilities(id) on delete cascade,
  step_order int not null check (step_order > 0),
  name text not null,
  approver_id uuid references public.profiles(id) on delete set null,
  requires_student_guide boolean not null default false,
  created_at timestamptz not null default now(),
  unique (facility_id, step_order)
);
create index on public.workflow_steps (approver_id);

create table public.machines (
  id uuid primary key default gen_random_uuid(),
  facility_id uuid not null references public.facilities(id) on delete cascade,
  name text not null,
  active boolean not null default true
);
create index on public.machines (facility_id);

create table public.availability_slots (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid references public.profiles(id) on delete cascade,
  machine_id uuid references public.machines(id) on delete cascade,
  day_of_week smallint not null check (day_of_week between 0 and 6),
  start_time time not null,
  end_time time not null,
  check (end_time > start_time),
  check ((profile_id is not null)::int + (machine_id is not null)::int = 1)
);
create index on public.availability_slots (profile_id);
create index on public.availability_slots (machine_id);

-- REQUESTS
create table public.requests (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references public.profiles(id) on delete cascade,
  facility_id uuid not null references public.facilities(id) on delete restrict,
  guide_id uuid references public.profiles(id) on delete set null,
  form_data jsonb not null default '{}'::jsonb,
  status public.request_status not null default 'draft',
  current_step int not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index on public.requests (student_id);
create index on public.requests (facility_id);
create index on public.requests (guide_id);

create table public.request_files (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null references public.requests(id) on delete cascade,
  storage_path text not null,
  file_name text not null,
  size_bytes bigint,
  created_at timestamptz not null default now()
);
create index on public.request_files (request_id);

create table public.approvals (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null references public.requests(id) on delete cascade,
  step_id uuid references public.workflow_steps(id) on delete set null,
  approver_id uuid not null references public.profiles(id) on delete cascade,
  decision public.approval_decision not null default 'pending',
  comment text,
  token_hash text unique,
  token_expires_at timestamptz,
  token_used_at timestamptz,
  decided_at timestamptz,
  notified_at timestamptz,
  created_at timestamptz not null default now()
);
create index on public.approvals (request_id);
create index on public.approvals (approver_id);
create index on public.approvals (step_id);

create table public.bookings (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null references public.requests(id) on delete cascade,
  machine_id uuid not null references public.machines(id) on delete restrict,
  during tstzrange not null,
  created_at timestamptz not null default now(),
  exclude using gist (machine_id with =, during with &&)
);
create index on public.bookings (request_id);

-- ROW LEVEL SECURITY
alter table public.profiles enable row level security;
alter table public.facilities enable row level security;
alter table public.workflow_steps enable row level security;
alter table public.machines enable row level security;
alter table public.availability_slots enable row level security;
alter table public.requests enable row level security;
alter table public.request_files enable row level security;
alter table public.approvals enable row level security;
alter table public.bookings enable row level security;

-- profiles: any signed-in user can read; users edit only their own basic fields (not role)
create policy profiles_read on public.profiles for select to authenticated using (true);
create policy profiles_update_own on public.profiles for update to authenticated
  using (id = (select auth.uid())) with check (id = (select auth.uid()));
revoke update on public.profiles from authenticated;
grant update (full_name, reg_no, department) on public.profiles to authenticated;

-- facility directory, workflow, machines, availability: readable by signed-in users, writable by admins
create policy facilities_read on public.facilities for select to authenticated using (true);
create policy facilities_admin_write on public.facilities for all to authenticated
  using (public.has_role('admin')) with check (public.has_role('admin'));

create policy steps_read on public.workflow_steps for select to authenticated using (true);
create policy steps_admin_write on public.workflow_steps for all to authenticated
  using (public.has_role('admin')) with check (public.has_role('admin'));

create policy machines_read on public.machines for select to authenticated using (true);
create policy machines_admin_write on public.machines for all to authenticated
  using (public.has_role('admin')) with check (public.has_role('admin'));

create policy slots_read on public.availability_slots for select to authenticated using (true);
create policy slots_write_own_or_admin on public.availability_slots for all to authenticated
  using (profile_id = (select auth.uid()) or public.has_role('admin'))
  with check (profile_id = (select auth.uid()) or public.has_role('admin'));

-- requests
create policy requests_read on public.requests for select to authenticated using (
  student_id = (select auth.uid())
  or guide_id = (select auth.uid())
  or public.has_role('admin')
  or exists (select 1 from public.approvals a where a.request_id = requests.id and a.approver_id = (select auth.uid()))
  or exists (select 1 from public.facilities f where f.id = requests.facility_id and f.in_charge_id = (select auth.uid()))
);
create policy requests_insert_own on public.requests for insert to authenticated
  with check (student_id = (select auth.uid()) and status = 'draft');
create policy requests_update_own_open on public.requests for update to authenticated
  using (student_id = (select auth.uid()) and status in ('draft','changes_requested'))
  with check (student_id = (select auth.uid()) and status in ('draft','changes_requested'));

create policy files_read on public.request_files for select to authenticated using (
  exists (select 1 from public.requests r where r.id = request_files.request_id)
);
create policy files_insert_own on public.request_files for insert to authenticated with check (
  exists (select 1 from public.requests r where r.id = request_files.request_id and r.student_id = (select auth.uid()))
);

-- approvals: read-only for clients; decisions are written by server-side functions
create policy approvals_read on public.approvals for select to authenticated using (
  approver_id = (select auth.uid())
  or public.has_role('admin')
  or exists (select 1 from public.requests r where r.id = approvals.request_id and r.student_id = (select auth.uid()))
);

-- bookings: readable by signed-in users (to show free slots); writes via server-side functions
create policy bookings_read on public.bookings for select to authenticated using (true);
