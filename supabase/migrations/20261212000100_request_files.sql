-- =====================================================================
-- Drawing / CAD file link on a request.
-- The student's browser uploads the file to the student's own Google Drive
-- (or the student pastes a share link); only the link and file name are
-- stored here. Nothing is uploaded to Supabase.
-- Safe to run more than once.
-- =====================================================================

alter table public.requests add column if not exists file_url text;
alter table public.requests add column if not exists file_name text;

alter table public.requests drop constraint if exists requests_file_url_https;
alter table public.requests add constraint requests_file_url_https
  check (file_url is null or (file_url ~ '^https://' and length(file_url) <= 2000));
alter table public.requests drop constraint if exists requests_file_name_len;
alter table public.requests add constraint requests_file_name_len
  check (file_name is null or length(file_name) <= 255);

-- ---------------------------------------------------------------------
-- submit_request gains two optional arguments. Callers that do not send
-- them (the previous front end) keep working.
-- ---------------------------------------------------------------------
drop function if exists public.submit_request(uuid, uuid, text, text, text, integer, date, numeric);

create or replace function public.submit_request(
  p_machine_id uuid, p_guide_id uuid, p_title text, p_purpose text, p_material text,
  p_quantity integer, p_preferred_date date, p_est_hours numeric,
  p_file_url text default null, p_file_name text default null
) returns public.requests
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_facility uuid;
  v_guide_name text;
  v_url text := nullif(trim(p_file_url), '');
  v_row public.requests;
begin
  if v_uid is null then raise exception 'Sign in to submit a request'; end if;
  if coalesce(trim(p_title), '') = '' then raise exception 'Give your job a title'; end if;
  if coalesce(trim(p_purpose), '') = '' then raise exception 'Describe what you need made'; end if;
  if p_preferred_date is not null and p_preferred_date < current_date then
    raise exception 'Preferred date cannot be in the past';
  end if;
  if v_url is not null and v_url !~ '^https://' then
    raise exception 'The file link must start with https://';
  end if;

  select full_name into v_guide_name from public.profiles where id = p_guide_id and role = 'faculty';
  if not found then raise exception 'Choose your faculty guide from the list'; end if;

  select facility_id into v_facility from public.machines
   where id = p_machine_id and active and status in ('available', 'in_use');
  if not found then raise exception 'That machine is not accepting requests'; end if;

  insert into public.requests (student_id, facility_id, machine_id, guide_id, faculty_guide, title, purpose,
    material, quantity, preferred_date, est_hours, status, file_url, file_name)
  values (v_uid, v_facility, p_machine_id, p_guide_id, v_guide_name, trim(p_title), trim(p_purpose),
    nullif(trim(p_material), ''), p_quantity, p_preferred_date, p_est_hours, 'faculty_review',
    v_url, case when v_url is null then null else left(nullif(trim(p_file_name), ''), 255) end)
  returning * into v_row;
  return v_row;
end $$;

-- ---------------------------------------------------------------------
-- resubmit_request: p_file_url null keeps the current file, '' removes it,
-- a link replaces it.
-- ---------------------------------------------------------------------
drop function if exists public.resubmit_request(uuid, text, text, date, numeric);

create or replace function public.resubmit_request(
  p_request_id uuid, p_purpose text, p_material text, p_preferred_date date, p_est_hours numeric,
  p_file_url text default null, p_file_name text default null
) returns public.requests
language plpgsql security definer set search_path = '' as $$
declare v_row public.requests;
begin
  if nullif(trim(p_file_url), '') is not null and trim(p_file_url) !~ '^https://' then
    raise exception 'The file link must start with https://';
  end if;
  update public.requests
     set purpose = coalesce(nullif(trim(p_purpose), ''), purpose),
         material = nullif(trim(p_material), ''),
         preferred_date = p_preferred_date, est_hours = p_est_hours,
         file_url = case when p_file_url is null then file_url else nullif(trim(p_file_url), '') end,
         file_name = case when p_file_url is null then file_name
                          when nullif(trim(p_file_url), '') is null then null
                          else left(nullif(trim(p_file_name), ''), 255) end,
         status = case when guide_id is not null then 'faculty_review'::public.request_status
                       else 'pending_approval'::public.request_status end
   where id = p_request_id and student_id = auth.uid() and status = 'changes_requested'
  returning * into v_row;
  if not found then raise exception 'This request is not waiting for changes'; end if;
  return v_row;
end $$;

revoke execute on function public.submit_request(uuid, uuid, text, text, text, integer, date, numeric, text, text) from public, anon;
revoke execute on function public.resubmit_request(uuid, text, text, date, numeric, text, text) from public, anon;
grant execute on function public.submit_request(uuid, uuid, text, text, text, integer, date, numeric, text, text) to authenticated;
grant execute on function public.resubmit_request(uuid, text, text, date, numeric, text, text) to authenticated;

notify pgrst, 'reload schema';
