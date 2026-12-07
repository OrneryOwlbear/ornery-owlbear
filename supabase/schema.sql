-- =====================================================================
--  HEARTHSHEET — Supabase schema
--  Paste this whole file into Supabase → SQL Editor → New query → Run.
--  It is safe to run again later: tables are kept, functions and
--  policies are updated in place.
--
--  Everything players and DMs change goes through the functions at the
--  bottom (RPCs). Tables are read-only to the app, protected by
--  row-level security, and published to Realtime.
-- =====================================================================

-- ---------------------------------------------------------------------
-- Settings — change the numbers here and re-run the file
-- ---------------------------------------------------------------------
create or replace function public.hs_character_limit() returns int language sql immutable as $$ select 4 $$;
create or replace function public.hs_campaign_min_players() returns int language sql immutable as $$ select 2 $$;
create or replace function public.hs_campaign_max_players() returns int language sql immutable as $$ select 6 $$;
create or replace function public.hs_inspiration_max() returns int language sql immutable as $$ select 5 $$;

-- ---------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------
create table if not exists public.profiles (
  id           uuid primary key references auth.users(id) on delete cascade,
  display_name text not null default 'Adventurer' check (char_length(display_name) between 1 and 40),
  email        text,
  role         text not null default 'player' check (role in ('player', 'dm')),
  is_admin     boolean not null default false,
  created_at   timestamptz not null default now()
);

create table if not exists public.characters (
  id          uuid primary key default gen_random_uuid(),
  owner_id    uuid not null references public.profiles(id) on delete cascade,
  name        text not null default '' check (char_length(name) <= 80),
  data        jsonb not null default '{}'::jsonb,      -- the full character (choices, gear, notes…)
  stats       jsonb not null default '{}'::jsonb,      -- computed summary for DM views (AC, max HP, …)
  hp_current  int,                                     -- live: null = full
  hp_temp     int not null default 0,
  inspiration int not null default 0,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index if not exists characters_owner_idx on public.characters(owner_id);

create table if not exists public.campaigns (
  id          uuid primary key default gen_random_uuid(),
  dm_id       uuid not null references public.profiles(id) on delete cascade,
  name        text not null check (char_length(name) between 1 and 80),
  description text not null default '' check (char_length(description) <= 500),
  invite_code text not null unique,
  created_at  timestamptz not null default now()
);
create index if not exists campaigns_dm_idx on public.campaigns(dm_id);
-- Rulesets a campaign allows (Rules Library). Default: 2024 only; mixing inside one character is off.
alter table public.campaigns add column if not exists rulesets text[] not null default '{2024}';
alter table public.campaigns add column if not exists allow_mixed boolean not null default false;
-- A character's ruleset: '2024', '2014', 'mixed', or null while it hasn't been set / is under review
alter table public.characters add column if not exists ruleset text;
alter table public.characters add column if not exists ruleset_review boolean not null default false;

create table if not exists public.campaign_members (
  campaign_id  uuid not null references public.campaigns(id) on delete cascade,
  user_id      uuid not null references public.profiles(id) on delete cascade,
  character_id uuid references public.characters(id) on delete set null,
  joined_at    timestamptz not null default now(),
  primary key (campaign_id, user_id)
);
create index if not exists campaign_members_user_idx on public.campaign_members(user_id);
create index if not exists campaign_members_char_idx on public.campaign_members(character_id);

create table if not exists public.encounters (
  id          uuid primary key default gen_random_uuid(),
  campaign_id uuid not null references public.campaigns(id) on delete cascade,
  name        text not null default 'Encounter',
  active      boolean not null default true,
  started     boolean not null default false,
  round       int not null default 0,
  turn_id     uuid,
  version     bigint not null default 1,
  log         jsonb not null default '[]'::jsonb,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create unique index if not exists encounters_one_active on public.encounters(campaign_id) where active;

create table if not exists public.combatants (
  id           uuid primary key default gen_random_uuid(),
  encounter_id uuid not null references public.encounters(id) on delete cascade,
  kind         text not null check (kind in ('pc', 'enemy')),
  name         text not null,
  character_id uuid references public.characters(id) on delete cascade,
  owner_id     uuid references public.profiles(id) on delete set null,
  init         int,
  bonus        int not null default 0,
  sort         double precision not null default 0,
  "out"        boolean not null default false,
  hp           int,
  max_hp       int,
  temp_hp      int not null default 0,
  ac           int,
  created_at   timestamptz not null default now()
);
create index if not exists combatants_enc_idx on public.combatants(encounter_id, sort);

create table if not exists public.campaign_events (
  id           bigint generated always as identity primary key,
  campaign_id  uuid not null references public.campaigns(id) on delete cascade,
  kind         text not null,
  target_user  uuid references public.profiles(id) on delete cascade,   -- null = whole table
  character_id uuid references public.characters(id) on delete set null,
  actor_id     uuid references public.profiles(id) on delete set null,
  payload      jsonb not null default '{}'::jsonb,
  created_at   timestamptz not null default now(),
  seen_at      timestamptz
);
create index if not exists campaign_events_target_idx on public.campaign_events(target_user, seen_at);
create index if not exists campaign_events_campaign_idx on public.campaign_events(campaign_id, id desc);

-- ---------------------------------------------------------------------
-- Helpers used by policies (read-only)
-- ---------------------------------------------------------------------
create or replace function public.hs_uid() returns uuid language plpgsql stable as $$
declare u uuid := auth.uid();
begin
  if u is null then raise exception 'Please sign in first.' using errcode = '28000'; end if;
  return u;
end $$;

create or replace function public.hs_is_admin() returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from profiles where id = auth.uid() and is_admin) $$;

create or replace function public.hs_is_dm(c uuid) returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from campaigns where id = c and dm_id = auth.uid()) $$;

create or replace function public.hs_is_member(c uuid) returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from campaign_members where campaign_id = c and user_id = auth.uid()) $$;

create or replace function public.hs_in_campaign(c uuid) returns boolean language sql stable security definer set search_path = public as $$
  select public.hs_is_dm(c) or public.hs_is_member(c) $$;

create or replace function public.hs_dm_can_see_character(ch uuid) returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from campaign_members m join campaigns c on c.id = m.campaign_id
                 where m.character_id = ch and c.dm_id = auth.uid()) $$;

create or replace function public.hs_shares_campaign(other uuid) returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from campaigns c
    where (c.dm_id = other or exists (select 1 from campaign_members m where m.campaign_id = c.id and m.user_id = other))
      and (c.dm_id = auth.uid() or exists (select 1 from campaign_members m where m.campaign_id = c.id and m.user_id = auth.uid()))) $$;

-- ---------------------------------------------------------------------
-- Internal helpers (not callable by the app)
-- ---------------------------------------------------------------------
create or replace function public.hsi_int(t text) returns int language sql immutable as $$
  select case when t ~ '^\s*-?\d{1,6}(\.\d+)?\s*$' then round(t::numeric)::int end $$;

