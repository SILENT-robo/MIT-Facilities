// Builds the whole database from supabase/migrations inside this process
// (PGlite is Postgres compiled to WebAssembly) and gives tests a way to act as
// a signed-in person. Nothing here touches the live project.
import { readdir, readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';
import { btree_gist } from '@electric-sql/pglite/contrib/btree_gist';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';

const MIGRATIONS = new URL('../migrations/', import.meta.url);

// The parts of Supabase the migrations rely on, with the same default grants.
const SUPABASE = `
create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;
create role supabase_auth_admin nologin;
create schema extensions; create schema auth; create extension pgcrypto with schema extensions;
grant usage on schema public, auth, extensions to anon, authenticated, service_role;
create table auth.users (
  id uuid primary key default gen_random_uuid(), email text unique, raw_user_meta_data jsonb default '{}',
  encrypted_password text default 'first', email_confirmed_at timestamptz, confirmation_sent_at timestamptz, invited_at timestamptz);
create table auth.sessions (id uuid primary key default gen_random_uuid(), user_id uuid not null references auth.users(id) on delete cascade, created_at timestamptz not null default clock_timestamp());
create table auth.mfa_factors (id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade, status text not null);
create function auth.jwt() returns jsonb language sql stable as
  $$ select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb $$;
create function auth.uid() returns uuid language sql stable as $$ select (auth.jwt() ->> 'sub')::uuid $$;
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public grant all on functions to anon, authenticated, service_role;
alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;
create publication supabase_realtime;`;

/** until: apply only migrations whose file name sorts before this. */
export async function createDb({ until } = {}) {
  const pg = new PGlite({ extensions: { btree_gist, pgcrypto } });
  await pg.exec(SUPABASE);
  const files = (await readdir(MIGRATIONS)).filter((f) => f.endsWith('.sql')).sort();
  const apply = async (list) => {
    for (const f of list) {
      try { await pg.exec(await readFile(new URL(f, MIGRATIONS), 'utf8')); }
      catch (e) { throw new Error(`${f}: ${e.message}`, { cause: e }); }
    }
  };
  await apply(files.filter((f) => !until || f < until));

  /** Run fn as a signed-in person (or signed out when user is null), through the API roles. */
  async function as(user, fn, { aal = 'aal1', session, amr } = {}) {
    const claims = user ? JSON.stringify({ sub: user.id, email: user.email, role: 'authenticated', aal, session_id: session, amr: amr && [{ method: amr }] }) : '';
    await pg.query('select set_config($1, $2, false)', ['request.jwt.claims', claims]);
    await pg.exec(`set role ${user ? 'authenticated' : 'anon'}`);
    try { return await fn(pg); }
    finally {
      await pg.exec('reset role');
      await pg.query('select set_config($1, $2, false)', ['request.jwt.claims', '']);
    }
  }
  /** Call a database function by name with named arguments, as the API does. */
  function rpc(user, name, args = {}, opts) {
    const keys = Object.keys(args);
    const sql = `select * from public.${name}(${keys.map((k, i) => `${k} => $${i + 1}`).join(', ')})`;
    return as(user, async () => (await pg.query(sql, keys.map((k) => args[k]))).rows, opts);
  }
  const rows = async (sql, params) => (await pg.query(sql, params)).rows;
  const one = async (sql, params) => (await rows(sql, params))[0];

  /** A confirmed account. role is set by hand, the way the first in-charge is. */
  async function person(email, { role = 'student', name, regNo, confirmed = true } = {}) {
    const u = await one(`insert into auth.users (email, raw_user_meta_data)
      values ($1, $2) returning id, email`, [email, { full_name: name || email.split('@')[0] }]);
    if (confirmed) await pg.query('update auth.users set email_confirmed_at = now() where id = $1', [u.id]);
    if (role !== 'student') await pg.query('update public.profiles set role = $2 where id = $1', [u.id, role]);
    if (role === 'incharge') await pg.query('update public.profiles set is_head_incharge = true where id = $1', [u.id]);
    if (regNo) await pg.query('update public.profiles set reg_no = $2 where id = $1', [u.id, regNo]);
    return u;
  }
  const applyRest = () => apply(files.filter((f) => until && f >= until));
  return { pg, as, rpc, rows, one, person, applyRest, close: () => pg.close() };
}
