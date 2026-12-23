-- FamilyTree on Supabase: private family trees, one per signed-in person.
-- Everyone signs in with Google. Each tree is private to its owner: row-level
-- security keeps every row to the account that made it, and the rules for linking
-- relatives run in database functions, so the browser can't get round them.

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------- people who signed up
create table public.profiles (
  id uuid primary key references auth.users on delete cascade,
  display_name text not null default '',
  created_at timestamptz not null default now()
);

-- Accounts that see the app-wide counts (sign-ups, invites, feedback).
-- Filled by hand in the SQL editor; nobody can read or change it from the app.
create table public.admin_emails (email text primary key);

create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id, display_name)
  values (new.id, left(coalesce(new.raw_user_meta_data->>'full_name', new.raw_user_meta_data->>'name',
                                split_part(coalesce(new.email, ''), '@', 1)), 120))
  on conflict (id) do nothing;
  return new;
end $$;

create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- True for a signed-in account whose confirmed email is on admin_emails.
create or replace function public.ft_is_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from auth.users u join public.admin_emails a on lower(a.email) = lower(u.email)
    where u.id = auth.uid() and u.email_confirmed_at is not null);
$$;

-- ---------------------------------------------------------------- the trees
create table public.persons (
  id text primary key default replace(gen_random_uuid()::text, '-', ''),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 120),
  birth_year int check (birth_year between 1000 and 2200),
  birth_approx boolean not null default false,
  deceased boolean not null default false,
  death_year int check (death_year between 1000 and 2200),
  death_approx boolean not null default false,
  clan text check (char_length(clan) <= 120),
  place text check (char_length(place) <= 120),
  notes text check (char_length(notes) <= 2000),
  death_notes text check (char_length(death_notes) <= 2000),
  is_self boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint persons_death_after_birth check (death_year is null or birth_year is null or death_year >= birth_year),
  constraint persons_death_only_if_deceased check (deceased or (death_year is null and death_notes is null and not death_approx)),
  constraint persons_id_user unique (id, user_id)
);
create unique index persons_one_self on public.persons (user_id) where is_self;
create index persons_user on public.persons (user_id, created_at);

-- PARENT: person_a is the parent of person_b. SPOUSE and SIBLING are stored once per
-- pair, with the two ids in sorted order. Both ends must be in the same person's tree.
create table public.relationships (
  id text primary key default replace(gen_random_uuid()::text, '-', ''),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  type text not null check (type in ('PARENT', 'SIBLING', 'SPOUSE')),
  person_a_id text not null,
  person_b_id text not null,
  created_at timestamptz not null default now(),
  foreign key (person_a_id, user_id) references public.persons (id, user_id) on delete cascade,
  foreign key (person_b_id, user_id) references public.persons (id, user_id) on delete cascade,
  check (person_a_id <> person_b_id),
  check (type = 'PARENT' or person_a_id < person_b_id),
  unique (user_id, type, person_a_id, person_b_id)
);
create index relationships_b on public.relationships (person_b_id);

create or replace function public.ft_touch() returns trigger language plpgsql set search_path = '' as $$
begin new.updated_at := now(); return new; end $$;
create trigger persons_touch before update on public.persons for each row execute function public.ft_touch();

alter table public.profiles enable row level security;
alter table public.admin_emails enable row level security;
alter table public.persons enable row level security;
alter table public.relationships enable row level security;

create policy "own profile" on public.profiles for select to authenticated using (id = (select auth.uid()));
create policy "own people" on public.persons for select to authenticated using (user_id = (select auth.uid()));
create policy "add own people" on public.persons for insert to authenticated with check (user_id = (select auth.uid()));
create policy "edit own people" on public.persons for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
-- Your own profile goes only with the whole tree (delete_my_tree).
create policy "remove own relatives" on public.persons for delete to authenticated
  using (user_id = (select auth.uid()) and not is_self);
create policy "own links" on public.relationships for select to authenticated using (user_id = (select auth.uid()));
create policy "unlink own" on public.relationships for delete to authenticated using (user_id = (select auth.uid()));