create or replace function public.hsi_num(j jsonb, lo int, hi int) returns int language sql immutable as $$
  select case when j is null or jsonb_typeof(j) = 'null' then null
              else greatest(lo, least(hi, public.hsi_int(j #>> '{}'))) end $$;

create or replace function public.hsi_name(u uuid) returns text language sql stable security definer set search_path = public as $$
  select coalesce((select display_name from profiles where id = u), 'Someone') $$;

create or replace function public.hsi_clean(t text, maxlen int) returns text language sql immutable as $$
  select left(btrim(regexp_replace(coalesce(t, ''), '[\x00-\x1f<>]', '', 'g')), maxlen) $$;

create or replace function public.hsi_new_invite_code() returns text language plpgsql volatile set search_path = public as $$
declare code text; chars text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
begin
  loop
    code := '';
    for i in 1..6 loop code := code || substr(chars, 1 + floor(random() * length(chars))::int, 1); end loop;
    exit when not exists (select 1 from campaigns where invite_code = code);
  end loop;
  return code;
end $$;

create or replace function public.hsi_event(p_campaign uuid, p_kind text, p_target uuid, p_character uuid, p_payload jsonb)
returns void language sql security definer set search_path = public as $$
  insert into campaign_events (campaign_id, kind, target_user, character_id, actor_id, payload)
  values (p_campaign, p_kind, p_target, p_character, auth.uid(), coalesce(p_payload, '{}'::jsonb)) $$;

-- "7", "2d6+2", "3d8 - 1" → rolled number
create or replace function public.hsi_roll_hp(expr text) returns int language plpgsql volatile as $$
declare e text := regexp_replace(coalesce(expr, ''), '\s', '', 'g'); m text[]; n int; f int; t int;
begin
  if e = '' then return null; end if;
  if e ~ '^\d{1,5}$' then return greatest(1, e::int); end if;
  m := regexp_match(e, '^(\d{0,3})[dD](\d{1,3})([+-]\d{1,4})?$');
  if m is null then raise exception 'HP should be a number or dice like 2d6+2.'; end if;
  n := least(coalesce(nullif(m[1], '')::int, 1), 100); f := greatest(m[2]::int, 1); t := coalesce(m[3]::int, 0);
  for i in 1..n loop t := t + 1 + floor(random() * f)::int; end loop;
  return greatest(1, t);
end $$;

-- Apply damage / healing / temp HP to a character atomically. Returns {hp, hpTemp, hpMax, delta}.
create or replace function public.hsi_apply_char_hp(p_char uuid, p_dmg int, p_heal int, p_temp int, p_set int)
returns jsonb language plpgsql security definer set search_path = public as $$
declare cur int; tmp int; mx int; before int; absorbed int;
begin
  select hp_current, hp_temp, public.hsi_int(stats->>'hpMax') into cur, tmp, mx from characters where id = p_char for update;
  if not found then raise exception 'Character not found.'; end if;
  cur := coalesce(cur, mx, 0); tmp := coalesce(tmp, 0); before := cur + tmp;
  if p_set is not null then cur := greatest(0, p_set); end if;
  if coalesce(p_dmg, 0) > 0 then
    absorbed := least(tmp, p_dmg); tmp := tmp - absorbed; cur := greatest(0, cur - (p_dmg - absorbed));
  end if;
  if coalesce(p_heal, 0) > 0 then cur := cur + p_heal; end if;
  if coalesce(p_temp, 0) > 0 then tmp := greatest(tmp, least(p_temp, 999)); end if;
  if mx is not null then cur := least(cur, mx); end if;
  update characters set hp_current = cur, hp_temp = tmp where id = p_char;
  return jsonb_build_object('hp', cur, 'hpTemp', tmp, 'hpMax', mx, 'delta', (cur + tmp) - before);
end $$;

-- Encounter helpers ---------------------------------------------------
create or replace function public.hsi_before(a public.combatants, b public.combatants) returns boolean language sql immutable as $$
  select coalesce(a.init, -999) > coalesce(b.init, -999)
      or (coalesce(a.init, -999) = coalesce(b.init, -999) and (
            a.bonus > b.bonus
         or (a.bonus = b.bonus and ((a.kind = 'pc' and b.kind <> 'pc') or (a.kind = b.kind and a.name < b.name))))) $$;

create or replace function public.hsi_sort_all(p_enc uuid) returns void language sql security definer set search_path = public as $$
  update combatants c set sort = r.rn
  from (select id, row_number() over (order by coalesce(init, -999) desc, bonus desc, (kind = 'pc') desc, name) as rn
        from combatants where encounter_id = p_enc) r
  where c.id = r.id $$;

-- Move one combatant to its sorted position without disturbing manual order of the rest
create or replace function public.hsi_place(p_id uuid) returns void language plpgsql security definer set search_path = public as $$
declare c combatants; nxt double precision; prv double precision;
begin
  select * into c from combatants where id = p_id;
  select min(o.sort) into nxt from combatants o where o.encounter_id = c.encounter_id and o.id <> c.id and public.hsi_before(c, o);
  if nxt is null then
    update combatants set sort = (select coalesce(max(sort), 0) + 1 from combatants where encounter_id = c.encounter_id and id <> c.id) where id = c.id;
    return;
  end if;
  select max(o.sort) into prv from combatants o where o.encounter_id = c.encounter_id and o.id <> c.id and o.sort < nxt;
  update combatants set sort = case when prv is null then nxt - 1 else (prv + nxt) / 2 end where id = c.id;
end $$;

create or replace function public.hsi_advance(p_enc uuid, p_dir int) returns void language plpgsql security definer set search_path = public as $$
declare t uuid; r int; arr uuid[]; n int; i int; s double precision; nxt uuid;
begin
  select turn_id, round into t, r from encounters where id = p_enc;
  arr := array(select id from combatants where encounter_id = p_enc and not "out" order by sort);
  n := coalesce(array_length(arr, 1), 0);
  if n = 0 then update encounters set turn_id = null where id = p_enc; return; end if;
  i := array_position(arr, t);
  if i is null then
    select sort into s from combatants where id = t;
    select id into nxt from combatants where encounter_id = p_enc and not "out" and sort > coalesce(s, -1e18) order by sort limit 1;
    if nxt is null then nxt := arr[1]; r := r + 1; end if;
    update encounters set turn_id = nxt, round = greatest(r, 1) where id = p_enc;
    return;
  end if;
  i := i + p_dir;
  if i > n then i := 1; r := r + 1; end if;
  if i < 1 then i := n; r := greatest(1, r - 1); end if;
  update encounters set turn_id = arr[i], round = r where id = p_enc;
end $$;

create or replace function public.hsi_log(p_enc uuid, p_msg text) returns void language sql security definer set search_path = public as $$
  update encounters set log = (select coalesce(jsonb_agg(x), '[]'::jsonb) from (
      select x from jsonb_array_elements(jsonb_build_array(p_msg) || log) with ordinality as a(x, o) order by o limit 20) s)
  where id = p_enc $$;

-- Add any party characters that aren't in the encounter yet
create or replace function public.hsi_sync_party(p_enc uuid, p_campaign uuid) returns void language sql security definer set search_path = public as $$
  insert into combatants (encounter_id, kind, name, character_id, owner_id, bonus, sort)
  select p_enc, 'pc', ch.name, ch.id, ch.owner_id, coalesce(public.hsi_int(ch.stats->>'init'), 0),
         (select coalesce(max(sort), 0) from combatants where encounter_id = p_enc) + row_number() over (order by m.joined_at)
  from campaign_members m join characters ch on ch.id = m.character_id
  where m.campaign_id = p_campaign
    and not exists (select 1 from combatants x where x.encounter_id = p_enc and x.character_id = ch.id) $$;

-- ---------------------------------------------------------------------
-- Triggers
-- ---------------------------------------------------------------------
create or replace function public.hsi_handle_new_user() returns trigger language plpgsql security definer set search_path = public as $$
declare first_user boolean;
begin
  select not exists (select 1 from profiles) into first_user;
  insert into profiles (id, display_name, email, role, is_admin)
  values (new.id,
          left(coalesce(nullif(btrim(new.raw_user_meta_data->>'display_name'), ''), split_part(coalesce(new.email, 'Adventurer'), '@', 1), 'Adventurer'), 40),
          lower(new.email),
          case when first_user then 'dm' else 'player' end,
          first_user)
  on conflict (id) do nothing;
  return new;
end $$;
drop trigger if exists hs_on_auth_user_created on auth.users;
create trigger hs_on_auth_user_created after insert on auth.users for each row execute function public.hsi_handle_new_user();

create or replace function public.hsi_sync_email() returns trigger language plpgsql security definer set search_path = public as $$
begin update profiles set email = lower(new.email) where id = new.id; return new; end $$;
drop trigger if exists hs_on_auth_user_email on auth.users;
create trigger hs_on_auth_user_email after update of email on auth.users for each row execute function public.hsi_sync_email();

create or replace function public.hsi_character_limit() returns trigger language plpgsql security definer set search_path = public as $$
begin
  perform pg_advisory_xact_lock(hashtext('hs_chars_' || new.owner_id::text));
  if (select count(*) from characters where owner_id = new.owner_id) >= public.hs_character_limit() then
    raise exception 'You can have up to % characters. Delete one to make room.', public.hs_character_limit();
  end if;
  return new;
end $$;
drop trigger if exists hs_character_limit on public.characters;
create trigger hs_character_limit before insert on public.characters for each row execute function public.hsi_character_limit();

create or replace function public.hsi_member_rules() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    perform 1 from campaigns where id = new.campaign_id for update;
    if (select count(*) from campaign_members where campaign_id = new.campaign_id) >= public.hs_campaign_max_players() then
      raise exception 'This campaign is full (% players max).', public.hs_campaign_max_players();
    end if;
  end if;
  if new.character_id is not null and not exists (select 1 from characters where id = new.character_id and owner_id = new.user_id) then
    raise exception 'That character belongs to someone else.';
  end if;
  return new;
end $$;
drop trigger if exists hs_member_rules on public.campaign_members;
create trigger hs_member_rules before insert or update on public.campaign_members for each row execute function public.hsi_member_rules();

-- Profiles for anyone who signed up before this file was run; first user becomes admin + DM
insert into public.profiles (id, display_name, email)
select id, left(coalesce(nullif(split_part(email, '@', 1), ''), 'Adventurer'), 40), lower(email) from auth.users
on conflict (id) do nothing;
update public.profiles set is_admin = true, role = 'dm'
where id = (select id from public.profiles order by created_at limit 1)
  and not exists (select 1 from public.profiles where is_admin);

-- ---------------------------------------------------------------------
-- Row-level security (reads). All writes go through the functions below.
-- ---------------------------------------------------------------------
alter table public.profiles         enable row level security;
alter table public.characters       enable row level security;
alter table public.campaigns        enable row level security;
alter table public.campaign_members enable row level security;
alter table public.encounters       enable row level security;
alter table public.combatants       enable row level security;
alter table public.campaign_events  enable row level security;

drop policy if exists "profiles: self, admin, campaign-mates" on public.profiles;
create policy "profiles: self, admin, campaign-mates" on public.profiles for select to authenticated
  using (id = auth.uid() or public.hs_is_admin() or public.hs_shares_campaign(id));

drop policy if exists "characters: owner or their DM" on public.characters;
create policy "characters: owner or their DM" on public.characters for select to authenticated
  using (owner_id = auth.uid() or public.hs_dm_can_see_character(id));

drop policy if exists "campaigns: DM and members" on public.campaigns;
create policy "campaigns: DM and members" on public.campaigns for select to authenticated
  using (public.hs_in_campaign(id));

drop policy if exists "members: same campaign" on public.campaign_members;
create policy "members: same campaign" on public.campaign_members for select to authenticated
  using (public.hs_in_campaign(campaign_id));

drop policy if exists "encounters: same campaign" on public.encounters;
create policy "encounters: same campaign" on public.encounters for select to authenticated
  using (public.hs_in_campaign(campaign_id));

drop policy if exists "combatants: DM only" on public.combatants;
create policy "combatants: DM only" on public.combatants for select to authenticated
  using (exists (select 1 from public.encounters e where e.id = encounter_id and public.hs_is_dm(e.campaign_id)));

drop policy if exists "events: mine, DM, or table-wide" on public.campaign_events;
create policy "events: mine, DM, or table-wide" on public.campaign_events for select to authenticated
  using (target_user = auth.uid() or public.hs_is_dm(campaign_id) or (target_user is null and public.hs_is_member(campaign_id)));

revoke all on public.profiles, public.characters, public.campaigns, public.campaign_members,
              public.encounters, public.combatants, public.campaign_events from anon, authenticated;
grant select (id, display_name, role, is_admin, created_at) on public.profiles to authenticated;
grant select on public.characters, public.campaigns, public.campaign_members,
                public.encounters, public.campaign_events to authenticated;

-- =====================================================================
-- RPCs — the app's API
-- =====================================================================

-- ---------- Account ----------
create or replace function public.me() returns jsonb language plpgsql security definer set search_path = public as $$
declare u uuid := public.hs_uid(); p profiles;
begin
  select * into p from profiles where id = u;
  if not found then
    insert into profiles (id, display_name, email)
    select id, left(coalesce(nullif(split_part(email, '@', 1), ''), 'Adventurer'), 40), lower(email) from auth.users where id = u
    on conflict (id) do nothing;
    select * into p from profiles where id = u;
  end if;
  return jsonb_build_object('id', p.id, 'displayName', p.display_name, 'email', p.email, 'role', p.role, 'isAdmin', p.is_admin,
    'characterCount', (select count(*) from characters where owner_id = u), 'characterLimit', public.hs_character_limit(),
    'minPlayers', public.hs_campaign_min_players(), 'maxPlayers', public.hs_campaign_max_players(), 'inspirationMax', public.hs_inspiration_max());
end $$;

create or replace function public.update_profile(p_display_name text) returns jsonb language plpgsql security definer set search_path = public as $$
declare u uuid := public.hs_uid(); n text := public.hsi_clean(p_display_name, 40);
begin
  if n = '' then raise exception 'Display name can''t be empty.'; end if;
  update profiles set display_name = n where id = u;
  return public.me();
end $$;

create or replace function public.admin_list_users() returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not public.hs_is_admin() then raise exception 'Admins only.'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'displayName', p.display_name, 'email', p.email, 'role', p.role,
      'isAdmin', p.is_admin, 'createdAt', p.created_at,
      'characters', (select count(*) from characters c where c.owner_id = p.id),
      'campaigns', (select count(*) from campaigns c where c.dm_id = p.id)) order by p.created_at) from profiles p), '[]'::jsonb);
end $$;

create or replace function public.admin_set_role(p_user uuid, p_role text) returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if not public.hs_is_admin() then raise exception 'Admins only.'; end if;
  if p_role not in ('player', 'dm') then raise exception 'Role must be player or dm.'; end if;
  update profiles set role = p_role where id = p_user;
  return public.admin_list_users();
end $$;

-- ---------- Characters ----------
create or replace function public.my_characters() returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', id, 'name', name, 'data', data, 'stats', stats, 'hp', hp_current,
      'hpTemp', hp_temp, 'inspiration', inspiration, 'updatedAt', updated_at) order by created_at), '[]'::jsonb)
  from characters where owner_id = public.hs_uid() $$;

