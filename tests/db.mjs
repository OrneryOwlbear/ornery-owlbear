// Postgres (PGlite) with Supabase's auth bits stubbed, + the Hearthsheet schema.
import { PGlite } from '@electric-sql/pglite';
import { readFile } from 'node:fs/promises';

export const PRELUDE = `
create role anon nologin; create role authenticated nologin; create role service_role nologin;
create schema auth;
create table auth.users (id uuid primary key default gen_random_uuid(), email text unique, password text,
  raw_user_meta_data jsonb default '{}'::jsonb, created_at timestamptz default clock_timestamp());
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
grant usage on schema public to anon, authenticated;
grant usage on schema auth to anon, authenticated;
`;

export async function makeDb(schemaPath = new URL('../supabase/schema.sql', import.meta.url).pathname) {
  const db = new PGlite();
  await db.exec(PRELUDE);
  await db.exec(await readFile(schemaPath, 'utf8'));
  return db;
}

function lit(v) {
  if (Array.isArray(v)) return '{' + v.map((x) => '"' + String(x).replace(/"/g, '\\"') + '"').join(',') + '}';
  if (v !== null && typeof v === 'object') return JSON.stringify(v);
  return v;
}

// Run SQL as a signed-in user (role authenticated + JWT sub), like PostgREST does.
export async function asUser(db, uid, sql, params = []) {
  return db.transaction(async (tx) => {
    if (uid) {
      await tx.query(`select set_config('request.jwt.claim.sub', $1, true)`, [uid]);
      await tx.exec('set local role authenticated');
    } else await tx.exec('set local role anon');
    return tx.query(sql, params.map(lit));
  });
}

export async function rpc(db, uid, name, args = {}) {
  const keys = Object.keys(args);
  const sql = `select public.${name}(${keys.map((k, i) => `${k} => $${i + 1}`).join(', ')}) as r`;
  const res = await asUser(db, uid, sql, keys.map((k) => args[k]));
  return res.rows[0] ? res.rows[0].r : null;
}

export async function signUp(db, email, displayName, password = 'pw') {
  const r = await db.query(`insert into auth.users (email, password, raw_user_meta_data) values ($1, $2, $3) returning id`,
    [email.toLowerCase(), password, JSON.stringify({ display_name: displayName })]);
  return r.rows[0].id;
}