revoke all on public.profiles, public.admin_emails, public.persons, public.relationships from anon, authenticated;
grant select on public.profiles to authenticated;
grant select, delete on public.persons, public.relationships to authenticated;
grant insert (name, birth_year, birth_approx, deceased, death_year, death_approx, clan, place, notes, death_notes, is_self)
  on public.persons to authenticated;
grant update (name, birth_year, birth_approx, deceased, death_year, death_approx, clan, place, notes, death_notes)
  on public.persons to authenticated;

-- ---------------------------------------------------------------- linking relatives
create or replace function public.ft_link(uid uuid, t text, a text, b text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if a = b then return; end if;
  if t <> 'PARENT' and a > b then select b, a into a, b; end if;
  insert into public.relationships (user_id, type, person_a_id, person_b_id) values (uid, t, a, b)
  on conflict (user_id, type, person_a_id, person_b_id) do nothing;
end $$;

-- Is a an ancestor of b (or b itself)?
create or replace function public.ft_is_ancestor(uid uuid, a text, b text) returns boolean
language sql stable security definer set search_path = '' as $$
  with recursive up(id) as (
    select b
    union
    select r.person_a_id from public.relationships r join up on r.person_b_id = up.id
    where r.type = 'PARENT' and r.user_id = uid)
  select exists (select 1 from up where id = a);
$$;

create or replace function public.ft_parents(uid uuid, p text) returns text[]
language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(person_a_id), '{}') from public.relationships
  where user_id = uid and type = 'PARENT' and person_b_id = p;
$$;

create or replace function public.ft_mine(uid uuid, p text) returns text
language plpgsql stable security definer set search_path = '' as $$
begin
  if p is null or not exists (select 1 from public.persons where id = p and user_id = uid) then
    raise exception 'That person is not in your tree.';
  end if;
  return p;
end $$;

-- Adds someone new (p_new: name, birth_year, ... as JSON) or links someone already in
-- the tree (p_existing) to p_anchor as their parent, child, partner or sibling.
create or replace function public.add_relative(
  p_anchor text, p_relation text, p_existing text default null, p_new jsonb default null,
  p_co_parents text[] default null, p_partner_of text default null, p_share_parents boolean default null)
returns text language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := auth.uid();
  other text;
  pars text[];
  n int;
  co text;
  p text;