create or replace function public.save_character(p_id uuid, p_name text, p_data jsonb, p_stats jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare u uuid := public.hs_uid(); owner uuid; r characters;
begin
  if pg_column_size(p_data) > 600000 then raise exception 'Character is too large to save.'; end if;
  select owner_id into owner from characters where id = p_id;
  if found and owner <> u then raise exception 'That character belongs to someone else.'; end if;
  if found then
    update characters set name = public.hsi_clean(p_name, 80), data = coalesce(p_data, data), stats = coalesce(p_stats, stats), updated_at = now()
    where id = p_id returning * into r;
  else
    insert into characters (id, owner_id, name, data, stats, hp_current, hp_temp)
    values (coalesce(p_id, gen_random_uuid()), u, public.hsi_clean(p_name, 80), coalesce(p_data, '{}'::jsonb), coalesce(p_stats, '{}'::jsonb),
            public.hsi_int(p_stats->>'hpCurrent'), coalesce(public.hsi_int(p_stats->>'hpTemp'), 0))
    returning * into r;
  end if;
  perform public.hsi_sync_character_content(r.id, p_data);
  return jsonb_build_object('id', r.id, 'updatedAt', r.updated_at, 'hp', r.hp_current, 'hpTemp', r.hp_temp, 'inspiration', r.inspiration);
end $$;

create or replace function public.set_character_hp(p_id uuid, p_hp int, p_temp int) returns jsonb language plpgsql security definer set search_path = public as $$
declare u uuid := public.hs_uid(); mx int;
begin
  select public.hsi_int(stats->>'hpMax') into mx from characters where id = p_id and owner_id = u;
  if not found then raise exception 'Character not found.'; end if;
  update characters set hp_current = greatest(0, case when mx is null then p_hp else least(p_hp, mx) end),
                        hp_temp = greatest(0, least(coalesce(p_temp, 0), 999))
  where id = p_id;
  return (select jsonb_build_object('hp', hp_current, 'hpTemp', hp_temp) from characters where id = p_id);
end $$;

create or replace function public.delete_character(p_id uuid) returns void language plpgsql security definer set search_path = public as $$
begin
  delete from characters where id = p_id and owner_id = public.hs_uid();
  if not found then raise exception 'Character not found.'; end if;
end $$;

create or replace function public.spend_inspiration(p_id uuid) returns int language plpgsql security definer set search_path = public as $$
declare u uuid := public.hs_uid(); total int; cname text; m record;
begin
  update characters set inspiration = inspiration - 1 where id = p_id and owner_id = u and inspiration > 0
  returning inspiration, name into total, cname;
  if not found then raise exception 'No Inspiration to spend.'; end if;
  for m in select c.id, c.dm_id, c.name from campaign_members cm join campaigns c on c.id = cm.campaign_id where cm.character_id = p_id loop
    perform public.hsi_event(m.id, 'inspiration_spent', m.dm_id, p_id,
      jsonb_build_object('characterName', cname, 'by', public.hsi_name(u), 'total', total, 'campaignName', m.name));
  end loop;
  return total;
end $$;

-- Human "Resourceful": regain Heroic Inspiration on a Long Rest
create or replace function public.rest_inspiration(p_id uuid) returns int language plpgsql security definer set search_path = public as $$
declare total int;
begin
  update characters set inspiration = greatest(inspiration, 1)
  where id = p_id and owner_id = public.hs_uid() and data->>'species' = 'human'
  returning inspiration into total;
  return coalesce(total, (select inspiration from characters where id = p_id and owner_id = auth.uid()));
end $$;

-- ---------- Campaigns ----------
create or replace function public.campaign_detail(p_id uuid) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare u uuid := public.hs_uid(); c campaigns; dm boolean;
begin
  select * into c from campaigns where id = p_id;
  if not found or not public.hs_in_campaign(p_id) then raise exception 'Campaign not found.'; end if;
  dm := c.dm_id = u;
  return jsonb_build_object(
    'id', c.id, 'name', c.name, 'description', c.description, 'isDm', dm,
    'inviteCode', case when dm then c.invite_code end,
    'dm', jsonb_build_object('id', c.dm_id, 'name', public.hsi_name(c.dm_id)),
    'minPlayers', public.hs_campaign_min_players(), 'maxPlayers', public.hs_campaign_max_players(),
    'inspirationMax', public.hs_inspiration_max(),
    'rulesets', to_jsonb(c.rulesets), 'allowMixed', c.allow_mixed,
    'members', coalesce((select jsonb_agg(jsonb_build_object(
        'userId', m.user_id, 'name', p.display_name, 'joinedAt', m.joined_at, 'isMe', m.user_id = u,
        'character', case
          when ch.id is null then null
          when dm or m.user_id = u then jsonb_build_object('id', ch.id, 'name', ch.name, 'stats', ch.stats, 'ruleset', ch.ruleset, 'rulesetReview', ch.ruleset_review,
              'hp', coalesce(ch.hp_current, public.hsi_int(ch.stats->>'hpMax')), 'hpTemp', ch.hp_temp, 'inspiration', ch.inspiration, 'updatedAt', ch.updated_at)
          else jsonb_build_object('id', ch.id, 'name', ch.name, 'stats', jsonb_build_object('summary', ch.stats->>'summary', 'level', ch.stats->'level')) end
      ) order by m.joined_at)
      from campaign_members m join profiles p on p.id = m.user_id left join characters ch on ch.id = m.character_id
      where m.campaign_id = p_id), '[]'::jsonb),
    'encounter', (select jsonb_build_object('id', e.id, 'started', e.started, 'round', e.round) from encounters e where e.campaign_id = p_id and e.active),
    'events', coalesce((select jsonb_agg(x order by (x->>'id')::bigint desc) from (
        select jsonb_build_object('id', ev.id, 'kind', ev.kind, 'payload', ev.payload, 'createdAt', ev.created_at,
               'seen', ev.seen_at is not null, 'targetName', case when ev.target_user is not null then public.hsi_name(ev.target_user) end) x
        from campaign_events ev
        where ev.campaign_id = p_id and (dm or ev.target_user = u or ev.target_user is null)
        order by ev.id desc limit 25) s), '[]'::jsonb)
  );
end $$;

create or replace function public.my_campaigns() returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object(
      'id', c.id, 'name', c.name, 'description', c.description, 'isDm', c.dm_id = auth.uid(),
      'dmName', public.hsi_name(c.dm_id), 'rulesets', to_jsonb(c.rulesets), 'allowMixed', c.allow_mixed,
      'playerCount', (select count(*) from campaign_members m where m.campaign_id = c.id),
      'myCharacterId', (select character_id from campaign_members m where m.campaign_id = c.id and m.user_id = auth.uid()),
      'encounter', (select jsonb_build_object('id', e.id, 'started', e.started, 'round', e.round) from encounters e where e.campaign_id = c.id and e.active)
    ) order by c.created_at desc), '[]'::jsonb)
  from campaigns c
  where c.dm_id = public.hs_uid() or exists (select 1 from campaign_members m where m.campaign_id = c.id and m.user_id = auth.uid()) $$;

create or replace function public.create_campaign(p_name text, p_description text) returns jsonb language plpgsql security definer set search_path = public as $$
declare u uuid := public.hs_uid(); new_id uuid;
begin
  if not exists (select 1 from profiles where id = u and role = 'dm') then raise exception 'Only DMs can create campaigns.'; end if;
  if public.hsi_clean(p_name, 80) = '' then raise exception 'Give the campaign a name.'; end if;
  insert into campaigns (dm_id, name, description, invite_code)
  values (u, public.hsi_clean(p_name, 80), public.hsi_clean(p_description, 500), public.hsi_new_invite_code())
  returning id into new_id;
  return public.campaign_detail(new_id);
end $$;

create or replace function public.update_campaign(p_id uuid, p_name text, p_description text) returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if not public.hs_is_dm(p_id) then raise exception 'Only the DM can do that.'; end if;
  if public.hsi_clean(p_name, 80) = '' then raise exception 'Give the campaign a name.'; end if;
  update campaigns set name = public.hsi_clean(p_name, 80), description = public.hsi_clean(p_description, 500) where id = p_id;
  return public.campaign_detail(p_id);
end $$;

create or replace function public.delete_campaign(p_id uuid) returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.hs_is_dm(p_id) then raise exception 'Only the DM can do that.'; end if;
  delete from campaigns where id = p_id;
end $$;

create or replace function public.regenerate_invite(p_id uuid) returns jsonb language plpgsql security definer set search_path = public as $$
begin
  if not public.hs_is_dm(p_id) then raise exception 'Only the DM can do that.'; end if;
  update campaigns set invite_code = public.hsi_new_invite_code() where id = p_id;
  return public.campaign_detail(p_id);
end $$;

create or replace function public.add_player_by_email(p_campaign uuid, p_email text) returns jsonb language plpgsql security definer set search_path = public as $$
declare target uuid;
begin
  if not public.hs_is_dm(p_campaign) then raise exception 'Only the DM can add players.'; end if;
  select id into target from profiles where email = lower(btrim(p_email));
  if target is null then raise exception 'No account uses that email yet. Ask them to sign up first, or share the invite code.'; end if;
  if exists (select 1 from campaign_members where campaign_id = p_campaign and user_id = target) then raise exception 'They''re already in this campaign.'; end if;
  insert into campaign_members (campaign_id, user_id) values (p_campaign, target);
  perform public.hsi_event(p_campaign, 'member_added', target, null,
    jsonb_build_object('campaignName', (select name from campaigns where id = p_campaign), 'by', public.hsi_name(auth.uid()), 'playerName', public.hsi_name(target)));
  return public.campaign_detail(p_campaign);
end $$;

create or replace function public.join_campaign(p_code text) returns uuid language plpgsql security definer set search_path = public as $$
declare u uuid := public.hs_uid(); c campaigns;
begin
  select * into c from campaigns where invite_code = upper(btrim(p_code));
  if not found then raise exception 'No campaign with that invite code.'; end if;
  if exists (select 1 from campaign_members where campaign_id = c.id and user_id = u) then return c.id; end if;
  insert into campaign_members (campaign_id, user_id) values (c.id, u);
  perform public.hsi_event(c.id, 'member_joined', null, null, jsonb_build_object('playerName', public.hsi_name(u)));
  return c.id;
end $$;

create or replace function public.choose_campaign_character(p_campaign uuid, p_character uuid) returns jsonb language plpgsql security definer set search_path = public as $$
declare u uuid := public.hs_uid(); ch characters; camp campaigns;
begin
  if not public.hs_is_member(p_campaign) then raise exception 'You''re not in this campaign.'; end if;
  if p_character is not null then
    select * into ch from characters where id = p_character;
    if not found or ch.owner_id <> u then raise exception 'That character belongs to someone else.'; end if;
    select * into camp from campaigns where id = p_campaign;
    if ch.ruleset = 'mixed' and not camp.allow_mixed then
      raise exception '% mixes 2014 and 2024 rules, and this campaign doesn''t allow mixing.', ch.name;
    elsif ch.ruleset in ('2014', '2024') and not (ch.ruleset = any (camp.rulesets)) then
      raise exception '% uses % rules; this campaign allows %.', ch.name, ch.ruleset, array_to_string(camp.rulesets, ' and ');
    end if;
  end if;
  update campaign_members set character_id = p_character where campaign_id = p_campaign and user_id = u;
  if p_character is not null then
    perform public.hsi_event(p_campaign, 'character_chosen', null, p_character,
      jsonb_build_object('playerName', public.hsi_name(u), 'characterName', (select name from characters where id = p_character)));
    -- if an encounter is running, add them to it
    perform public.hsi_sync_party(e.id, p_campaign) from encounters e where e.campaign_id = p_campaign and e.active;
    update encounters set version = version + 1 where campaign_id = p_campaign and active;
  end if;
  return public.campaign_detail(p_campaign);
end $$;

create or replace function public.remove_member(p_campaign uuid, p_user uuid) returns void language plpgsql security definer set search_path = public as $$
declare u uuid := public.hs_uid();
begin
  if not (public.hs_is_dm(p_campaign) or p_user = u) then raise exception 'Only the DM can remove players.'; end if;
  delete from combatants where owner_id = p_user and encounter_id in (select id from encounters where campaign_id = p_campaign and active);
  delete from campaign_members where campaign_id = p_campaign and user_id = p_user;
  update encounters set version = version + 1 where campaign_id = p_campaign and active;
end $$;

-- The full character, for the DM (read-only) or its owner
create or replace function public.campaign_character(p_campaign uuid, p_character uuid) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare u uuid := public.hs_uid(); ch characters;
begin
  select c.* into ch from characters c join campaign_members m on m.character_id = c.id and m.campaign_id = p_campaign where c.id = p_character;
  if not found or not (public.hs_is_dm(p_campaign) or ch.owner_id = u) then raise exception 'Character not found.'; end if;
  return jsonb_build_object('id', ch.id, 'name', ch.name, 'data', ch.data, 'stats', ch.stats, 'hp', ch.hp_current, 'hpTemp', ch.hp_temp,
    'inspiration', ch.inspiration, 'ownerName', public.hsi_name(ch.owner_id), 'updatedAt', ch.updated_at);
end $$;

-- ---------- DM tools ----------
create or replace function public.grant_inspiration(p_campaign uuid, p_characters uuid[], p_message text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare u uuid := public.hs_uid(); ch record; total int; res jsonb := '[]'::jsonb; cname text; msg text := public.hsi_clean(p_message, 200);
begin
  if not public.hs_is_dm(p_campaign) then raise exception 'Only the DM can award Inspiration.'; end if;
  select name into cname from campaigns where id = p_campaign;
  for ch in select c.id, c.owner_id, c.name, c.inspiration from characters c
            join campaign_members m on m.character_id = c.id and m.campaign_id = p_campaign
            where c.id = any(p_characters) loop
    update characters set inspiration = least(public.hs_inspiration_max(), inspiration + 1) where id = ch.id returning inspiration into total;
    perform public.hsi_event(p_campaign, 'inspiration', ch.owner_id, ch.id, jsonb_build_object(
      'from', public.hsi_name(u), 'message', msg, 'characterName', ch.name, 'total', total,
      'capped', ch.inspiration >= public.hs_inspiration_max(), 'campaignName', cname));
    res := res || jsonb_build_object('characterId', ch.id, 'name', ch.name, 'total', total);
  end loop;
  if jsonb_array_length(res) = 0 then raise exception 'Pick at least one character in this campaign.'; end if;
  return res;
end $$;

create or replace function public.dm_adjust_hp(p_campaign uuid, p_character uuid, p_dmg int, p_heal int, p_temp int) returns jsonb
language plpgsql security definer set search_path = public as $$
declare r jsonb; ownr uuid; cname text;
begin
  if not public.hs_is_dm(p_campaign) then raise exception 'Only the DM can do that.'; end if;
  select c.owner_id, c.name into ownr, cname from characters c join campaign_members m on m.character_id = c.id and m.campaign_id = p_campaign where c.id = p_character;
  if not found then raise exception 'That character isn''t in this campaign.'; end if;
  r := public.hsi_apply_char_hp(p_character, p_dmg, p_heal, p_temp, null);
  perform public.hsi_event(p_campaign, 'hp', ownr, p_character, r || jsonb_build_object('by', public.hsi_name(auth.uid()), 'characterName', cname));
  update encounters set version = version + 1 where campaign_id = p_campaign and active;
  return r;
end $$;

-- ---------- Events ----------
create or replace function public.pending_events() returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', ev.id, 'kind', ev.kind, 'payload', ev.payload, 'campaignId', ev.campaign_id,
      'characterId', ev.character_id, 'createdAt', ev.created_at) order by ev.id), '[]'::jsonb)
  from (select * from campaign_events where target_user = public.hs_uid() and seen_at is null
          and created_at > now() - interval '7 days' order by id limit 20) ev $$;

create or replace function public.mark_events_seen(p_ids bigint[]) returns void language sql security definer set search_path = public as $$
  update campaign_events set seen_at = now() where id = any(p_ids) and target_user = public.hs_uid() and seen_at is null $$;

