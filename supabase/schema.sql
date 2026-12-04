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
    'members', coalesce((select jsonb_agg(jsonb_build_object(
        'userId', m.user_id, 'name', p.display_name, 'joinedAt', m.joined_at, 'isMe', m.user_id = u,
        'character', case
          when ch.id is null then null
          when dm or m.user_id = u then jsonb_build_object('id', ch.id, 'name', ch.name, 'stats', ch.stats,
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
      'dmName', public.hsi_name(c.dm_id),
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
declare u uuid := public.hs_uid();
begin
  if not public.hs_is_member(p_campaign) then raise exception 'You''re not in this campaign.'; end if;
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
             'pending_events','mark_events_seen','encounter_state','encounter_op']))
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
    foreach t in array array['characters', 'campaigns', 'campaign_members', 'encounters', 'campaign_events'] loop
      if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t) then
        execute format('alter publication supabase_realtime add table public.%I', t);
      end if;
    end loop;
  end if;
end $$;
