-- Students can name any School of Mechanical Engineering professor as their
-- faculty guide, even one who has no portal account yet.
--
-- 1. faculty_directory: the 149 professors from manipal.edu (same list as
--    src/data/faculty.json), keyed by lower-case email.
-- 2. requests.guide_email: who the student picked. guide_id stays null until
--    that professor has a faculty account.
-- 3. When someone with a directory email has a confirmed account, they are
--    made faculty automatically, and any requests waiting for them are linked
--    to them (and they get a notification for each).
--
-- Security: this trusts the account's email. Keep "Confirm email" on in
-- Supabase Auth so nobody can sign up with a professor's address they don't own.

create table if not exists public.faculty_directory (
  email text primary key check (email = lower(email)),
  name text not null,
  title text
);
alter table public.faculty_directory enable row level security;
drop policy if exists faculty_directory_read on public.faculty_directory;
create policy faculty_directory_read on public.faculty_directory for select to authenticated using (true);
grant select on public.faculty_directory to authenticated;

insert into public.faculty_directory (email, name, title) values
  ('anupama.hiremath@manipal.edu', 'Dr. Anupama Rajendra Hiremath', 'Associate Professor'),
  ('asha.cs@manipal.edu', 'Dr. Asha C S', 'Associate Professor'),
  ('ashish.agrawal@manipal.edu', 'Dr. Ashish Agrawal', 'Assistant Professor'),
  ('bhagya.hegde@manipal.edu', 'Dr. Bhagyalaxmi', 'Assistant Professor - Senior Scale'),
  ('chandra.kini@manipal.edu', 'Dr. Chandrakant R Kini', 'Professor'),
  ('chethan.kn@manipal.edu', 'Dr. Chethan K N', 'Associate Professor'),
  ('gurumurthy.bm@manipal.edu', 'Dr. Gurumurthy B M', 'Associate Professor'),
  ('harish.kamath@manipal.edu', 'Dr. Harishkumar Kamat', 'Assistant Professor - Senior Scale'),
  ('ishwar.bhiradi@manipal.edu', 'Dr. Ishwar Bhiradi', 'Assistant Professor - Senior Scale'),
  ('jibitesh.panda@manipal.edu', 'Dr. Jibitesh Kumar Panda', 'Assistant Professor'),
  ('itendra.katiyar@manipal.edu', 'Dr. Jitendra Kumar Katiyar', 'Associate Professor'),
  ('abhimanyu.patro@manipal.edu', 'Dr. K Abhimanyu Kumar Patro', 'Associate Professor'),
  ('rao.karthik@manipal.edu', 'Dr. Karthik Rao M C', 'Assistant Professor - Senior Scale'),
  ('kirana.kumarap@manipal.edu', 'Dr. Kirana Kumara P', 'Assistant Professor - Senior Scale'),
  ('laxmikant.keni@manipal.edu', 'Dr. Laxmikant G Keni', 'Associate Professor'),
  ('manjunath.shetty@manipal.edu', 'Dr. Manjunath Shetty', 'Assistant Professor - Senior Scale'),
  ('murali.kakunje@manipal.edu', 'Dr. Muralishwara K', 'Associate Professor'),
  ('nakul.s@manipal.edu', 'Dr. Nakul Sreedhar', 'Assistant Professor - Senior Scale'),
  ('nitish.kumar@manipal.edu', 'Dr. Nitish Kumar', 'Assistant Professor'),
  ('padmaraj.nh@manipal.edu', 'Dr. Padmaraj N H', 'Associate Professor'),
  ('prajwal.shenoy@manipal.edu', 'Dr. Prajwal Shenoy T', 'Associate Professor'),
  ('p.raghavendra@manipal.edu', 'Dr. Raghavendra Rao P', 'Assistant Professor'),
  ('ramakrishna.vikas@manipal.edu', 'Dr. Ramakrishna Vikas Sadanand', 'Assistant Professor - Senior Scale'),
  ('siddappa.bekinal@manipal.edu', 'Dr. Siddappa I Bekinal', 'Professor'),
  ('subramanya.prabhu@manipal.edu', 'Dr. Subramanya R Prabhu', 'Assistant Professor - Selection Grade'),
  ('sk.bhat@manipal.edu', 'Dr. Subraya Krishna Bhat', 'Assistant Professor - Senior Scale'),
  ('umesh.sahu@manipal.edu', 'Dr. Umesh Kumar Sahu', 'Associate Professor'),
  ('vikas.panwar@manipal.edu', 'Dr. Vikas Singh Panwar', 'Assistant Professor - Senior Scale'),
  ('a.barboza@manipal.edu', 'Mr. Augustine B V Barboza', 'Additional Professor'),
  ('pavan.prabhakar@manipal.edu', 'Mr. D A P Prabhakar', 'Assistant Professor'),
  ('gowrav.shenoy@manipal.edu', 'Mr. Gowrava Shenoy B', 'Assistant Professor - Senior Scale'),
  ('rakeshl.pillai@manipal.edu', 'Mr. Rakesh L', 'Assistant Professor - Senior Scale'),
  ('sivayazi.k@manipal.edu', 'Dr. Sivayazi Kappagantula', 'Assistant Professor'),
  ('shetty.divya@manipal.edu', 'Dr. Divya D Shetty', 'Assistant Professor - Senior Scale'),
  ('navaneeth.kv@manipal.edu', 'Mr. Navaneeth Krishna Vernekar V', 'Assistant Professor - Senior Scale'),
  ('nithesh.naik@manipal.edu', 'Mr Nithesh Naik', 'Assistant Professor-Senior Scale'),
  ('ranju.mamachan@manipal.edu', 'Mr Ranju Mamachan', 'Assistant Professor'),
  ('satisha.prabhu@manipal.edu', 'Mr Satisha Prabhu', 'Assistant Professor-Senior Scale'),
  ('shenoy.vishal@manipal.edu', 'Mr. Vishal Shenoy P', 'Assistant Professor - Senior Scale'),
  ('maithri.m@manipal.edu', 'Ms. Maithri M', 'Assistant Professor - Senior Scale'),
  ('thara.reshma@manipal.edu', 'Dr. Thara Reshma I V', 'Assistant Professor - Senior Scale'),
  ('umanath.rp@manipal.edu', 'Dr. Umanath R Poojary', 'Assistant Professor - Selection Grade'),
  ('vijaybabu.k@manipal.edu', 'Dr. Vijay Babu Koreboina', 'Associate Professor'),
  ('vijay.gs@manipal.edu', 'Dr. Vijay G S', 'Professor'),
  ('vijay.mohan@manipal.edu', 'Dr. Vijay Mohan', 'Associate Professor'),
  ('vishnu.nair@manipal.edu', 'Dr. Vishnu G Nair', 'Associate Professor'),
  ('vishwanath.managuli@manipal.edu', 'Dr. Vishwanath Managuli', 'Associate Professor'),
  ('yogish.pai@manipal.edu', 'Dr. Yogeesha Pai', 'Associate Professor'),
  ('dj.noronha@manipal.edu', 'Mr. Dilifa Jossley Noronha', 'Assistant Professor - Senior Scale'),
  ('george.varghese@manipal.edu', 'Mr. George Varghese', 'Assistant Professor - Senior Scale'),
  ('jonathan.m@manipal.edu', 'Mr. Jonathan Monteiro', 'Assistant Professor - Senior Scale'),
  ('kevin.amith@manipal.edu', 'Mr. Kevin Amith Mathias', 'Assistant Professor - Selection Grade'),
  ('krishna.kumar@manipal.edu', 'Mr. Krishna Kumar P', 'Assistant Professor - Senior Scale'),
  ('mahesh.inamdar@manipal.edu', 'Dr Mahesh Anil Inamdar', 'Assistant Professor'),
  ('satish.shenoy@manipal.edu', 'Dr Satish Shenoy B', 'Professor'),
  ('sawan.shetty@manipal.edu', 'Dr. Sawan Shetty', 'Associate Professor'),
  ('smak.quadri@manipal.edu', 'Dr. Shah Mohammed Abdul Khader', 'Professor'),
  ('shashikumar.cm@manipal.edu', 'Dr. Shashikumar C M', 'Associate Professor'),
  ('shiva.kumar@manipal.edu', 'Dr. Shiva Kumar', 'Professor'),
  ('shiva.b@manipal.edu', 'Dr B Shivamurthy', 'Professor'),
  ('shilpa.suresh@manipal.edu', 'Dr. Shilpa Suresh', 'Associate Professor'),
  ('prakash.ym@manipal.edu', 'Dr. Shivaprakash Y M', 'Professor'),
  ('ss.hiremath@manipal.edu', 'Dr. Shivashankarayya Hiremath', 'Associate Professor'),
  ('ys.upadhyaya@manipal.edu', 'Dr. Shrihari Upadhyaya Y', 'Additional Professor'),
  ('shweta.vincent@manipal.edu', 'Dr. Shweta Vincent', 'Additional Professor'),
  ('sooraj.m@manipal.edu', 'Dr. Sooraj Mohan', 'Assistant Professor - Senior Scale'),
  ('spoorthi.shekar@manipal.edu', 'Dr. Spoorthi Singh', 'Associate Professor'),
  ('sowmya.gupta@manipal.edu', 'Dr. Sowmya Gupta', 'Assistant Professor'),
  ('sriharsha.hegde@manipal.edu', 'Dr. Sriharsha Hegde', 'Associate Professor'),
  ('srinivas.g@manipal.edu', 'Dr. Srinivas G', 'Associate Professor'),
  ('srinivas.shenoy@manipal.edu', 'Dr. Srinivas Shenoy H', 'Associate Professor'),
  ('subash.acharya@manipal.edu', 'Dr. Subash Acharya', 'Associate Professor'),
  ('suhas.kowshik@manipal.edu', 'Dr. Suhas Kowshik C S', 'Associate Professor'),
  ('suhas.nayak@manipal.edu', 'Dr. Suhas Y Nayak', 'Associate Professor'),
  ('shivamurthy.rc@manipal.edu', 'Dr. R C Shivamurthy .', 'Assistant Professor - Selection Grade'),
  ('cr.kamath@manipal.edu', 'Dr. Raghavendra Kamath C', 'Professor'),
  ('raghu.bhat@manipal.edu', 'Dr. Raghunandana', 'Professor'),
  ('nayak.raj@manipal.edu', 'Dr. Rajesh Nayak', 'Associate Professor'),
  ('rakesh.sharma@manipal.edu', 'Dr. Rakesh Sharma', 'Assistant Professor-Senior Scale'),
  ('ramya.moorthy@manipal.edu', 'Dr Ramya S Moorthy', 'Assistant Professor'),
  ('ravindra.mallya@manipal.edu', 'Dr. Ravindra Mallya', 'Assistant Professor - Selection Grade'),
  ('rr.shetty@manipal.edu', 'Dr. Raviraj Shetty', 'Professor'),
  ('ss.prabhu@manipal.edu', 'Dr. Sadashiva Prabhu S', 'Associate Professor'),
  ('sandesh.bhaktha@manipal.edu', 'Dr. Sandesh Bhaktha B', 'Assistant Professor'),
  ('sathish.raou@manipal.edu', 'Dr Sathish Rao U', 'Additional Professor'),
  ('ss.sharma@manipal.edu', 'Dr. Sathya Shankar Sharma', 'Senior Professor'),
  ('madhwesh.n@manipal.edu', 'Dr. Madhwesh N', 'Associate Professor'),
  ('mahesh.gt@manipal.edu', 'Dr. Mahesh G T', 'Professor'),
  ('manikandan.m@manipal.edu', 'Dr Manikandan M', 'Assistant Professor-Senior Scale'),
  ('yadav.manish@manipal.edu', 'Dr. Manish Varun Yadav', 'Associate Professor'),
  ('manjunath.shettar@manipal.edu', 'Dr. Manjunath Shettar', 'Associate Professor'),
  ('mithun.kanchan@manipal.edu', 'Dr. Mithun Vijay Kanchan', 'Associate Professor'),
  ('mohammad.zuber@manipal.edu', 'Dr. Mohammad Zuber', 'Professor'),
  ('muraligopal.m@manipal.edu', 'Dr. Murali Gopal Muraleedharan', 'Assistant Professor-Senior Scale'),
  ('murthy.brn@manipal.edu', 'Dr Murthy B R N', 'Professor'),
  ('nagaraj.shetty@manipal.edu', 'Dr. Nagaraja Shetty', 'Associate Professor'),
  ('narendra.khatri@manipal.edu', 'Dr. Narendra Khatri', 'Associate Professor'),
  ('nidhul.k@manipal.edu', 'Dr. Nidhul K', 'Assistant Professor'),
  ('nikhil.pachauri@manipal.edu', 'Dr. Nikhil Pachauri', 'Associate Professor'),
  ('niraj.dewangan@manipal.edu', 'Dr. Niraj Kumar Dewangan', 'Assistant Professor'),
  ('nitesh.naik@manipal.edu', 'Dr. Nitesh Kumar', 'Associate Professor'),
  ('pallavi.mit@manipal.edu', 'Dr. Pallavi M', 'Assistant Professor'),
  ('pavan.hiremath@manipal.edu', 'Dr. Pavan Hiremath', 'Associate Professor'),
  ('pooja.nag@manipal.edu', 'Dr. Pooja Nag', 'Associate Professor'),
  ('pramod.salunkhe@manipal.edu', 'Dr. Pramod Balwantrao Salunkhe', 'Professor'),
  ('guruprasad.shetty@manipal.edu', 'Dr. Guruprasad T Shetty', 'Assistant Professor'),
  ('gururaj.bolar@manipal.edu', 'Dr. Gururaj Bolar', 'Associate Professor'),
  ('harisha.sr@manipal.edu', 'Dr Harisha SR', 'Assistant Professor-Senior Scale'),
  ('jamaluddin.hindi@manipal.edu', 'Dr. Jamaluddin Hindi', 'Associate Professor'),
  ('jayakrishnan.r@manipal.edu', 'Dr. Jayakrishnan Radhakrishnan', 'Assistant Professor - Senior Scale'),
  ('jayashish.pandey@manipal.edu', 'Dr Jayashish Kumar Pandey', 'Assistant Professor'),
  ('jayashree.pk@manipal.edu', 'Dr. Jayashree P K', 'Associate Professor'),
  ('jeane.dsouza@manipal.edu', 'Dr. Jeane Marina D''Souza', 'Assistant Professor - Selection Grade'),
  ('karthik.bm@manipal.edu', 'Dr. Karthik B M', 'Associate Professor'),
  ('kiran.dasari@manipal.edu', 'Dr. Kiran Dasari', 'Assistant Professor'),
  ('pk.rao@manipal.edu', 'Dr. Krishnananda Rao P', 'Professor'),
  ('kulmani.mehar@manipal.edu', 'Dr. Kulmani Mehar', 'Associate Professor'),
  ('chandrakantha.bekal@manipal.edu', 'Dr. Chandrakantha Bekal', 'Associate Professor'),
  ('dv.kamath@manipal.edu', 'Dr. Dattaguru Vinayak Kamath', 'Professor'),
  ('dayanand.pai@manipal.edu', 'Dr. Dayananda K Pai', 'Senior Professor'),
  ('deepak.d@manipal.edu', 'Dr. Deepak D', 'Professor'),
  ('dinesha.p@manipal.edu', 'Dr. Dinesha P', 'Professor'),
  ('dolfred.fernandes@manipal.edu', 'Dr. Dolfred Vijay Fernandes', 'Associate Professor'),
  ('divya.deepak@manipal.edu', 'Dr. G Divya Deepak', 'Associate Professor'),
  ('gajanan.anne@manipal.edu', 'Dr. Gajanan Anne', 'Associate Professor'),
  ('ganesha.a@manipal.edu', 'Dr Ganesha A', 'Associate Professor'),
  ('h.girish@manipal.edu', 'Dr. Girish H', 'Assistant Professor - Senior Scale'),
  ('gowri.shankarmc@manipal.edu', 'Dr. Gowri Shankar M C', 'Professor'),
  ('anupam.kumar@manipal.edu', 'Dr. Anupam Kumar', 'Assistant Professor'),
  ('aruna.prabhu@manipal.edu', 'Dr. Aruna Prabhu', 'Assistant Professor - Senior Scale'),
  ('arun.chandavar@manipal.edu', 'Dr. Arunachala U Chandavar', 'Professor'),
  ('arunkumar.hs@manipal.edu', 'Dr. Arunkumar H S', 'Associate Professor'),
  ('ashwin.devaraj@manipal.edu', 'Dr. Ashwin Kumar Devaraj', 'Assistant Professor - Selection Grade'),
  ('balbir.s@manipal.edu', 'Dr. Balbir Singh', 'Associate Professor'),
  ('amar.murthy@manipal.edu', 'Dr Amar Murthy A', 'Assistant Professor-Selection Grade'),
  ('ananda.hegde@manipal.edu', 'Dr. Ananda Hegde', 'Associate Professor'),
  ('anil.rana@manipal.edu', 'CDr(Dr) Anil Rana', 'Professor'),
  ('ankur.jaiswal@manipal.edu', 'Dr. Ankur Jaiswal', 'Associate Professor'),
  ('anoop.kanjirakat@manipal.edu', 'Dr. Anoop Kanjirakat Baby', 'Associate Professor - Research'),
  ('anand.pai@manipal.edu', 'Dr. Anand Pai', 'Associate Professor'),
  ('navya.hegde@manipal.edu', 'Dr. Navya Thirumaleshwar Hegde', 'Associate Professor'),
  ('nitin.pochont@manipal.edu', 'Dr. Nitin Ralph Pochont', 'Assistant Professor- Research'),
  ('ranjan.ghadai@manipal.edu', 'Dr. Ranjan Kumar Ghadai', 'Associate Professor'),
  ('vinyas.shetty@manipal.edu', 'Dr. Vinyas', 'Assistant Professor - Senior Scale'),
  ('vishwanatha.hm@manipal.edu', 'Dr. Vishwanatha H M', 'Associate Professor'),
  ('kanak.kalita@manipal.edu', 'Dr. Kanak Kalita', 'Associate Professor - Research'),
  ('pushpendra.shukla@manipal.edu', 'Dr. Pushpendra Kumar Shukla', 'Assistant Professor- Research'),
  ('umesh.yadav@manipal.edu', 'Dr. Umesh Kumar Yadav', 'Assistant Professor- Research'),
  ('kamlesh.kumar@manipal.edu', 'Mr. Kamlesh Kumar', 'Assistant Professor - Senior Scale')