-- ---------- Encounters ----------
-- What the caller may see: the DM gets everything; players get their own HP/AC only.
create or replace function public.encounter_state(p_campaign uuid) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare u uuid := public.hs_uid(); e encounters; dm boolean;
begin
  if not public.hs_in_campaign(p_campaign) then raise exception 'You''re not in this campaign.'; end if;
  select * into e from encounters where campaign_id = p_campaign and active;
  if not found then return null; end if;
  dm := public.hs_is_dm(p_campaign);
  return jsonb_build_object(
    'id', e.id, 'campaignId', p_campaign, 'code', (select name from campaigns where id = p_campaign), 'name', e.name,
    'v', e.version, 'started', e.started, 'round', e.round, 'turnId', e.turn_id, 'log', e.log, 'isDm', dm,
    'memberCount', (select count(*) from campaign_members where campaign_id = p_campaign), 'minPlayers', public.hs_campaign_min_players(),
    'entries', coalesce((select jsonb_agg(x order by s) from (
        select c.sort as s, jsonb_strip_nulls(jsonb_build_object(
          'id', c.id, 'name', coalesce(ch.name, c.name), 'kind', c.kind, 'init', c.init, 'bonus', c.bonus, 'out', c."out",
          'owner', c.owner_id, 'charId', c.character_id,
          'hp',    case when dm or c.owner_id = u then case when ch.id is not null then coalesce(ch.hp_current, public.hsi_int(ch.stats->>'hpMax')) else c.hp end end,
          'maxHp', case when dm or c.owner_id = u then case when ch.id is not null then public.hsi_int(ch.stats->>'hpMax') else c.max_hp end end,
          'tempHp',case when dm or c.owner_id = u then case when ch.id is not null then ch.hp_temp else c.temp_hp end end,
          'ac',    case when dm or c.owner_id = u then coalesce(public.hsi_int(ch.stats->>'ac'), c.ac) end,
          'inspiration', case when dm or c.owner_id = u then ch.inspiration end)) as x
        from combatants c left join characters ch on ch.id = c.character_id
        where c.encounter_id = e.id) s), '[]'::jsonb));
end $$;

create or replace function public.encounter_op(p_campaign uuid, p_op jsonb) returns jsonb language plpgsql security definer set search_path = public as $$
declare
  u uuid := public.hs_uid();
  dm boolean := public.hs_is_dm(p_campaign);
  t text := p_op->>'type';
  e encounters; c combatants; cur combatants; nb combatants;
  n int; existing int; grp int; bon int; hpv int; nm text; base text; r jsonb; tmp int; v int; was_current boolean;
begin
  if not public.hs_in_campaign(p_campaign) then raise exception 'You''re not in this campaign.'; end if;

  if t = 'open' then
    if not dm then raise exception 'Only the DM can do that.'; end if;
    select * into e from encounters where campaign_id = p_campaign and active;
    if not found then
      insert into encounters (campaign_id, name) values (p_campaign, coalesce(nullif(public.hsi_clean(p_op->>'name', 60), ''), 'Encounter')) returning * into e;
      perform public.hsi_log(e.id, 'Encounter opened');
      perform public.hsi_event(p_campaign, 'encounter_opened', null, null, '{}'::jsonb);
    end if;
    perform public.hsi_sync_party(e.id, p_campaign);
    update encounters set version = version + 1, updated_at = now() where id = e.id;
    return public.encounter_state(p_campaign);
  end if;

  select * into e from encounters where campaign_id = p_campaign and active for update;
  if not found then raise exception 'There''s no encounter running.'; end if;

  if t not in ('setInit', 'next') and not dm then raise exception 'Only the DM can do that.'; end if;

  if t = 'syncParty' then
    perform public.hsi_sync_party(e.id, p_campaign);

  elsif t = 'setInit' then
    if p_op->>'id' is not null then
      select * into c from combatants where id = (p_op->>'id')::uuid and encounter_id = e.id;
    else
      select * into c from combatants where encounter_id = e.id and owner_id = u order by created_at limit 1;
    end if;
    if c.id is null then raise exception 'You''re not in this encounter yet.'; end if;
    if not dm and c.owner_id is distinct from u then raise exception 'You can only set your own initiative.'; end if;
    update combatants set init = public.hsi_num(p_op->'init', -50, 99) where id = c.id;
    if e.started then perform public.hsi_place(c.id); end if;

  elsif t = 'addEnemies' then
    n := greatest(1, least(20, coalesce(public.hsi_num(p_op->'count', 1, 20), 1)));
    base := coalesce(nullif(public.hsi_clean(p_op->>'name', 36), ''), 'Enemy');
    bon := coalesce(public.hsi_num(p_op->'bonus', -10, 30), 0);
    select count(*) into existing from combatants where encounter_id = e.id and (name = base or name like base || ' %');
    grp := coalesce(public.hsi_num(p_op->'init', -50, 99),
                    case when coalesce(p_op->>'roll', 'false') in ('true', '1') then 1 + floor(random() * 20)::int + bon end);
    for i in 1..n loop
      nm := case when n > 1 or existing > 0 then base || ' ' || (existing + i) else base end;
      hpv := public.hsi_roll_hp(p_op->>'hp');
      insert into combatants (encounter_id, kind, name, bonus, init, hp, max_hp, ac, sort)
      values (e.id, case when coalesce(p_op->>'pc', 'false') in ('true', '1') then 'pc' else 'enemy' end, nm, bon, grp, hpv, hpv,
              public.hsi_num(p_op->'ac', 0, 50), (select coalesce(max(sort), 0) + 1 from combatants where encounter_id = e.id))
      returning * into c;
      if e.started then perform public.hsi_place(c.id); end if;
    end loop;

  elsif t = 'update' then
    select * into c from combatants where id = (p_op->>'id')::uuid and encounter_id = e.id;
    if c.id is null then raise exception 'That combatant is gone.'; end if;
    if p_op ? 'name' and c.character_id is null then update combatants set name = coalesce(nullif(public.hsi_clean(p_op->>'name', 40), ''), name) where id = c.id; end if;
    if p_op ? 'init' then
      update combatants set init = public.hsi_num(p_op->'init', -50, 99) where id = c.id;
      if e.started then perform public.hsi_place(c.id); end if;
    end if;
    if p_op ? 'out' then
      update combatants set "out" = coalesce((p_op->>'out')::boolean, false) where id = c.id;
      if (p_op->>'out')::boolean and e.turn_id = c.id then perform public.hsi_advance(e.id, 1); end if;
    end if;

  elsif t = 'remove' then
    select * into c from combatants where id = (p_op->>'id')::uuid and encounter_id = e.id;
    if c.id is null then raise exception 'That combatant is gone.'; end if;
    if e.turn_id = c.id then perform public.hsi_advance(e.id, 1); end if;
    delete from combatants where id = c.id;
    if not exists (select 1 from combatants where encounter_id = e.id) then update encounters set turn_id = null where id = e.id; end if;

  elsif t = 'rollEnemies' then
    update combatants set init = 1 + floor(random() * 20)::int + bonus where encounter_id = e.id and kind = 'enemy' and init is null;
    if e.started then perform public.hsi_sort_all(e.id); end if;

  elsif t = 'move' then
    select * into c from combatants where id = (p_op->>'id')::uuid and encounter_id = e.id;
    if c.id is null then raise exception 'That combatant is gone.'; end if;
    if coalesce(public.hsi_num(p_op->'dir', -1, 1), 1) > 0 then
      select * into nb from combatants where encounter_id = e.id and sort > c.sort order by sort limit 1;
    else
      select * into nb from combatants where encounter_id = e.id and sort < c.sort order by sort desc limit 1;
    end if;
    if nb.id is not null then
      update combatants set sort = nb.sort where id = c.id;
      update combatants set sort = c.sort where id = nb.id;
    end if;

  elsif t = 'start' then
    if (select count(*) from campaign_members where campaign_id = p_campaign) < public.hs_campaign_min_players() then
      raise exception 'A campaign needs at least % players to start combat.', public.hs_campaign_min_players();
    end if;
    if not exists (select 1 from combatants where encounter_id = e.id and not "out") then raise exception 'Add some combatants first.'; end if;
    perform public.hsi_sort_all(e.id);
    update encounters set started = true, round = 1,
      turn_id = (select id from combatants where encounter_id = e.id and not "out" order by sort limit 1) where id = e.id;
    perform public.hsi_log(e.id, 'Combat started — ' || coalesce((select coalesce(ch.name, c2.name) from encounters e2 join combatants c2 on c2.id = e2.turn_id left join characters ch on ch.id = c2.character_id where e2.id = e.id), '?') || ' goes first');
    perform public.hsi_event(p_campaign, 'combat_started', null, null, '{}'::jsonb);

  elsif t = 'next' then
    if not e.started then raise exception 'Combat hasn''t started.'; end if;
    select * into cur from combatants where id = e.turn_id;
    if not dm and (cur.id is null or cur.owner_id is distinct from u) then raise exception 'It isn''t your turn.'; end if;
    if p_op->>'expect' is not null and cur.id is not null and cur.id::text <> p_op->>'expect' then
      return public.encounter_state(p_campaign);   -- stale double tap: ignore
    end if;
    perform public.hsi_advance(e.id, 1);

  elsif t = 'prev' then
    if e.started then perform public.hsi_advance(e.id, -1); end if;

  elsif t = 'hp' then
    select * into c from combatants where id = (p_op->>'id')::uuid and encounter_id = e.id;
    if c.id is null then raise exception 'That combatant is gone.'; end if;
    if c.character_id is not null then
      r := public.hsi_apply_char_hp(c.character_id, public.hsi_num(p_op->'dmg', 0, 9999), public.hsi_num(p_op->'heal', 0, 9999),
                                    public.hsi_num(p_op->'temp', 0, 999), public.hsi_num(p_op->'set', 0, 9999));
      perform public.hsi_event(p_campaign, 'hp', c.owner_id, c.character_id,
        r || jsonb_build_object('by', public.hsi_name(u), 'characterName', (select name from characters where id = c.character_id)));
    else
      if p_op->'max' is not null then
        v := public.hsi_num(p_op->'max', 1, 9999);
        update combatants set max_hp = v, hp = least(coalesce(hp, v), v) where id = c.id returning * into c;
      end if;
      v := coalesce(c.hp, c.max_hp, 0); tmp := coalesce(c.temp_hp, 0);
      if p_op->'set' is not null then v := public.hsi_num(p_op->'set', 0, 9999); end if;
      if coalesce(public.hsi_num(p_op->'dmg', 0, 9999), 0) > 0 then
        n := least(tmp, public.hsi_num(p_op->'dmg', 0, 9999)); tmp := tmp - n;
        v := greatest(0, v - (public.hsi_num(p_op->'dmg', 0, 9999) - n));
      end if;
      if coalesce(public.hsi_num(p_op->'heal', 0, 9999), 0) > 0 then v := v + public.hsi_num(p_op->'heal', 0, 9999); end if;
      if coalesce(public.hsi_num(p_op->'temp', 0, 999), 0) > 0 then tmp := greatest(tmp, public.hsi_num(p_op->'temp', 0, 999)); end if;
      if c.max_hp is not null then v := least(v, c.max_hp); end if;
      was_current := e.turn_id = c.id;
      update combatants set hp = v, temp_hp = tmp,
        "out" = case when kind = 'enemy' and v = 0 then true when kind = 'enemy' and v > 0 and "out" and coalesce(public.hsi_num(p_op->'heal', 0, 9999), 0) > 0 then false else "out" end
      where id = c.id;
      if c.kind = 'enemy' and v = 0 and not c."out" then
        perform public.hsi_log(e.id, c.name || ' drops');
        if was_current and e.started then perform public.hsi_advance(e.id, 1); end if;
      end if;
    end if;

  elsif t = 'end' then
    update encounters set active = false, started = false where id = e.id;
    perform public.hsi_log(e.id, 'Combat ended');
    perform public.hsi_event(p_campaign, 'combat_ended', null, null, '{}'::jsonb);
    return null;

  else
    raise exception 'Unknown action: %', t;
  end if;

  update encounters set version = version + 1, updated_at = now() where id = e.id;
  return public.encounter_state(p_campaign);
end $$;

-- ---------------------------------------------------------------------
-- Table Library: the DM's own entries (subclass features, feats, spells,
-- weapons) that players in the campaign can add to their characters.
-- ---------------------------------------------------------------------
create or replace function public.hs_library_max() returns int language sql immutable as $$ select 500 $$;