begin
  if uid is null then raise exception 'Please sign in first.'; end if;
  if p_relation is null or p_relation not in ('PARENT', 'CHILD', 'SPOUSE', 'SIBLING') then
    raise exception 'Choose how they are related.';
  end if;
  if (p_existing is null) = (p_new is null) then
    raise exception 'Choose someone new or someone already in the tree.';
  end if;
  perform public.ft_mine(uid, p_anchor);

  if p_existing is not null then
    other := public.ft_mine(uid, p_existing);
    if other = p_anchor then raise exception 'A person can''t be linked to themselves.'; end if;
    if p_relation = 'PARENT' and public.ft_is_ancestor(uid, p_anchor, other) then
      raise exception 'They are already a descendant, so they can''t be a parent too.';
    end if;
    if p_relation = 'CHILD' and public.ft_is_ancestor(uid, other, p_anchor) then
      raise exception 'They are already an ancestor, so they can''t be a child too.';
    end if;
  else
    insert into public.persons (user_id, name, birth_year, birth_approx, deceased, death_year, death_approx,
                                clan, place, notes, death_notes)
    select uid, btrim(j.name), j.birth_year, coalesce(j.birth_approx, false), coalesce(j.deceased, false),
           case when j.deceased then j.death_year end,
           coalesce(j.deceased and j.death_approx, false),
           nullif(btrim(j.clan), ''), nullif(btrim(j.place), ''), nullif(btrim(j.notes), ''),
           case when j.deceased then nullif(btrim(j.death_notes), '') end
    from jsonb_to_record(p_new) as j(name text, birth_year int, birth_approx boolean, deceased boolean,
         death_year int, death_approx boolean, clan text, place text, notes text, death_notes text)
    returning id into other;
  end if;

  if p_relation = 'PARENT' then
    pars := public.ft_parents(uid, p_anchor);
    if cardinality(pars) >= 2 and not other = any (pars) then
      raise exception 'This person already has two parents. Unlink one first if this is a correction.';
    end if;
    perform public.ft_link(uid, 'PARENT', other, p_anchor);
    if p_partner_of is not null then
      perform public.ft_link(uid, 'SPOUSE', public.ft_mine(uid, p_partner_of), other);
    end if;
  elsif p_relation = 'CHILD' then
    pars := public.ft_parents(uid, other);
    if cardinality(pars) >= 2 and not p_anchor = any (pars) then
      raise exception 'They already have two parents.';
    end if;
    perform public.ft_link(uid, 'PARENT', p_anchor, other);
    n := (select count(distinct x) from unnest(pars || p_anchor) x);
    foreach co in array coalesce(p_co_parents, '{}') loop
      exit when n >= 2;
      perform public.ft_link(uid, 'PARENT', public.ft_mine(uid, co), other);
      n := n + 1;
    end loop;
  elsif p_relation = 'SPOUSE' then
    perform public.ft_link(uid, 'SPOUSE', p_anchor, other);
  else
    pars := public.ft_parents(uid, p_anchor);
    if coalesce(p_share_parents, false) and cardinality(pars) > 0 then
      foreach p in array pars loop
        if p <> other then perform public.ft_link(uid, 'PARENT', p, other); end if;
      end loop;
    else
      perform public.ft_link(uid, 'SIBLING', p_anchor, other);
    end if;
  end if;
  return other;
end $$;

