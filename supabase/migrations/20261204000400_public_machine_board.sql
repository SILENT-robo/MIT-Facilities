-- The home page shows machine status to visitors who are not signed in.
create policy machines_read_public on public.machines for select to anon using (true);
create policy facilities_read_public on public.facilities for select to anon using (true);