create table if not exists public.campaign_library (
  id          uuid primary key default gen_random_uuid(),
  campaign_id uuid not null references public.campaigns(id) on delete cascade,
  kind        text not null,
  name        text not null,
  grp         text not null default '',
  data        jsonb not null default '{}'::jsonb,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index if not exists campaign_library_campaign_idx on public.campaign_library(campaign_id, grp, name);
alter table public.campaign_library drop constraint if exists campaign_library_kind_check;
alter table public.campaign_library add constraint campaign_library_kind_check check (kind in ('feature', 'spell', 'weapon', 'class', 'subclass', 'species'));
alter table public.campaign_library enable row level security;
drop policy if exists "library: same campaign" on public.campaign_library;
create policy "library: same campaign" on public.campaign_library for select to authenticated using (public.hs_in_campaign(campaign_id));
revoke all on public.campaign_library from public, anon, authenticated;
grant select on public.campaign_library to authenticated;

create or replace function public.library_list(p_campaign uuid) returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  perform public.hs_uid();
  if not public.hs_in_campaign(p_campaign) then raise exception 'You''re not in that campaign.'; end if;
  return coalesce((select jsonb_agg(l.data || jsonb_build_object('id', l.id, 'type', l.kind, 'name', l.name, 'source', l.grp,
                     'updatedAt', extract(epoch from l.updated_at)::bigint) order by l.grp, l.name)
                   from campaign_library l where l.campaign_id = p_campaign), '[]'::jsonb);
end $$;

create or replace function public.library_save(p_campaign uuid, p_entries jsonb) returns jsonb language plpgsql security definer set search_path = public as $$
declare e jsonb; k text; nm text; g text; eid uuid; n int; lim int;
begin
  perform public.hs_uid();
  if not public.hs_is_dm(p_campaign) then raise exception 'Only the DM can do that.'; end if;
  if jsonb_typeof(p_entries) <> 'array' then raise exception 'Expected a list of entries.'; end if;
  if jsonb_array_length(p_entries) > 200 then raise exception 'Save up to 200 entries at a time.'; end if;
  for e in select value from jsonb_array_elements(p_entries) loop
    if jsonb_typeof(e) <> 'object' then raise exception 'Each entry must be an object.'; end if;
    k := e->>'type';
    if k is null or k not in ('feature', 'spell', 'weapon', 'class', 'subclass', 'species') then raise exception 'Unknown entry type: %', coalesce(k, '(none)'); end if;
    nm := public.hsi_clean(e->>'name', 60);
    if nm = '' then raise exception 'Every entry needs a name.'; end if;
    g := public.hsi_clean(coalesce(e->>'source', ''), 80);
    lim := case when k in ('class', 'subclass', 'species') then 60000 else 20000 end;
    if length(e::text) > lim then raise exception '"%" is too long. Keep descriptions to a short summary.', nm; end if;
    eid := case when coalesce(e->>'id', '') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then (e->>'id')::uuid else gen_random_uuid() end;
    insert into campaign_library (id, campaign_id, kind, name, grp, data)
      values (eid, p_campaign, k, nm, g, e - 'id' - 'type' - 'name' - 'source' - 'updatedAt' - 'lib' - 'libAt')
      on conflict (id) do update set kind = excluded.kind, name = excluded.name, grp = excluded.grp, data = excluded.data, updated_at = now()
      where campaign_library.campaign_id = p_campaign;
  end loop;
  select count(*) into n from campaign_library where campaign_id = p_campaign;
  if n > public.hs_library_max() then raise exception 'A campaign library holds up to % entries.', public.hs_library_max(); end if;
  return public.library_list(p_campaign);
end $$;

create or replace function public.library_delete(p_campaign uuid, p_ids uuid[]) returns jsonb language plpgsql security definer set search_path = public as $$
begin
  perform public.hs_uid();
  if not public.hs_is_dm(p_campaign) then raise exception 'Only the DM can do that.'; end if;
  delete from campaign_library where campaign_id = p_campaign and id = any (coalesce(p_ids, '{}'));
  return public.library_list(p_campaign);
end $$;

-- ---------------------------------------------------------------------
-- Nat 1 Rally: the DM starts a tapping mini-game on every player's phone.
-- The players' average taps sets the new roll: 100+ = 20, 90-99 = 19, 80-89 = 18 … 0-9 = 10.
-- The DM doesn't play. If no player joins, the 1 stays a 1.
-- ---------------------------------------------------------------------
create table if not exists public.campaign_rallies (
  id           uuid primary key default gen_random_uuid(),
  campaign_id  uuid not null references public.campaigns(id) on delete cascade,
  started_at   timestamptz not null default now(),
  character_id uuid,
  target_name  text not null default '',
  goal         int not null default 100,
  duration     int not null default 10,
  status       text not null default 'live' check (status in ('live', 'won', 'lost')),
  taps         jsonb not null default '{}'::jsonb
);
alter table public.campaign_rallies add column if not exists result int;
create index if not exists campaign_rallies_campaign_idx on public.campaign_rallies(campaign_id, started_at desc);
alter table public.campaign_rallies enable row level security;
drop policy if exists "rallies: same campaign" on public.campaign_rallies;
create policy "rallies: same campaign" on public.campaign_rallies for select to authenticated using (public.hs_in_campaign(campaign_id));
revoke all on public.campaign_rallies from public, anon, authenticated;
grant select on public.campaign_rallies to authenticated;

create or replace function public.hsi_rally_json(r public.campaign_rallies) returns jsonb language sql stable as $$
  select jsonb_build_object('id', r.id, 'campaignId', r.campaign_id, 'characterId', r.character_id, 'targetName', r.target_name,
    'goal', r.goal, 'duration', r.duration, 'status', r.status, 'taps', r.taps, 'result', r.result,
    'average', (select floor(avg((e.value ->> 'taps')::int))::int from jsonb_each(r.taps) e),
    'age', extract(epoch from (now() - r.started_at))) $$;

create or replace function public.rally_start(p_campaign uuid, p_character uuid default null) returns jsonb language plpgsql security definer set search_path = public as $$
declare r campaign_rallies; cname text := ''; m record; camp text;
begin
  perform public.hs_uid();
  if not public.hs_is_dm(p_campaign) then raise exception 'Only the DM can do that.'; end if;
  if exists (select 1 from campaign_rallies where campaign_id = p_campaign and status = 'live' and started_at > now() - interval '30 seconds') then
    raise exception 'A rally is already running.';
  end if;
  if p_character is not null then
    select c.name into cname from characters c join campaign_members cm on cm.character_id = c.id and cm.campaign_id = p_campaign where c.id = p_character;
    if cname is null then raise exception 'That character isn''t in this campaign.'; end if;
  end if;
  select name into camp from campaigns where id = p_campaign;
  insert into campaign_rallies (campaign_id, character_id, target_name) values (p_campaign, p_character, coalesce(cname, '')) returning * into r;
  for m in select user_id from campaign_members where campaign_id = p_campaign loop
    perform public.hsi_event(p_campaign, 'rally', m.user_id, p_character, jsonb_build_object('rallyId', r.id, 'campaignId', p_campaign,
      'campaignName', camp, 'characterName', r.target_name, 'goal', r.goal, 'duration', r.duration, 'by', public.hsi_name(auth.uid()),
      'sentAt', extract(epoch from now())));
  end loop;
  return public.hsi_rally_json(r);
end $$;

create or replace function public.rally_state(p_rally uuid) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare r campaign_rallies;
begin
  perform public.hs_uid();
  select * into r from campaign_rallies where id = p_rally;
  if r.id is null or not public.hs_in_campaign(r.campaign_id) then raise exception 'Rally not found.'; end if;
  return public.hsi_rally_json(r);
end $$;

create or replace function public.rally_tap(p_rally uuid, p_taps int, p_final boolean default false) returns jsonb language plpgsql security definer set search_path = public as $$
declare r campaign_rallies; me uuid := public.hs_uid(); nm text; prev int;
begin
  select * into r from campaign_rallies where id = p_rally for update;
  if r.id is null or not exists (select 1 from campaign_members where campaign_id = r.campaign_id and user_id = me) then raise exception 'Rally not found.'; end if;
  -- 3s countdown + the tapping window + a little slack for slow connections
  if r.status = 'live' and now() <= r.started_at + make_interval(secs => r.duration + 11) then
    select coalesce(c.name, public.hsi_name(me)) into nm from campaign_members cm left join characters c on c.id = cm.character_id
      where cm.campaign_id = r.campaign_id and cm.user_id = me;
    prev := coalesce((r.taps -> me::text ->> 'taps')::int, 0);
    update campaign_rallies set taps = taps || jsonb_build_object(me::text, jsonb_build_object('name', coalesce(nm, 'Player'),
        'taps', greatest(prev, least(400, greatest(0, coalesce(p_taps, 0)))), 'final', coalesce(p_final, false) or coalesce((r.taps -> me::text ->> 'final')::boolean, false)))
      where id = p_rally returning * into r;
  end if;
  return public.hsi_rally_json(r);
end $$;

create or replace function public.rally_finish(p_rally uuid) returns jsonb language plpgsql security definer set search_path = public as $$
declare r campaign_rallies; players int; done int; av numeric; res int;
begin
  perform public.hs_uid();
  select * into r from campaign_rallies where id = p_rally for update;
  if r.id is null or not public.hs_in_campaign(r.campaign_id) then raise exception 'Rally not found.'; end if;
  if r.status <> 'live' then return public.hsi_rally_json(r); end if;
  select count(*) into players from jsonb_object_keys(r.taps);
  select count(*) into done from jsonb_each(r.taps) e where (e.value ->> 'final')::boolean;
  -- settle once every player who joined has finished, or once the window has fully closed
  if (players > 0 and done = players and now() >= r.started_at + make_interval(secs => r.duration + 2))
     or now() > r.started_at + make_interval(secs => r.duration + 11) then
    select avg((e.value ->> 'taps')::int) into av from jsonb_each(r.taps) e;
    res := case when players = 0 then 1 else least(20, 10 + floor(av / 10)::int) end;
    update campaign_rallies set result = res, status = case when res = 20 then 'won' else 'lost' end where id = p_rally returning * into r;
  end if;
  return public.hsi_rally_json(r);
end $$;

-- =====================================================================
-- RULES LIBRARY
-- One versioned library for official (SRD), third-party, homebrew and hand-made content.
--   content_sources        where content comes from (publisher, license, attribution)
--   content_items          one entry (kind + ruleset + id), its current version, enabled
--   content_versions       every version ever made; never edited, never deleted while used
--   content_imports        import history; content_import_items = what each import changed
--   character_content      which entry + version each character uses (relational)
--   character_progression  append-only history of each character's level-ups and choices
-- Scope: 'site' (managed by the Admin) or 'campaign' (managed by that campaign's DM).
-- =====================================================================
create or replace function public.hs_content_kinds() returns text[] language sql immutable as $$
  select array['class','subclass','classFeature','species','background','feat','spell','weapon','armor','gear','magicItem','option','extra'] $$;
-- Campaign DMs may hand-make content now; switch this to true to let them import files into their campaigns.
create or replace function public.hs_dm_imports_enabled() returns boolean language sql immutable as $$ select false $$;

create table if not exists public.content_sources (
  id          uuid primary key default gen_random_uuid(),
  scope       text not null default 'site' check (scope in ('site', 'campaign')),
  campaign_id uuid references public.campaigns(id) on delete cascade,
  scope_key   text generated always as (scope || ':' || coalesce(campaign_id::text, '')) stored,
  key         text not null check (key ~ '^[a-z0-9][a-z0-9._-]*$'),
  name        text not null,
  kind        text not null check (kind in ('srd', 'official', 'third-party', 'homebrew', 'hand-made')),
  publisher   text not null default '',
  license     text not null default '',
  attribution text not null default '',
  url         text not null default '',
  version     text not null default '',
  rules       text not null default '2024' check (rules in ('2014', '2024', 'mixed')),
  created_by  uuid,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  unique (scope_key, key),
  check ((scope = 'site') = (campaign_id is null))
);

create table if not exists public.content_items (
  id              uuid primary key default gen_random_uuid(),
  scope           text not null default 'site' check (scope in ('site', 'campaign')),
  campaign_id     uuid references public.campaigns(id) on delete cascade,
  scope_key       text generated always as (scope || ':' || coalesce(campaign_id::text, '')) stored,
  kind            text not null,
  key             text not null check (key ~ '^[a-z0-9][a-z0-9._-]*$'),
  parent_key      text not null default '',
  rules           text not null default '2024' check (rules in ('2014', '2024')),
  rules_assumed   boolean not null default false,
  compatible      text[] not null default '{}',
  source_id       uuid references public.content_sources(id) on delete restrict,
  name            text not null,
  enabled         boolean not null default true,
  disabled_reason text,
  current_version int not null default 1,
  created_by      uuid,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  check ((scope = 'site') = (campaign_id is null)),
  check (kind = any (public.hs_content_kinds()))
);
create unique index if not exists content_items_identity on public.content_items(scope_key, kind, rules, parent_key, key);
create index if not exists content_items_campaign_idx on public.content_items(campaign_id);

create table if not exists public.content_versions (
  item_id    uuid not null references public.content_items(id) on delete cascade,
  version    int not null check (version >= 1),
  data       jsonb not null,
  hash       text not null,
  deps       jsonb not null default '[]'::jsonb,
  automation jsonb not null default '{}'::jsonb,
  import_id  uuid,
  note       text not null default '',
  created_by uuid,
  created_at timestamptz not null default now(),
  primary key (item_id, version)
);
create index if not exists content_versions_deps_idx on public.content_versions using gin (deps);

create table if not exists public.content_imports (
  id             uuid primary key default gen_random_uuid(),
  scope          text not null default 'site' check (scope in ('site', 'campaign')),
  campaign_id    uuid references public.campaigns(id) on delete cascade,
  scope_key      text generated always as (scope || ':' || coalesce(campaign_id::text, '')) stored,
  filename       text not null default '',
  source_id      uuid references public.content_sources(id) on delete set null,
  status         text not null default 'committed' check (status in ('committed', 'rolled_back')),
  summary        jsonb not null default '{}'::jsonb,
  created_by     uuid,
  created_at     timestamptz not null default now(),
  rolled_back_by uuid,
  rolled_back_at timestamptz
);
create table if not exists public.content_import_items (
  import_id    uuid not null references public.content_imports(id) on delete cascade,
  item_id      uuid not null references public.content_items(id) on delete cascade,
  action       text not null check (action in ('created', 'updated', 'reenabled')),
  from_version int,
  to_version   int not null,
  was_enabled  boolean,
  primary key (import_id, item_id)
);
create index if not exists content_import_items_item_idx on public.content_import_items(item_id);

create table if not exists public.character_content (
  character_id uuid not null references public.characters(id) on delete cascade,
  item_id      uuid not null,
  version      int not null,
  role         text not null default '',
  updated_at   timestamptz not null default now(),
  primary key (character_id, item_id),
  foreign key (item_id, version) references public.content_versions(item_id, version) on delete restrict
);
create index if not exists character_content_item_idx on public.character_content(item_id, version);

create table if not exists public.character_progression (
  character_id uuid not null references public.characters(id) on delete cascade,
  seq          int not null,
  at           timestamptz not null default now(),
  kind         text not null,
  level        int,
  event        jsonb not null,
  primary key (character_id, seq)
);

create table if not exists public.content_revisions (
  scope_key  text primary key,
  rev        bigint not null default 0,
  updated_at timestamptz not null default now()
);

do $$
declare t text;
begin
  foreach t in array array['content_sources', 'content_items', 'content_versions', 'content_imports', 'content_import_items', 'character_content', 'character_progression', 'content_revisions'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from public, anon, authenticated', t);
    execute format('grant select on public.%I to authenticated', t);
  end loop;
end $$;

create or replace function public.hs_content_visible(p_scope text, p_campaign uuid) returns boolean language sql stable security definer set search_path = public as $$
  select p_scope = 'site' or public.hs_is_admin() or (p_campaign is not null and public.hs_in_campaign(p_campaign)) $$;
-- Who may do what: 'import' (files), 'edit' (hand-made entries), 'manage' (enable/disable, set version, roll back, see history & usage)
create or replace function public.hs_content_can(p_action text, p_scope text, p_campaign uuid) returns boolean language sql stable security definer set search_path = public as $$
  select case
    when public.hs_is_admin() then true
    when p_scope = 'campaign' and p_campaign is not null and public.hs_is_dm(p_campaign)
      then p_action in ('edit', 'manage') or (p_action = 'import' and public.hs_dm_imports_enabled())
    else false end $$;

drop policy if exists "sources: visible" on public.content_sources;
create policy "sources: visible" on public.content_sources for select to authenticated using (public.hs_content_visible(scope, campaign_id));
drop policy if exists "items: visible" on public.content_items;
create policy "items: visible" on public.content_items for select to authenticated using (public.hs_content_visible(scope, campaign_id));
drop policy if exists "versions: visible" on public.content_versions;
create policy "versions: visible" on public.content_versions for select to authenticated
  using (exists (select 1 from content_items i where i.id = item_id and public.hs_content_visible(i.scope, i.campaign_id)));
drop policy if exists "imports: managers" on public.content_imports;
create policy "imports: managers" on public.content_imports for select to authenticated using (public.hs_content_can('manage', scope, campaign_id));
drop policy if exists "import items: managers" on public.content_import_items;
create policy "import items: managers" on public.content_import_items for select to authenticated
  using (exists (select 1 from content_imports x where x.id = import_id and public.hs_content_can('manage', x.scope, x.campaign_id)));
drop policy if exists "character content: who can see the character" on public.character_content;
create policy "character content: who can see the character" on public.character_content for select to authenticated
  using (exists (select 1 from characters c where c.id = character_id));
drop policy if exists "progression: who can see the character" on public.character_progression;
create policy "progression: who can see the character" on public.character_progression for select to authenticated
  using (exists (select 1 from characters c where c.id = character_id));
drop policy if exists "revisions: everyone" on public.content_revisions;
create policy "revisions: everyone" on public.content_revisions for select to authenticated using (true);

create or replace function public.hsi_content_bump(p_scope_key text) returns void language sql as $$
  insert into content_revisions (scope_key, rev) values (p_scope_key, 1)
  on conflict (scope_key) do update set rev = content_revisions.rev + 1, updated_at = now() $$;

create or replace function public.hsi_content_scope_key(p_scope text, p_campaign uuid) returns text language sql immutable as $$
  select p_scope || ':' || coalesce(p_campaign::text, '') $$;

create or replace function public.hsi_check_scope(p_action text, p_scope text, p_campaign uuid) returns void language plpgsql stable as $$
begin
  if p_scope not in ('site', 'campaign') or ((p_scope = 'campaign') <> (p_campaign is not null)) then raise exception 'Unknown library scope.'; end if;
  if not public.hs_content_can(p_action, p_scope, p_campaign) then
    raise exception '%', case when p_scope = 'site' then 'Only the site Admin can change the shared library.'
      when p_action = 'import' then 'File imports into a campaign library aren''t switched on yet.'
      else 'Only this campaign''s DM can change its library.' end;
  end if;
end $$;

create or replace function public.hsi_item_json(i content_items) returns jsonb language sql stable as $$
  select jsonb_build_object('id', i.id, 'kind', i.kind, 'key', i.key, 'parent', i.parent_key, 'rules', i.rules, 'rulesAssumed', i.rules_assumed,
    'compatible', to_jsonb(i.compatible), 'scope', i.scope, 'campaignId', i.campaign_id, 'sourceId', i.source_id, 'name', i.name,
    'enabled', i.enabled, 'disabledReason', i.disabled_reason, 'current', i.current_version,
    'hash', (select v.hash from content_versions v where v.item_id = i.id and v.version = i.current_version),
    'automation', (select v.automation from content_versions v where v.item_id = i.id and v.version = i.current_version),
    'updatedAt', extract(epoch from i.updated_at)::bigint) $$;

create or replace function public.hsi_source_json(s content_sources) returns jsonb language sql stable as $$
  select jsonb_build_object('id', s.id, 'key', s.key, 'name', s.name, 'kind', s.kind, 'publisher', s.publisher, 'license', s.license,
    'attribution', s.attribution, 'url', s.url, 'version', s.version, 'rules', s.rules, 'scope', s.scope, 'campaignId', s.campaign_id) $$;

-- Everything this user can see: site content plus their campaigns' content. Phones cache by revision.
create or replace function public.content_manifest() returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  perform public.hs_uid();
  return jsonb_build_object(
    'revs', coalesce((select jsonb_object_agg(r.scope_key, r.rev) from content_revisions r), '{}'::jsonb),
    'sources', coalesce((select jsonb_agg(public.hsi_source_json(s)) from content_sources s
      where s.scope = 'site' or public.hs_in_campaign(s.campaign_id)), '[]'::jsonb),
    'items', coalesce((select jsonb_agg(public.hsi_item_json(i) order by i.kind, i.key) from content_items i
      where i.scope = 'site' or public.hs_in_campaign(i.campaign_id)), '[]'::jsonb));
end $$;

-- Fetch specific versions: p_refs = [[itemId, version], …]. Versions never change, so phones cache them forever.
create or replace function public.content_fetch(p_refs jsonb) returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  perform public.hs_uid();
  if jsonb_typeof(p_refs) <> 'array' or jsonb_array_length(p_refs) > 1500 then raise exception 'Ask for up to 1500 versions at a time.'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('item', v.item_id, 'version', v.version, 'data', v.data, 'deps', v.deps, 'automation', v.automation))
    from jsonb_array_elements(p_refs) r
    join content_versions v on v.item_id = (r->>0)::uuid and v.version = (r->>1)::int
    join content_items i on i.id = v.item_id
    where public.hs_content_visible(i.scope, i.campaign_id)), '[]'::jsonb);