create or replace function public.delete_my_tree(p_confirm text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'Please sign in first.'; end if;
  if p_confirm is distinct from 'DELETE' then raise exception 'Type DELETE to confirm.'; end if;
  delete from public.persons where user_id = auth.uid();
end $$;

-- ---------------------------------------------------------------- invites and feedback
create table public.invite_codes (
  user_id uuid primary key references auth.users on delete cascade,
  code text not null unique check (code ~ '^[a-z0-9]{6,16}$'),
  created_at timestamptz not null default now()
);
create table public.referrals (
  invited_user_id uuid primary key references auth.users on delete cascade,
  inviter_user_id uuid not null references auth.users on delete cascade,
  created_at timestamptz not null default now()
);
create table public.feedback (
  id bigint generated always as identity primary key,
  user_id uuid references auth.users on delete set null,
  message text not null check (char_length(message) between 3 and 2000),
  created_at timestamptz not null default now()
);
alter table public.invite_codes enable row level security;
alter table public.referrals enable row level security;
alter table public.feedback enable row level security;
revoke all on public.invite_codes, public.referrals, public.feedback from anon, authenticated;

-- App-wide counts, for admins only (null for everyone else).
create or replace function public.owner_stats() returns jsonb
language sql stable security definer set search_path = '' as $$
  select case when public.ft_is_admin() then jsonb_build_object(
    'signups', (select count(*) from auth.users),
    'referrals', (select count(*) from public.referrals),
    'feedback', (select count(*) from public.feedback)) end;
$$;

-- The signed-in person's invite code (made the first time) and how many joined through it.
create or replace function public.my_invite() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := auth.uid();
  c text;
  alphabet text := 'abcdefghjkmnpqrstuvwxyz23456789';
begin
  if uid is null then raise exception 'Please sign in first.'; end if;
  select code into c from public.invite_codes where user_id = uid;
  while c is null loop
    c := (select string_agg(substr(alphabet, 1 + (get_byte(b, i) % length(alphabet)), 1), '')
          from (select extensions.gen_random_bytes(8) b) r, generate_series(0, 7) i);
    begin
      insert into public.invite_codes (user_id, code) values (uid, c);
    exception when unique_violation then
      select code into c from public.invite_codes where user_id = uid;
    end;
  end loop;
  return jsonb_build_object('code', c,
    'joined', (select count(*) from public.referrals where inviter_user_id = uid),
    'owner', public.owner_stats());
end $$;

-- First name of whoever owns an invite code, for the welcome page. Open to visitors.
create or replace function public.invite_lookup(p_code text) returns text
language sql stable security definer set search_path = '' as $$
  select nullif(left(split_part(btrim(p.display_name), ' ', 1), 40), '')
  from public.invite_codes i join public.profiles p on p.id = i.user_id
  where i.code = lower(btrim(p_code));
$$;

-- Records once that a new account (under 7 days old) joined through someone's link.
create or replace function public.claim_invite(p_code text) returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := auth.uid();
  inviter uuid;
  made timestamptz;
begin
  if uid is null then return false; end if;
  select created_at into made from auth.users where id = uid;
  if made is null or made < now() - interval '7 days' then return false; end if;
  select user_id into inviter from public.invite_codes where code = lower(btrim(p_code));
  if inviter is null or inviter = uid then return false; end if;
  insert into public.referrals (invited_user_id, inviter_user_id) values (uid, inviter)
  on conflict (invited_user_id) do nothing;
  return found;
end $$;

create or replace function public.send_feedback(p_message text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'Please sign in first.'; end if;
  if (select count(*) from public.feedback
      where user_id = auth.uid() and created_at > now() - interval '1 hour') >= 5 then
    raise exception 'Thank you! You''ve sent a lot this hour. Please try again later.';
  end if;
  insert into public.feedback (user_id, message) values (auth.uid(), btrim(p_message));
end $$;

-- ---------------------------------------------------------------- trees moved from Floot
-- Trees from the old Floot app wait here under their owner's email, and move into
-- that person's account the first time they sign in with the same (confirmed) email.
create table public.legacy_persons (
  id text primary key,
  email text not null,
  name text not null, birth_year int, birth_approx boolean not null default false,
  deceased boolean not null default false, death_year int, death_approx boolean not null default false,
  clan text, place text, notes text, death_notes text, is_self boolean not null default false,
  created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create table public.legacy_relationships (
  id text primary key, email text not null,
  type text not null, person_a_id text not null, person_b_id text not null,
  created_at timestamptz not null default now()
);
alter table public.legacy_persons enable row level security;
alter table public.legacy_relationships enable row level security;
revoke all on public.legacy_persons, public.legacy_relationships from anon, authenticated;

-- Moves any waiting tree into the signed-in account, if that account has no tree yet.
create or replace function public.claim_legacy_tree() returns int
language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := auth.uid();
  em text;
  n int;
begin
  if uid is null then return 0; end if;
  select lower(email) into em from auth.users where id = uid and email_confirmed_at is not null;
  if em is null or exists (select 1 from public.persons where user_id = uid) then return 0; end if;
  insert into public.persons (id, user_id, name, birth_year, birth_approx, deceased, death_year, death_approx,
                              clan, place, notes, death_notes, is_self, created_at, updated_at)
  select id, uid, name, birth_year, birth_approx, deceased, death_year, death_approx,
         clan, place, notes, death_notes, is_self, created_at, updated_at
  from public.legacy_persons where lower(email) = em;
  get diagnostics n = row_count;
  insert into public.relationships (id, user_id, type, person_a_id, person_b_id, created_at)
  select id, uid, type, person_a_id, person_b_id, created_at
  from public.legacy_relationships where lower(email) = em
  on conflict do nothing;
  delete from public.legacy_relationships where lower(email) = em;
  delete from public.legacy_persons where lower(email) = em;
  return n;
end $$;

-- ---------------------------------------------------------------- who may call what
revoke execute on all functions in schema public from public, anon, authenticated;
grant execute on function public.add_relative(text, text, text, jsonb, text[], text, boolean),
  public.delete_my_tree(text), public.my_invite(), public.owner_stats(), public.claim_invite(text),
  public.send_feedback(text), public.claim_legacy_tree() to authenticated;
grant execute on function public.invite_lookup(text) to anon, authenticated;