on conflict (email) do update set name = excluded.name, title = excluded.title;

alter table public.requests add column if not exists guide_email text;
create index if not exists requests_guide_email_waiting on public.requests (lower(guide_email)) where guide_id is null;

-- ---------------------------------------------------------------------
-- Link waiting requests to a faculty account, and auto-grant faculty.
-- ---------------------------------------------------------------------
create or replace function public.link_faculty_requests(p_user uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare v_email text; v_name text; r record;
begin
  select lower(email), coalesce(full_name, email) into v_email, v_name
    from public.profiles where id = p_user and role = 'faculty';
  if v_email is null then return; end if;
  for r in
    update public.requests set guide_id = p_user
     where guide_id is null and lower(guide_email) = v_email
     returning id, ref_code, title, status
  loop
    if r.status = 'faculty_review' then
      perform public.notify(p_user, r.id, 'New request to approve: ' || coalesce(r.ref_code, 'Request') || ' ' || coalesce(r.title, ''),
        'A student named you as faculty guide before you joined the portal.', '#/faculty');
    end if;
  end loop;
end $$;
revoke execute on function public.link_faculty_requests(uuid) from public, anon, authenticated;

-- Promote a confirmed student account whose email is in the directory.
create or replace function public.claim_faculty_role(p_user uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  update public.profiles p set role = 'faculty'
   where p.id = p_user and p.role = 'student'
     and exists (select 1 from public.faculty_directory d where d.email = lower(p.email))
     and exists (select 1 from auth.users u where u.id = p_user and u.email_confirmed_at is not null);
  perform public.link_faculty_requests(p_user);
end $$;
revoke execute on function public.claim_faculty_role(uuid) from public, anon, authenticated;

create or replace function public.profiles_faculty_sync()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.role = 'student' then
    perform public.claim_faculty_role(new.id);
  elsif new.role = 'faculty' and (tg_op = 'INSERT' or old.role is distinct from 'faculty') then
    -- Covers the in-charge granting faculty by hand too.
    perform public.link_faculty_requests(new.id);
  end if;
  return null;
end $$;

drop trigger if exists profiles_faculty_sync on public.profiles;
create trigger profiles_faculty_sync after insert or update of role, email on public.profiles
  for each row execute function public.profiles_faculty_sync();

-- When email confirmation lands after sign-up.
create or replace function public.auth_user_confirmed()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform public.claim_faculty_role(new.id);
  return new;
end $$;

drop trigger if exists on_auth_user_confirmed on auth.users;
create trigger on_auth_user_confirmed after update of email_confirmed_at on auth.users
  for each row when (old.email_confirmed_at is null and new.email_confirmed_at is not null)
  execute function public.auth_user_confirmed();

-- ---------------------------------------------------------------------
-- submit_request: the guide is now given by email (any directory professor
-- or existing faculty account). p_guide_id is still accepted.
-- ---------------------------------------------------------------------
drop function if exists public.submit_request(uuid, uuid, text, text, text, integer, date, numeric, text, text);

create or replace function public.submit_request(
  p_machine_id uuid, p_guide_id uuid, p_title text, p_purpose text, p_material text,
  p_quantity integer, p_preferred_date date, p_est_hours numeric,
  p_file_url text default null, p_file_name text default null, p_guide_email text default null
) returns public.requests
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_facility uuid;
  v_guide_id uuid;
  v_guide_name text;
  v_guide_email text := lower(nullif(trim(p_guide_email), ''));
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

  if p_guide_id is not null then
    select id, full_name, lower(email) into v_guide_id, v_guide_name, v_guide_email
      from public.profiles where id = p_guide_id and role = 'faculty';
  elsif v_guide_email is not null then
    select id, full_name into v_guide_id, v_guide_name
      from public.profiles where lower(email) = v_guide_email and role = 'faculty';
    if v_guide_id is null then
      select name into v_guide_name from public.faculty_directory where email = v_guide_email;
      if not found then v_guide_email := null; end if;
    end if;
  end if;
  if v_guide_id is null and v_guide_email is null then
    raise exception 'Choose your faculty guide from the list';
  end if;
  if v_guide_id = v_uid then raise exception 'You cannot name yourself as faculty guide'; end if;

  select facility_id into v_facility from public.machines
   where id = p_machine_id and active and status in ('available', 'in_use');
  if not found then raise exception 'That machine is not accepting requests'; end if;

  insert into public.requests (student_id, facility_id, machine_id, guide_id, guide_email, faculty_guide, title, purpose,
    material, quantity, preferred_date, est_hours, status, file_url, file_name)
  values (v_uid, v_facility, p_machine_id, v_guide_id, v_guide_email, v_guide_name, trim(p_title), trim(p_purpose),
    nullif(trim(p_material), ''), p_quantity, p_preferred_date, p_est_hours, 'faculty_review',
    v_url, case when v_url is null then null else left(nullif(trim(p_file_name), ''), 255) end)
  returning * into v_row;
  return v_row;
end $$;
revoke execute on function public.submit_request(uuid, uuid, text, text, text, integer, date, numeric, text, text, text) from public, anon;
grant execute on function public.submit_request(uuid, uuid, text, text, text, integer, date, numeric, text, text, text) to authenticated;

-- Existing accounts: promote any confirmed directory emails, link anything waiting.
select public.claim_faculty_role(id) from public.profiles where role = 'student';