end $$;

create or replace function public.hsi_find_item(p_scope_key text, p_kind text, p_rules text, p_parent text, p_key text) returns content_items language sql stable as $$
  select * from content_items where scope_key = p_scope_key and kind = p_kind and rules = p_rules and parent_key = coalesce(p_parent, '') and key = p_key $$;

-- Is a dependency available? (in the payload, in this scope, or in the site library; any compatible ruleset)
create or replace function public.hsi_dep_ok(p_dep jsonb, p_scope_key text, p_entries jsonb) returns boolean language sql stable as $$
  select exists (select 1 from jsonb_array_elements(p_entries) e
                 where e->>'kind' = p_dep->>'kind' and (p_dep->>'key' = '*' or e->>'key' = p_dep->>'key')
                   and coalesce(e->>'parent', '') = coalesce(p_dep->>'parent', coalesce(e->>'parent', ''))
                   and (p_dep->>'rules' is null or e->>'rules' = p_dep->>'rules' or coalesce(e->'compatible', '[]'::jsonb) ? (p_dep->>'rules')))
      or exists (select 1 from content_items i
                 where i.scope_key in (p_scope_key, 'site:') and i.enabled and i.kind = p_dep->>'kind' and (p_dep->>'key' = '*' or i.key = p_dep->>'key')
                   and (p_dep->>'parent' is null or i.parent_key = p_dep->>'parent')
                   and (p_dep->>'rules' is null or i.rules = p_dep->>'rules' or (p_dep->>'rules') = any (i.compatible))) $$;

-- Preview an import without changing anything. p_entries = [{kind,key,parent,rules,compatible,name,data,deps,automation}]
create or replace function public.content_import_preview(p_scope text, p_campaign uuid, p_entries jsonb) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare sk text := public.hsi_content_scope_key(p_scope, p_campaign); e jsonb; it content_items; h text; res jsonb := '[]'::jsonb; st text;
        missing jsonb; dups jsonb; used int; cur jsonb;
begin
  perform public.hs_uid(); perform public.hsi_check_scope('import', p_scope, p_campaign);
  if jsonb_typeof(p_entries) <> 'array' then raise exception 'Expected a list of entries.'; end if;
  if jsonb_array_length(p_entries) > 3000 then raise exception 'Import up to 3000 entries at a time.'; end if;
  for e in select value from jsonb_array_elements(p_entries) loop
    h := md5((e->'data')::text);
    it := public.hsi_find_item(sk, e->>'kind', e->>'rules', e->>'parent', e->>'key');
    used := 0; cur := null;
    if it.id is null then st := 'new';
    else
      select count(*) into used from character_content cc where cc.item_id = it.id;
      select jsonb_build_object('version', v.version, 'hash', v.hash) into cur from content_versions v where v.item_id = it.id and v.version = it.current_version;
      st := case when cur->>'hash' = h and it.enabled then 'unchanged'
                 when cur->>'hash' = h and not it.enabled then case when it.disabled_reason = 'rollback' then 'reenable' else 'unchanged-disabled' end
                 else 'update' end;
    end if;
    select coalesce(jsonb_agg(d), '[]'::jsonb) into missing from jsonb_array_elements(coalesce(e->'deps', '[]'::jsonb)) d where not public.hsi_dep_ok(d, sk, p_entries);
    select coalesce(jsonb_agg(jsonb_build_object('id', i.id, 'key', i.key, 'name', i.name)), '[]'::jsonb) into dups from content_items i
      where i.scope_key = sk and i.kind = e->>'kind' and i.rules = e->>'rules' and i.parent_key = coalesce(e->>'parent', '')
        and lower(i.name) = lower(e->>'name') and i.key <> e->>'key';
    res := res || jsonb_build_array(jsonb_build_object('kind', e->>'kind', 'key', e->>'key', 'parent', coalesce(e->>'parent', ''), 'rules', e->>'rules',
      'name', e->>'name', 'status', st, 'hash', h, 'itemId', it.id, 'current', cur, 'enabled', it.enabled, 'usedBy', used,
      'missing', missing, 'possibleDuplicates', dups));
  end loop;
  return jsonb_build_object('scope', p_scope, 'campaignId', p_campaign, 'entries', res);
end $$;

create or replace function public.hsi_upsert_source(p_scope text, p_campaign uuid, p_source jsonb) returns uuid language plpgsql as $$
declare sid uuid; k text := lower(coalesce(nullif(p_source->>'key', ''), 'unnamed'));
begin
  if coalesce(p_source->>'kind', '') not in ('srd', 'official', 'third-party', 'homebrew', 'hand-made') then raise exception 'Source kind must be srd, official, third-party, homebrew or hand-made.'; end if;
  insert into content_sources (scope, campaign_id, key, name, kind, publisher, license, attribution, url, version, rules, created_by)
  values (p_scope, p_campaign, k, coalesce(nullif(p_source->>'name', ''), k), p_source->>'kind', coalesce(p_source->>'publisher', ''), coalesce(p_source->>'license', ''),
          coalesce(p_source->>'attribution', ''), coalesce(p_source->>'url', ''), coalesce(p_source->>'version', ''), coalesce(nullif(p_source->>'rules', ''), '2024'), auth.uid())
  on conflict (scope_key, key) do update set name = excluded.name, kind = excluded.kind, publisher = excluded.publisher, license = excluded.license,
    attribution = excluded.attribution, url = excluded.url, version = excluded.version, rules = excluded.rules, updated_at = now()
  returning id into sid;
  return sid;
end $$;

-- Write one entry as a new version if it changed. Returns the action taken.
create or replace function public.hsi_put_entry(p_scope text, p_campaign uuid, p_source uuid, p_import uuid, e jsonb, p_note text default '') returns jsonb language plpgsql as $$
declare sk text := public.hsi_content_scope_key(p_scope, p_campaign); it content_items; h text := md5((e->'data')::text); v int; curhash text; act text;
        k text := e->>'kind'; rl text := coalesce(e->>'rules', '2024'); comp text[];
begin
  if k is null or not (k = any (public.hs_content_kinds())) then raise exception 'Unknown content type: %', coalesce(k, '(none)'); end if;
  if coalesce(e->>'key', '') !~ '^[a-z0-9][a-z0-9._-]*$' then raise exception 'Bad id "%" for % "%". Use lowercase letters, numbers and dashes.', e->>'key', k, e->>'name'; end if;
  if coalesce(trim(e->>'name'), '') = '' then raise exception 'Every entry needs a name (% "%").', k, e->>'key'; end if;
  if rl not in ('2014', '2024') then raise exception 'Ruleset must be 2014 or 2024 (% "%").', k, e->>'key'; end if;
  if jsonb_typeof(e->'data') <> 'object' then raise exception 'Entry % "%" has no data.', k, e->>'key'; end if;
  if pg_column_size(e->'data') > 200000 then raise exception '% "%" is too large.', k, e->>'name'; end if;
  select coalesce(array_agg(x), '{}') into comp from jsonb_array_elements_text(coalesce(e->'compatible', '[]'::jsonb)) x where x in ('2014', '2024') and x <> rl;
  it := public.hsi_find_item(sk, k, rl, e->>'parent', e->>'key');
  if it.id is null then
    insert into content_items (id, scope, campaign_id, kind, key, parent_key, rules, rules_assumed, compatible, source_id, name, current_version, created_by)
    values (coalesce((e->>'itemId')::uuid, gen_random_uuid()), p_scope, p_campaign, k, e->>'key', coalesce(e->>'parent', ''), rl, coalesce((e->>'rulesAssumed')::boolean, false), comp, p_source,
            left(trim(e->>'name'), 120), 1, auth.uid())
    returning * into it;
    insert into content_versions (item_id, version, data, hash, deps, automation, import_id, note, created_by)
    values (it.id, 1, e->'data', h, coalesce(e->'deps', '[]'::jsonb), coalesce(e->'automation', '{}'::jsonb), p_import, p_note, auth.uid());
    act := 'created'; v := 1;
    if p_import is not null then insert into content_import_items values (p_import, it.id, 'created', null, 1, null); end if;
  else
    select hash into curhash from content_versions where item_id = it.id and version = it.current_version;
    if curhash = h then
      if not it.enabled and it.disabled_reason = 'rollback' then
        update content_items set enabled = true, disabled_reason = null, updated_at = now() where id = it.id;
        if p_import is not null then insert into content_import_items values (p_import, it.id, 'reenabled', it.current_version, it.current_version, false); end if;
        return jsonb_build_object('action', 'reenabled', 'itemId', it.id, 'version', it.current_version);
      end if;
      return jsonb_build_object('action', 'unchanged', 'itemId', it.id, 'version', it.current_version);
    end if;
    -- the same data as an older version: point back at it instead of duplicating
    select version into v from content_versions where item_id = it.id and hash = h order by version desc limit 1;
    if v is null then
      select coalesce(max(version), 0) + 1 into v from content_versions where item_id = it.id;
      insert into content_versions (item_id, version, data, hash, deps, automation, import_id, note, created_by)
      values (it.id, v, e->'data', h, coalesce(e->'deps', '[]'::jsonb), coalesce(e->'automation', '{}'::jsonb), p_import, p_note, auth.uid());
    end if;
    if p_import is not null then insert into content_import_items values (p_import, it.id, 'updated', it.current_version, v, it.enabled); end if;
    update content_items set current_version = v, name = left(trim(e->>'name'), 120), compatible = comp, source_id = coalesce(p_source, source_id),
      rules_assumed = coalesce((e->>'rulesAssumed')::boolean, false),
      enabled = case when disabled_reason = 'rollback' then true else enabled end,
      disabled_reason = case when disabled_reason = 'rollback' then null else disabled_reason end, updated_at = now()
    where id = it.id;
    act := 'updated';
  end if;
  return jsonb_build_object('action', act, 'itemId', it.id, 'version', v);
end $$;

-- Commit an import. All or nothing. p_source = {key,name,kind,publisher,license,attribution,url,version,rules}
create or replace function public.content_import_commit(p_scope text, p_campaign uuid, p_source jsonb, p_filename text, p_entries jsonb) returns jsonb language plpgsql security definer set search_path = public as $$
declare imp uuid; sid uuid; e jsonb; r jsonb; created int := 0; updated int := 0; same int := 0; reen int := 0; seen text[] := '{}'; ident text;
begin
  perform public.hs_uid(); perform public.hsi_check_scope('import', p_scope, p_campaign);
  if jsonb_typeof(p_entries) <> 'array' or jsonb_array_length(p_entries) = 0 then raise exception 'Nothing to import.'; end if;
  if jsonb_array_length(p_entries) > 3000 then raise exception 'Import up to 3000 entries at a time.'; end if;
  sid := public.hsi_upsert_source(p_scope, p_campaign, p_source);
  insert into content_imports (scope, campaign_id, filename, source_id, created_by) values (p_scope, p_campaign, left(coalesce(p_filename, ''), 200), sid, auth.uid()) returning id into imp;
  for e in select value from jsonb_array_elements(p_entries) loop
    ident := concat_ws('|', e->>'kind', coalesce(e->>'rules', '2024'), e->>'parent', e->>'key');
    if ident = any (seen) then raise exception 'The file lists % "%" twice.', e->>'kind', e->>'key'; end if;
    seen := seen || ident;
    r := public.hsi_put_entry(p_scope, p_campaign, sid, imp, e - 'itemId');
    case r->>'action' when 'created' then created := created + 1; when 'updated' then updated := updated + 1; when 'reenabled' then reen := reen + 1; else same := same + 1; end case;
  end loop;
  update content_imports set summary = jsonb_build_object('created', created, 'updated', updated, 'unchanged', same, 'reenabled', reen, 'total', jsonb_array_length(p_entries)) where id = imp;
  if created + updated + reen = 0 then
    delete from content_imports where id = imp;   -- nothing changed: don't clutter the history
    return jsonb_build_object('importId', null, 'created', 0, 'updated', 0, 'unchanged', same, 'reenabled', 0);
  end if;
  perform public.hsi_content_bump(public.hsi_content_scope_key(p_scope, p_campaign));
  return jsonb_build_object('importId', imp, 'created', created, 'updated', updated, 'unchanged', same, 'reenabled', reen);
end $$;

-- Undo an import: entries it created are disabled, entries it updated go back to their previous version. Nothing is deleted.
create or replace function public.content_import_rollback(p_import uuid) returns jsonb language plpgsql security definer set search_path = public as $$
declare x content_imports; r record; later text; n int := 0;
begin
  perform public.hs_uid();
  select * into x from content_imports where id = p_import for update;
  if x.id is null then raise exception 'Import not found.'; end if;
  perform public.hsi_check_scope('import', x.scope, x.campaign_id);
  if x.status <> 'committed' then raise exception 'That import was already rolled back.'; end if;
  select string_agg(distinct coalesce(nullif(y.filename, ''), 'an import') || ' (' || to_char(y.created_at, 'Mon DD HH24:MI') || ')', ', ') into later
    from content_import_items a join content_import_items b on b.item_id = a.item_id and b.import_id <> a.import_id
    join content_imports y on y.id = b.import_id
    where a.import_id = p_import and y.status = 'committed' and y.created_at > x.created_at;
  if later is not null then raise exception 'A newer import changed the same entries: %. Roll that back first.', later; end if;
  for r in select * from content_import_items where import_id = p_import loop
    if r.action = 'created' then update content_items set enabled = false, disabled_reason = 'rollback', updated_at = now() where id = r.item_id;
    elsif r.action = 'updated' then update content_items set current_version = r.from_version, enabled = coalesce(r.was_enabled, enabled), updated_at = now() where id = r.item_id;
    elsif r.action = 'reenabled' then update content_items set enabled = false, disabled_reason = 'rollback', updated_at = now() where id = r.item_id;
    end if;
    n := n + 1;
  end loop;
  update content_imports set status = 'rolled_back', rolled_back_by = auth.uid(), rolled_back_at = now() where id = p_import;
  perform public.hsi_content_bump(x.scope_key);
  return jsonb_build_object('importId', p_import, 'reverted', n);
end $$;

create or replace function public.content_set_enabled(p_items uuid[], p_enabled boolean) returns jsonb language plpgsql security definer set search_path = public as $$
declare i content_items; n int := 0;
begin
  perform public.hs_uid();
  for i in select * from content_items where id = any (coalesce(p_items, '{}')) loop
    perform public.hsi_check_scope('manage', i.scope, i.campaign_id);
    update content_items set enabled = p_enabled, disabled_reason = case when p_enabled then null else 'manual' end, updated_at = now() where id = i.id;
    perform public.hsi_content_bump(i.scope_key); n := n + 1;
  end loop;
  return jsonb_build_object('changed', n);
end $$;

-- Point an entry at one of its versions (roll a single entry back or forward)
create or replace function public.content_set_current(p_item uuid, p_version int) returns jsonb language plpgsql security definer set search_path = public as $$
declare i content_items;
begin
  perform public.hs_uid();
  select * into i from content_items where id = p_item;
  if i.id is null then raise exception 'Entry not found.'; end if;
  perform public.hsi_check_scope('manage', i.scope, i.campaign_id);
  if not exists (select 1 from content_versions where item_id = p_item and version = p_version) then raise exception 'That version doesn''t exist.'; end if;
  update content_items set current_version = p_version, updated_at = now() where id = p_item returning * into i;
  perform public.hsi_content_bump(i.scope_key);
  return public.hsi_item_json(i);
end $$;

-- Hand-made entries (the DM's Table Library forms, or "edit by hand" in the Admin library)
create or replace function public.content_save_item(p_scope text, p_campaign uuid, p_entry jsonb, p_note text default '') returns jsonb language plpgsql security definer set search_path = public as $$
declare sid uuid; r jsonb; i content_items; ex content_items;
begin
  perform public.hs_uid(); perform public.hsi_check_scope('edit', p_scope, p_campaign);
  if p_entry ? 'itemId' then
    select * into ex from content_items where id = (p_entry->>'itemId')::uuid;
    if ex.id is not null and (ex.scope <> p_scope or ex.campaign_id is distinct from p_campaign) then raise exception 'That entry belongs to another library.'; end if;
    if ex.id is not null then p_entry := p_entry || jsonb_build_object('kind', ex.kind, 'key', ex.key, 'parent', ex.parent_key, 'rules', ex.rules); end if;
  end if;
  sid := coalesce(ex.source_id, public.hsi_upsert_source(p_scope, p_campaign, jsonb_build_object('key', 'hand-made', 'name', case when p_scope = 'site' then 'Hand-made (site)' else 'Table Library' end, 'kind', 'hand-made')));
  r := public.hsi_put_entry(p_scope, p_campaign, sid, null, p_entry, coalesce(p_note, ''));
  perform public.hsi_content_bump(public.hsi_content_scope_key(p_scope, p_campaign));
  select * into i from content_items where id = (r->>'itemId')::uuid;
  return public.hsi_item_json(i) || jsonb_build_object('action', r->>'action');
end $$;

-- Full detail for one entry: versions, who uses which version, what depends on it
create or replace function public.content_item_detail(p_item uuid) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare i content_items; mgr boolean;
begin
  perform public.hs_uid();
  select * into i from content_items where id = p_item;
  if i.id is null or not public.hs_content_visible(i.scope, i.campaign_id) then raise exception 'Entry not found.'; end if;
  mgr := public.hs_content_can('manage', i.scope, i.campaign_id);
  return public.hsi_item_json(i) || jsonb_build_object(
    'canManage', mgr,
    'source', (select public.hsi_source_json(s) from content_sources s where s.id = i.source_id),
    'versions', coalesce((select jsonb_agg(jsonb_build_object('version', v.version, 'hash', v.hash, 'note', v.note, 'createdAt', extract(epoch from v.created_at)::bigint,
        'by', public.hsi_name(v.created_by), 'importId', v.import_id, 'filename', (select filename from content_imports x where x.id = v.import_id),
        'automation', v.automation, 'usedBy', (select count(*) from character_content cc where cc.item_id = i.id and cc.version = v.version)) order by v.version desc)
      from content_versions v where v.item_id = i.id), '[]'::jsonb),
    'usage', case when mgr then coalesce((select jsonb_agg(jsonb_build_object('characterId', c.id, 'name', c.name, 'owner', public.hsi_name(c.owner_id), 'version', cc.version, 'role', cc.role) order by c.name)
        from character_content cc join characters c on c.id = cc.character_id where cc.item_id = i.id), '[]'::jsonb) else null end,
    'dependents', coalesce((select jsonb_agg(distinct jsonb_build_object('id', d.id, 'kind', d.kind, 'key', d.key, 'name', d.name)) from content_items d
        join content_versions dv on dv.item_id = d.id and dv.version = d.current_version
        where dv.deps @> jsonb_build_array(jsonb_build_object('kind', i.kind, 'key', i.key)) and d.id <> i.id
          and public.hs_content_visible(d.scope, d.campaign_id)), '[]'::jsonb));
end $$;

create or replace function public.content_imports_list(p_scope text, p_campaign uuid) returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  perform public.hs_uid(); perform public.hsi_check_scope('manage', p_scope, p_campaign);
  return coalesce((select jsonb_agg(jsonb_build_object('id', x.id, 'filename', x.filename, 'status', x.status, 'summary', x.summary,
      'createdAt', extract(epoch from x.created_at)::bigint, 'by', public.hsi_name(x.created_by),
      'rolledBackAt', extract(epoch from x.rolled_back_at)::bigint, 'rolledBackBy', public.hsi_name(x.rolled_back_by),
      'source', (select public.hsi_source_json(s) from content_sources s where s.id = x.source_id),
      'items', (select coalesce(jsonb_agg(jsonb_build_object('itemId', ii.item_id, 'kind', i.kind, 'key', i.key, 'name', i.name, 'action', ii.action,
          'from', ii.from_version, 'to', ii.to_version) order by i.kind, i.name), '[]'::jsonb)
        from content_import_items ii join content_items i on i.id = ii.item_id where ii.import_id = x.id)) order by x.created_at desc)
    from content_imports x where x.scope = p_scope and x.campaign_id is not distinct from p_campaign), '[]'::jsonb);
end $$;

-- Which characters use this entry (and which version)? Managers only.
create or replace function public.content_usage(p_item uuid) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare i content_items;
begin
  perform public.hs_uid();
  select * into i from content_items where id = p_item;
  if i.id is null then raise exception 'Entry not found.'; end if;
  perform public.hsi_check_scope('manage', i.scope, i.campaign_id);
  return coalesce((select jsonb_agg(jsonb_build_object('characterId', c.id, 'name', c.name, 'owner', public.hsi_name(c.owner_id), 'version', cc.version, 'role', cc.role) order by cc.version, c.name)
    from character_content cc join characters c on c.id = cc.character_id where cc.item_id = p_item), '[]'::jsonb);
end $$;

-- Confirm or widen an entry's ruleset without a new version (e.g. a migrated Table Library entry: "yes, 2024", or "also works with 2014")
create or replace function public.content_set_rules_info(p_item uuid, p_compatible text[], p_confirm boolean) returns jsonb language plpgsql security definer set search_path = public as $$
declare i content_items;
begin
  perform public.hs_uid();
  select * into i from content_items where id = p_item;
  if i.id is null then raise exception 'Entry not found.'; end if;
  perform public.hsi_check_scope('manage', i.scope, i.campaign_id);
  update content_items set compatible = coalesce((select array_agg(distinct x) from unnest(coalesce(p_compatible, '{}')) x where x in ('2014', '2024') and x <> i.rules), '{}'),
    rules_assumed = case when coalesce(p_confirm, false) then false else rules_assumed end, updated_at = now()
  where id = p_item returning * into i;
  perform public.hsi_content_bump(i.scope_key);
  return public.hsi_item_json(i);
end $$;

create or replace function public.campaign_set_rulesets(p_campaign uuid, p_rulesets text[], p_allow_mixed boolean) returns jsonb language plpgsql security definer set search_path = public as $$
declare rs text[];
begin
  perform public.hs_uid();
  if not public.hs_is_dm(p_campaign) then raise exception 'Only the DM can do that.'; end if;
  select coalesce(array_agg(distinct x order by x), '{}') into rs from unnest(coalesce(p_rulesets, '{}')) x where x in ('2014', '2024');
  if cardinality(rs) = 0 then raise exception 'Pick at least one ruleset.'; end if;
  if coalesce(p_allow_mixed, false) and cardinality(rs) < 2 then raise exception 'Mixing needs both rulesets switched on.'; end if;
  update campaigns set rulesets = rs, allow_mixed = coalesce(p_allow_mixed, false) and cardinality(rs) = 2 where id = p_campaign;
  return public.campaign_detail(p_campaign);
end $$;

-- Keep a character's relational content usage and progression history in step with its saved data.
--   data.content = { "<itemId>": { "v": 3, "role": "class" }, … }
--   data.history = [ { "seq": 1, "kind": "level", "level": 3, … }, … ]   (append-only on the server)
create or replace function public.hsi_sync_character_content(p_char uuid, p_data jsonb) returns void language plpgsql as $$
declare rs text := p_data->>'ruleset'; mx int;
begin
  update characters set ruleset = case when rs in ('2014', '2024', 'mixed') then rs else null end,
                        ruleset_review = coalesce((p_data->>'rulesetReview')::boolean, false) where id = p_char;
  if jsonb_typeof(p_data->'content') = 'object' then
    -- only pins that point at a real version count; anything else is dropped
    with pins as (
      select k::uuid as item_id, (p_data->'content'->k->>'v')::int as version, coalesce(p_data->'content'->k->>'role', '') as role
      from jsonb_object_keys(p_data->'content') k
      where k ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' and (p_data->'content'->k->>'v') ~ '^[0-9]+$'
        and exists (select 1 from content_versions v where v.item_id = k::uuid and v.version = (p_data->'content'->k->>'v')::int)),
    gone as (delete from character_content cc where cc.character_id = p_char and not exists (select 1 from pins x where x.item_id = cc.item_id))
    insert into character_content (character_id, item_id, version, role)
    select p_char, item_id, version, role from pins
    on conflict (character_id, item_id) do update set version = excluded.version, role = excluded.role, updated_at = now()
      where character_content.version <> excluded.version or character_content.role <> excluded.role;
  end if;
  if jsonb_typeof(p_data->'history') = 'array' then
    select coalesce(max(seq), 0) into mx from character_progression where character_id = p_char;
    insert into character_progression (character_id, seq, kind, level, event)
    select p_char, (h->>'seq')::int, left(coalesce(h->>'kind', 'event'), 30), public.hsi_int(h->>'level'), h
    from jsonb_array_elements(p_data->'history') h
    where (h->>'seq') ~ '^[0-9]+$' and (h->>'seq')::int > mx and pg_column_size(h) < 20000
    on conflict do nothing;
  end if;
end $$;

create or replace function public.character_history(p_id uuid) returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  perform public.hs_uid();
  if not exists (select 1 from characters c where c.id = p_id and (c.owner_id = auth.uid() or public.hs_is_admin()
      or exists (select 1 from campaign_members m join campaigns k on k.id = m.campaign_id where m.character_id = c.id and k.dm_id = auth.uid()))) then
    raise exception 'Character not found.';
  end if;
  return coalesce((select jsonb_agg(p.event || jsonb_build_object('seq', p.seq, 'savedAt', extract(epoch from p.at)::bigint) order by p.seq)
    from character_progression p where p.character_id = p_id), '[]'::jsonb);
end $$;

-- ---------------------------------------------------------------------
-- Migration: the Table Library moves into the Rules Library (campaign scope).
-- Entries keep their ids (so characters built with them keep working); the old table stays as a backup.
-- Safe to run again: entries already moved are left alone.
-- ---------------------------------------------------------------------
do $$
declare r record; sid uuid;
begin
  for r in select distinct campaign_id from campaign_library loop
    insert into content_sources (scope, campaign_id, key, name, kind, rules, attribution)
    values ('campaign', r.campaign_id, 'table-library', 'Table Library', 'hand-made', '2024', 'Made by this campaign''s DM')
    on conflict (scope_key, key) do nothing;
  end loop;
  insert into content_items (id, scope, campaign_id, kind, key, parent_key, rules, rules_assumed, source_id, name, current_version, created_at, updated_at)
  select l.id, 'campaign', l.campaign_id, case when l.kind in ('feature', 'spell', 'weapon') then 'extra' else l.kind end, 'lib-' || l.id,
         case when l.kind = 'subclass' then coalesce(l.data->>'parent', '') else '' end, '2024', true,
         (select s.id from content_sources s where s.scope = 'campaign' and s.campaign_id = l.campaign_id and s.key = 'table-library'),
         l.name, 1, l.created_at, l.updated_at
  from campaign_library l
  on conflict do nothing;
  insert into content_versions (item_id, version, data, hash, note, created_at)
  select l.id, 1, d, md5(d::text), 'Moved from the Table Library', l.updated_at
  from campaign_library l
  cross join lateral (select jsonb_build_object('_editor', l.data || jsonb_build_object('type', l.kind, 'name', l.name, 'source', l.grp)) as d) x
  where exists (select 1 from content_items i where i.id = l.id)
  on conflict do nothing;
  insert into content_revisions (scope_key, rev) select distinct 'campaign:' || campaign_id::text, 1 from campaign_library on conflict do nothing;
end $$;

-- ---------------------------------------------------------------------
-- Function permissions: app-facing RPCs and policy helpers for signed-in
-- users only; internal hsi_* helpers for nobody but the owner.
-- ---------------------------------------------------------------------
do $$
declare r record;
begin
  for r in select p.oid::regprocedure as sig, p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'public' and (p.proname like 'hs\_%' or p.proname like 'hsi\_%' or p.proname = any (array[
             'me','update_profile','admin_list_users','admin_set_role','my_characters','save_character','set_character_hp',
             'delete_character','spend_inspiration','rest_inspiration','campaign_detail','my_campaigns','create_campaign',
             'update_campaign','delete_campaign','regenerate_invite','add_player_by_email','join_campaign',
             'choose_campaign_character','remove_member','campaign_character','grant_inspiration','dm_adjust_hp',
             'pending_events','mark_events_seen','encounter_state','encounter_op','library_list','library_save','library_delete','rally_start','rally_state','rally_tap','rally_finish',
             'content_manifest','content_fetch','content_import_preview','content_import_commit','content_import_rollback','content_set_enabled',
             'content_set_current','content_save_item','content_item_detail','content_imports_list','content_usage','campaign_set_rulesets','character_history',
             'content_set_rules_info']))
  loop
    execute format('revoke all on function %s from public, anon', r.sig);
    if r.proname like 'hsi\_%' then
      execute format('revoke all on function %s from authenticated', r.sig);
    else
      execute format('grant execute on function %s to authenticated', r.sig);
    end if;
  end loop;
end $$;

-- ---------------------------------------------------------------------
-- Realtime: stream changes to signed-in clients (row-level security applies)
-- ---------------------------------------------------------------------
do $$
declare t text;
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    foreach t in array array['characters', 'campaigns', 'campaign_members', 'encounters', 'campaign_events', 'campaign_library', 'campaign_rallies'] loop
      if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t) then
        execute format('alter publication supabase_realtime add table public.%I', t);
      end if;
    end loop;
  end if;
end $$;
