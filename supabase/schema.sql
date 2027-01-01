-- =====================================================================
-- Primetime – Datenbank-Einrichtung für Supabase
-- Einmal komplett im Supabase SQL Editor ausführen ("Run").
-- Jede Person sieht nur Kalender, in denen sie Mitglied ist.
-- =====================================================================

-- ---------- Tabellen ----------
create table if not exists public.profiles (
  id          uuid primary key references auth.users on delete cascade,
  name        text not null default '' check (char_length(name) <= 40),
  color       text not null default '#2a9d8f' check (color ~ '^#[0-9a-fA-F]{6}$'),
  bl          text not null default '' check (char_length(bl) <= 2),
  created_at  timestamptz not null default now()
);

create table if not exists public.calendars (
  id          uuid primary key default gen_random_uuid(),
  name        text not null check (char_length(name) between 1 and 60),
  color       text not null default '#2a9d8f' check (color ~ '^#[0-9a-fA-F]{6}$'),
  created_by  uuid references auth.users on delete set null default auth.uid(),
  created_at  timestamptz not null default now()
);

create table if not exists public.members (
  calendar_id uuid not null references public.calendars on delete cascade,
  user_id     uuid not null references auth.users on delete cascade,
  role        text not null default 'member' check (role in ('admin','member','viewer')),
  joined_at   timestamptz not null default now(),
  primary key (calendar_id, user_id)
);

create table if not exists public.invites (
  id          uuid primary key default gen_random_uuid(),
  calendar_id uuid not null references public.calendars on delete cascade,
  role        text not null default 'member' check (role in ('admin','member','viewer')),
  token       text not null unique default replace(gen_random_uuid()::text,'-','') || replace(gen_random_uuid()::text,'-',''),
  created_by  uuid references auth.users on delete set null default auth.uid(),
  created_at  timestamptz not null default now(),
  expires_at  timestamptz not null default now() + interval '14 days',
  uses        int not null default 0
);

create table if not exists public.events (
  id          uuid primary key default gen_random_uuid(),
  calendar_id uuid not null references public.calendars on delete cascade,
  title       text not null check (char_length(title) between 1 and 200),
  start_date  date not null,
  end_date    date,
  all_day     boolean not null default false,
  start_time  text not null default '' check (start_time ~ '^([0-2][0-9]:[0-5][0-9])?$'),
  end_time    text not null default '' check (end_time ~ '^([0-2][0-9]:[0-5][0-9])?$'),
  location    text not null default '' check (char_length(location) <= 200),
  address     text not null default '' check (char_length(address) <= 300),
  description text not null default '' check (char_length(description) <= 5000),
  color       text not null default '' check (color ~ '^(#[0-9a-fA-F]{6})?$'),
  people      uuid[] not null default '{}',
  rec         text not null default 'none' check (rec in ('none','daily','weekly','monthly','yearly')),
  until       date,
  exdates     date[] not null default '{}',
  remind      text not null default '' check (remind in ('','0','10','30','60','120','1440','2880','10080')),
  photos      text[] not null default '{}',
  created_by  uuid references auth.users on delete set null default auth.uid(),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index if not exists events_cal_idx on public.events (calendar_id, start_date);

create table if not exists public.comments (
  id          uuid primary key default gen_random_uuid(),
  event_id    uuid not null references public.events on delete cascade,
  user_id     uuid references auth.users on delete set null default auth.uid(),
  body        text not null check (char_length(body) between 1 and 2000),
  created_at  timestamptz not null default now()
);
create index if not exists comments_ev_idx on public.comments (event_id);

create table if not exists public.notes (
  id          uuid primary key default gen_random_uuid(),
  calendar_id uuid not null references public.calendars on delete cascade,
  event_id    uuid references public.events on delete set null,
  title       text not null default 'Notiz' check (char_length(title) <= 200),
  body        text not null default '' check (char_length(body) <= 10000),
  user_id     uuid references auth.users on delete set null default auth.uid(),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create table if not exists public.lists (
  id          uuid primary key default gen_random_uuid(),
  calendar_id uuid not null references public.calendars on delete cascade,
  name        text not null check (char_length(name) between 1 and 80),
  created_at  timestamptz not null default now()
);

create table if not exists public.list_items (
  id          uuid primary key default gen_random_uuid(),
  list_id     uuid not null references public.lists on delete cascade,
  text        text not null check (char_length(text) between 1 and 300),
  done        boolean not null default false,
  created_at  timestamptz not null default now()
);

create table if not exists public.polls (
  id          uuid primary key default gen_random_uuid(),
  calendar_id uuid not null references public.calendars on delete cascade,
  title       text not null check (char_length(title) between 1 and 200),
  start_time  text not null default '' check (start_time ~ '^([0-2][0-9]:[0-5][0-9])?$'),
  closed      boolean not null default false,
  created_by  uuid references auth.users on delete set null default auth.uid(),
  created_at  timestamptz not null default now()
);

create table if not exists public.poll_options (
  id          uuid primary key default gen_random_uuid(),
  poll_id     uuid not null references public.polls on delete cascade,
  day         date not null
);

create table if not exists public.poll_votes (
  option_id   uuid not null references public.poll_options on delete cascade,
  user_id     uuid not null references auth.users on delete cascade default auth.uid(),
  primary key (option_id, user_id)
);

create table if not exists public.activity (
  id          bigint generated always as identity primary key,
  calendar_id uuid not null references public.calendars on delete cascade,
  user_id     uuid references auth.users on delete set null default auth.uid(),
  text        text not null check (char_length(text) <= 300),
  created_at  timestamptz not null default now()
);
create index if not exists activity_cal_idx on public.activity (calendar_id, created_at desc);

-- ---------- Hilfsfunktionen für Rechte ----------
create or replace function public.my_role(cal uuid) returns text
language sql stable security definer set search_path = '' as $$
  select role from public.members where calendar_id = cal and user_id = auth.uid()
$$;
create or replace function public.is_member(cal uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.members where calendar_id = cal and user_id = auth.uid())
$$;
create or replace function public.can_write(cal uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.members where calendar_id = cal and user_id = auth.uid() and role in ('admin','member'))
$$;
create or replace function public.is_admin(cal uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.members where calendar_id = cal and user_id = auth.uid() and role = 'admin')
$$;
-- Wer den Kalender angelegt hat und dort noch Admin ist, ist besonders geschützt.
-- Ist diese Person nicht mehr dabei, gibt es keinen Schutz (null), damit der Kalender verwaltbar bleibt.
create or replace function public.calendar_owner(cal uuid) returns uuid
language sql stable security definer set search_path = '' as $$
  select c.created_by from public.calendars c
  join public.members m on m.calendar_id = c.id and m.user_id = c.created_by and m.role = 'admin'
  where c.id = cal
$$;
create or replace function public.shares_calendar(other uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select other = auth.uid() or exists (
    select 1 from public.members a join public.members b on a.calendar_id = b.calendar_id
    where a.user_id = auth.uid() and b.user_id = other)
$$;
create or replace function public.event_cal(ev uuid) returns uuid
language sql stable security definer set search_path = '' as $$
  select calendar_id from public.events where id = ev
$$;
create or replace function public.list_cal(l uuid) returns uuid
language sql stable security definer set search_path = '' as $$
  select calendar_id from public.lists where id = l
$$;
create or replace function public.poll_cal(p uuid) returns uuid
language sql stable security definer set search_path = '' as $$
  select calendar_id from public.polls where id = p
$$;
create or replace function public.option_cal(o uuid) returns uuid
language sql stable security definer set search_path = '' as $$
  select p.calendar_id from public.poll_options o2 join public.polls p on p.id = o2.poll_id where o2.id = o
$$;

-- ---------- Automatik ----------
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id, name, color)
  values (new.id, left(split_part(coalesce(new.email,''), '@', 1), 40),
          (array['#ff6b57','#2f9bff','#22a06b','#f5a524','#a259ff','#ff4d9a','#14b8c4'])[1 + floor(random()*7)::int])
  on conflict (id) do nothing;
  return new;
end $$;
drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

create or replace function public.touch_updated_at() returns trigger
language plpgsql as $$ begin new.updated_at = now(); return new; end $$;
drop trigger if exists events_touch on public.events;
create trigger events_touch before update on public.events for each row execute function public.touch_updated_at();
drop trigger if exists notes_touch on public.notes;
create trigger notes_touch before update on public.notes for each row execute function public.touch_updated_at();

-- Kalender anlegen (die anlegende Person wird Admin)
create or replace function public.create_calendar(p_name text, p_color text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare cid uuid;
begin
  if auth.uid() is null then raise exception 'Nicht angemeldet'; end if;
  insert into public.calendars (name, color, created_by) values (p_name, p_color, auth.uid()) returning id into cid;
  insert into public.members (calendar_id, user_id, role) values (cid, auth.uid(), 'admin');
  return cid;
end $$;

-- Einladungslink: Infos vorab anzeigen
create or replace function public.invite_info(p_token text) returns table (calendar_name text, inviter text, valid boolean)
language sql stable security definer set search_path = '' as $$
  select c.name, coalesce(p.name, ''), i.expires_at > now()
  from public.invites i join public.calendars c on c.id = i.calendar_id
  left join public.profiles p on p.id = i.created_by
  where i.token = p_token
$$;

-- Einladungslink annehmen
create or replace function public.accept_invite(p_token text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare inv public.invites%rowtype;
begin
  if auth.uid() is null then raise exception 'Nicht angemeldet'; end if;
  select * into inv from public.invites where token = p_token and expires_at > now();
  if not found then raise exception 'Einladung ungültig oder abgelaufen'; end if;
  if not exists (select 1 from public.members where calendar_id = inv.calendar_id and user_id = auth.uid()) then
    insert into public.members (calendar_id, user_id, role) values (inv.calendar_id, auth.uid(), inv.role);
    update public.invites set uses = uses + 1 where id = inv.id;
    insert into public.activity (calendar_id, user_id, text) values (inv.calendar_id, auth.uid(), 'ist dem Kalender beigetreten');
  end if;
  return inv.calendar_id;
end $$;

-- Mitglied verlassen lassen, aber nie den letzten Admin entfernen; den Ersteller darf niemand anders ändern oder entfernen
create or replace function public.protect_last_admin() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is not null and old.user_id <> auth.uid() and old.user_id = public.calendar_owner(old.calendar_id) then
    raise exception 'Wer den Kalender angelegt hat, kann nicht entfernt oder herabgestuft werden';
  end if;
  if old.role = 'admin' and (tg_op = 'DELETE' or new.role <> 'admin')
     and exists (select 1 from public.calendars where id = old.calendar_id)
     and not exists (select 1 from public.members where calendar_id = old.calendar_id and role = 'admin' and user_id <> old.user_id) then
    raise exception 'Ein Kalender braucht mindestens einen Admin';
  end if;
  return coalesce(new, old);
end $$;
drop trigger if exists members_last_admin on public.members;
create trigger members_last_admin before update or delete on public.members
  for each row execute function public.protect_last_admin();

-- Wer einen Kalender angelegt hat, lässt sich in der App nicht nachträglich ändern
create or replace function public.keep_creator() returns trigger
language plpgsql set search_path = '' as $$
begin
  if auth.uid() is not null then new.created_by = old.created_by; end if;
  return new;
end $$;
drop trigger if exists calendars_keep_creator on public.calendars;
create trigger calendars_keep_creator before update on public.calendars
  for each row execute function public.keep_creator();

-- ---------- Zugriffsregeln (Row Level Security) ----------
alter table public.profiles     enable row level security;
alter table public.calendars    enable row level security;
alter table public.members      enable row level security;
alter table public.invites      enable row level security;
alter table public.events       enable row level security;
alter table public.comments     enable row level security;
alter table public.notes        enable row level security;
alter table public.lists        enable row level security;
alter table public.list_items   enable row level security;
alter table public.polls        enable row level security;
alter table public.poll_options enable row level security;
alter table public.poll_votes   enable row level security;
alter table public.activity     enable row level security;

drop policy if exists p_sel on public.profiles;
create policy p_sel on public.profiles for select to authenticated using (public.shares_calendar(id));
drop policy if exists p_upd on public.profiles;
create policy p_upd on public.profiles for update to authenticated using (id = auth.uid()) with check (id = auth.uid());

drop policy if exists c_sel on public.calendars;
create policy c_sel on public.calendars for select to authenticated using (public.is_member(id));
drop policy if exists c_upd on public.calendars;
create policy c_upd on public.calendars for update to authenticated using (public.is_admin(id)) with check (public.is_admin(id));
drop policy if exists c_del on public.calendars;
create policy c_del on public.calendars for delete to authenticated
  using (public.is_admin(id) and coalesce(public.calendar_owner(id), auth.uid()) = auth.uid());

drop policy if exists m_sel on public.members;
create policy m_sel on public.members for select to authenticated using (public.is_member(calendar_id));
drop policy if exists m_upd on public.members;
create policy m_upd on public.members for update to authenticated
  using (public.is_admin(calendar_id) and user_id <> auth.uid()) with check (public.is_admin(calendar_id));
drop policy if exists m_del on public.members;
create policy m_del on public.members for delete to authenticated
  using (public.is_admin(calendar_id) or user_id = auth.uid());

drop policy if exists i_all on public.invites;
create policy i_all on public.invites for all to authenticated
  using (public.is_admin(calendar_id)) with check (public.is_admin(calendar_id));

drop policy if exists e_sel on public.events;
create policy e_sel on public.events for select to authenticated using (public.is_member(calendar_id));
drop policy if exists e_ins on public.events;
create policy e_ins on public.events for insert to authenticated with check (public.can_write(calendar_id));
drop policy if exists e_upd on public.events;
create policy e_upd on public.events for update to authenticated using (public.can_write(calendar_id)) with check (public.can_write(calendar_id));
drop policy if exists e_del on public.events;
create policy e_del on public.events for delete to authenticated using (public.can_write(calendar_id));

drop policy if exists co_sel on public.comments;
create policy co_sel on public.comments for select to authenticated using (public.is_member(public.event_cal(event_id)));
drop policy if exists co_ins on public.comments;
create policy co_ins on public.comments for insert to authenticated with check (user_id = auth.uid() and public.is_member(public.event_cal(event_id)));
drop policy if exists co_del on public.comments;
create policy co_del on public.comments for delete to authenticated using (user_id = auth.uid() or public.is_admin(public.event_cal(event_id)));

drop policy if exists n_sel on public.notes;
create policy n_sel on public.notes for select to authenticated using (public.is_member(calendar_id));
drop policy if exists n_ins on public.notes;
create policy n_ins on public.notes for insert to authenticated with check (public.can_write(calendar_id));
drop policy if exists n_upd on public.notes;
create policy n_upd on public.notes for update to authenticated using (public.can_write(calendar_id)) with check (public.can_write(calendar_id));
drop policy if exists n_del on public.notes;
create policy n_del on public.notes for delete to authenticated using (public.can_write(calendar_id));

drop policy if exists l_sel on public.lists;
create policy l_sel on public.lists for select to authenticated using (public.is_member(calendar_id));
drop policy if exists l_ins on public.lists;
create policy l_ins on public.lists for insert to authenticated with check (public.can_write(calendar_id));
drop policy if exists l_upd on public.lists;
create policy l_upd on public.lists for update to authenticated using (public.can_write(calendar_id)) with check (public.can_write(calendar_id));
drop policy if exists l_del on public.lists;
create policy l_del on public.lists for delete to authenticated using (public.can_write(calendar_id));

drop policy if exists li_sel on public.list_items;
create policy li_sel on public.list_items for select to authenticated using (public.is_member(public.list_cal(list_id)));
drop policy if exists li_ins on public.list_items;
create policy li_ins on public.list_items for insert to authenticated with check (public.can_write(public.list_cal(list_id)));
drop policy if exists li_upd on public.list_items;
create policy li_upd on public.list_items for update to authenticated using (public.can_write(public.list_cal(list_id))) with check (public.can_write(public.list_cal(list_id)));
drop policy if exists li_del on public.list_items;
create policy li_del on public.list_items for delete to authenticated using (public.can_write(public.list_cal(list_id)));

drop policy if exists po_sel on public.polls;
create policy po_sel on public.polls for select to authenticated using (public.is_member(calendar_id));
drop policy if exists po_ins on public.polls;
create policy po_ins on public.polls for insert to authenticated with check (public.can_write(calendar_id) and created_by = auth.uid());
drop policy if exists po_upd on public.polls;
create policy po_upd on public.polls for update to authenticated
  using (public.is_admin(calendar_id) or (created_by = auth.uid() and public.can_write(calendar_id)))
  with check (public.can_write(calendar_id));
drop policy if exists po_del on public.polls;
create policy po_del on public.polls for delete to authenticated
  using (public.is_admin(calendar_id) or (created_by = auth.uid() and public.can_write(calendar_id)));

drop policy if exists op_sel on public.poll_options;
create policy op_sel on public.poll_options for select to authenticated using (public.is_member(public.poll_cal(poll_id)));
drop policy if exists op_ins on public.poll_options;
create policy op_ins on public.poll_options for insert to authenticated with check (public.can_write(public.poll_cal(poll_id)));

drop policy if exists v_sel on public.poll_votes;
create policy v_sel on public.poll_votes for select to authenticated using (public.is_member(public.option_cal(option_id)));
drop policy if exists v_ins on public.poll_votes;
create policy v_ins on public.poll_votes for insert to authenticated with check (user_id = auth.uid() and public.can_write(public.option_cal(option_id)));
drop policy if exists v_del on public.poll_votes;
create policy v_del on public.poll_votes for delete to authenticated using (user_id = auth.uid());

drop policy if exists a_sel on public.activity;
create policy a_sel on public.activity for select to authenticated using (public.is_member(calendar_id));
drop policy if exists a_ins on public.activity;
create policy a_ins on public.activity for insert to authenticated with check (user_id = auth.uid() and public.is_member(calendar_id));

-- ---------- Rechte für die App (nur angemeldete Personen) ----------
revoke all on all tables in schema public from anon;
grant select, insert, update, delete on all tables in schema public to authenticated;
grant usage, select on all sequences in schema public to authenticated;
revoke execute on all functions in schema public from public, anon;
grant execute on function public.create_calendar(text, text), public.invite_info(text), public.accept_invite(text),
  public.my_role(uuid), public.is_member(uuid), public.can_write(uuid), public.is_admin(uuid), public.calendar_owner(uuid), public.shares_calendar(uuid),
  public.event_cal(uuid), public.list_cal(uuid), public.poll_cal(uuid), public.option_cal(uuid) to authenticated;

-- ---------- Live-Aktualisierung ----------
do $$
declare t text;
begin
  foreach t in array array['calendars','members','events','comments','notes','lists','list_items','polls','poll_options','poll_votes','activity','profiles'] loop
    if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t) then
      execute format('alter publication supabase_realtime add table public.%I', t);
    end if;
  end loop;
end $$;

-- ---------- Fotos (privater Speicher, max. 3 MB pro Bild) ----------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('photos', 'photos', false, 3145728, array['image/jpeg','image/png','image/webp'])
on conflict (id) do nothing;

drop policy if exists "photos read" on storage.objects;
create policy "photos read" on storage.objects for select to authenticated
  using (bucket_id = 'photos' and public.is_member(((storage.foldername(name))[1])::uuid));
drop policy if exists "photos write" on storage.objects;
create policy "photos write" on storage.objects for insert to authenticated
  with check (bucket_id = 'photos' and public.can_write(((storage.foldername(name))[1])::uuid));
drop policy if exists "photos delete" on storage.objects;
create policy "photos delete" on storage.objects for delete to authenticated
  using (bucket_id = 'photos' and public.can_write(((storage.foldername(name))[1])::uuid));

-- =====================================================================
-- Version 2: Dokumente an Terminen, Speicherplatz, Push-Benachrichtigungen
-- (kann auch nachträglich auf eine bestehende Datenbank angewendet werden)
-- =====================================================================

-- ---------- Dokumente an Terminen ----------
alter table public.events add column if not exists docs jsonb not null default '[]'::jsonb;
alter table public.events drop constraint if exists events_docs_array;
alter table public.events add constraint events_docs_array check (jsonb_typeof(docs) = 'array' and jsonb_array_length(docs) <= 30);

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('docs', 'docs', false, 10485760, array[
  'application/pdf', 'text/plain', 'text/calendar',
  'application/msword', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-excel', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.ms-powerpoint', 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  'application/vnd.oasis.opendocument.text', 'application/vnd.oasis.opendocument.spreadsheet'])
on conflict (id) do update set file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "docs read" on storage.objects;
create policy "docs read" on storage.objects for select to authenticated
  using (bucket_id = 'docs' and public.is_member(((storage.foldername(name))[1])::uuid));
drop policy if exists "docs write" on storage.objects;
create policy "docs write" on storage.objects for insert to authenticated
  with check (bucket_id = 'docs' and public.can_write(((storage.foldername(name))[1])::uuid));
drop policy if exists "docs delete" on storage.objects;
create policy "docs delete" on storage.objects for delete to authenticated
  using (bucket_id = 'docs' and public.can_write(((storage.foldername(name))[1])::uuid));

-- Belegter Speicher (Fotos + Dokumente) für die Anzeige in den Einstellungen
create or replace function public.storage_used() returns bigint
language sql stable security definer set search_path = '' as $$
  select coalesce(sum((metadata->>'size')::bigint), 0)::bigint from storage.objects
$$;

-- ---------- Push-Benachrichtigungen ----------
-- Kalender, für die jemand keine Benachrichtigungen möchte
alter table public.profiles add column if not exists notify_off uuid[] not null default '{}';

-- Ein Eintrag pro Gerät, das Benachrichtigungen erlaubt hat
create table if not exists public.push_subs (
  endpoint    text primary key check (char_length(endpoint) <= 1000 and endpoint like 'https://%'),
  user_id     uuid not null references auth.users on delete cascade default auth.uid(),
  p256dh      text not null check (char_length(p256dh) <= 200),
  auth        text not null check (char_length(auth) <= 100),
  created_at  timestamptz not null default now()
);
alter table public.push_subs enable row level security;
drop policy if exists ps_sel on public.push_subs;
create policy ps_sel on public.push_subs for select to authenticated using (user_id = auth.uid());
drop policy if exists ps_del on public.push_subs;
create policy ps_del on public.push_subs for delete to authenticated using (user_id = auth.uid());
revoke all on public.push_subs from anon, authenticated;
grant select, delete on public.push_subs to authenticated;

-- Gerät anmelden (ersetzt einen alten Eintrag desselben Geräts, z. B. nach Personenwechsel)
create or replace function public.save_push(p_endpoint text, p_p256dh text, p_auth text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'Nicht angemeldet'; end if;
  delete from public.push_subs where endpoint = p_endpoint;
  insert into public.push_subs (endpoint, user_id, p256dh, auth) values (p_endpoint, auth.uid(), p_p256dh, p_auth);
end $$;

-- Bei neuen, geänderten und gelöschten Terminen die Server-Funktion "notify" anstoßen.
-- Adresse und Passwort der Funktion liegen verschlüsselt im Supabase Vault
-- (Namen: pt_notify_url, pt_hook_secret). Ohne diese Einträge passiert nichts.
create extension if not exists pg_net with schema extensions;

create or replace function public.notify_events() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  url text; sec text; rows jsonb; total int;
begin
  if actor is null then return null; end if;          -- z. B. Import durch den Betreiber: keine Benachrichtigung
  select decrypted_secret into url from vault.decrypted_secrets where name = 'pt_notify_url';
  select decrypted_secret into sec from vault.decrypted_secrets where name = 'pt_hook_secret';
  if url is null or sec is null then return null; end if;

  if tg_op = 'INSERT' then
    select count(*) into total from new_rows;
    select jsonb_agg(jsonb_build_object('n', to_jsonb(n) - 'description' - 'photos' - 'docs' - 'people'))
      into rows from (select * from new_rows order by start_date limit 40) n;
  elsif tg_op = 'DELETE' then
    select count(*) into total from old_rows;
    select jsonb_agg(jsonb_build_object('o', to_jsonb(o) - 'description' - 'photos' - 'docs' - 'people'))
      into rows from (select * from old_rows order by start_date limit 40) o;
  else
    -- Nur wichtige Änderungen melden (nicht z. B. „Ich bin dabei“ oder neue Fotos)
    select count(*), jsonb_agg(x) into total, rows from (
      select jsonb_build_object('n', to_jsonb(n) - 'description' - 'photos' - 'docs' - 'people',
                                'o', to_jsonb(o) - 'description' - 'photos' - 'docs' - 'people') x
      from new_rows n join old_rows o on o.id = n.id
      where n.title is distinct from o.title or n.start_date is distinct from o.start_date
         or n.end_date is distinct from o.end_date or n.start_time is distinct from o.start_time
         or n.end_time is distinct from o.end_time or n.all_day is distinct from o.all_day
         or n.location is distinct from o.location or n.address is distinct from o.address
         or n.rec is distinct from o.rec or n.until is distinct from o.until
         or n.calendar_id is distinct from o.calendar_id
         or cardinality(n.exdates) > cardinality(o.exdates)
      limit 40) s;
  end if;
  if rows is null then return null; end if;

  perform net.http_post(
    url := url,
    body := jsonb_build_object('op', tg_op, 'actor', actor, 'total', total, 'rows', rows),
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-pt-secret', sec),
    timeout_milliseconds := 8000);
  return null;
exception when others then
  return null;  -- Benachrichtigungen dürfen das Speichern nie verhindern
end $$;

drop trigger if exists events_notify_ins on public.events;
create trigger events_notify_ins after insert on public.events
  referencing new table as new_rows for each statement execute function public.notify_events();
drop trigger if exists events_notify_upd on public.events;
create trigger events_notify_upd after update on public.events
  referencing old table as old_rows new table as new_rows for each statement execute function public.notify_events();
drop trigger if exists events_notify_del on public.events;
create trigger events_notify_del after delete on public.events
  referencing old table as old_rows for each statement execute function public.notify_events();

revoke execute on function public.storage_used(), public.save_push(text, text, text), public.notify_events() from public, anon;
grant execute on function public.storage_used(), public.save_push(text, text, text) to authenticated;
-- Die Server-Funktion "notify" liest nur, wer benachrichtigt werden soll
grant usage on schema public to service_role;
grant select on public.calendars, public.members, public.profiles, public.push_subs to service_role;
grant delete on public.push_subs to service_role;

-- ---------- Erinnerungen per Push (auch bei geschlossener App) ----------
-- Mehr Erinnerungszeiten: 2 Stunden, 2 Tage und 1 Woche vorher
alter table public.events drop constraint if exists events_remind_check;
alter table public.events add constraint events_remind_check
  check (remind in ('','0','10','30','60','120','1440','2880','10080'));

-- Merkt sich, welche Erinnerung schon verschickt wurde (nur für die Server-Funktion)
create table if not exists public.reminders_sent (
  event_id  uuid not null references public.events on delete cascade,
  occ_date  date not null,
  mins      int  not null,
  sent_at   timestamptz not null default now(),
  primary key (event_id, occ_date, mins)
);
alter table public.reminders_sent enable row level security;
revoke all on public.reminders_sent from anon, authenticated;
grant select on public.events to service_role;
grant select, insert, delete on public.reminders_sent to service_role;

-- Jede Minute: falls Termine mit Erinnerung anstehen, die Server-Funktion "notify" fragen
create extension if not exists pg_cron;
create or replace function public.remind_tick() returns void
language plpgsql security definer set search_path = '' as $$
declare url text; sec text;
begin
  if not exists (select 1 from public.events where remind <> ''
                 and start_date <= current_date + 8
                 and (rec <> 'none' or start_date >= current_date - 1)
                 and (until is null or until >= current_date - 1)) then return; end if;
  select decrypted_secret into url from vault.decrypted_secrets where name = 'pt_notify_url';
  select decrypted_secret into sec from vault.decrypted_secrets where name = 'pt_hook_secret';
  if url is null or sec is null then return; end if;
  perform net.http_post(
    url := url,
    body := jsonb_build_object('op', 'REMIND'),
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-pt-secret', sec),
    timeout_milliseconds := 8000);
end $$;
revoke execute on function public.remind_tick() from public, anon, authenticated;
select cron.schedule('pt_remind', '* * * * *', 'select public.remind_tick()');

-- Fertig!

-- =====================================================================
-- Version 3: Sicherheit – neue Konten nur mit Einladung
-- Auth-Hook „Before User Created“: Ein neues Konto entsteht nur, wenn die App
-- einen gültigen Einladungs-Code mitschickt. Bestehende Mitglieder melden sich wie gewohnt an.
-- Aktivieren: Authentication → Hooks → Before User Created → Postgres → public.pt_before_user_created
-- =====================================================================
create or replace function public.pt_before_user_created(event jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare tok text := event->'user'->'user_metadata'->>'invite';
begin
  if tok is not null and exists (select 1 from public.invites where token = tok and expires_at > now()) then
    return '{}'::jsonb;
  end if;
  return jsonb_build_object('error', jsonb_build_object('http_code', 403,
    'message', 'Für Primetime brauchst du eine Einladung. Bitte frag jemanden aus deiner Familie nach einem Einladungslink.'));
end $$;
revoke execute on function public.pt_before_user_created(jsonb) from public, anon, authenticated;
grant execute on function public.pt_before_user_created(jsonb) to supabase_auth_admin;

-- =====================================================================
-- Version 4: „Neues“ führt zum Termin – Aktivität merkt sich Termin und Tag
-- =====================================================================
alter table public.activity add column if not exists event_id uuid;
alter table public.activity add column if not exists day date;

-- =====================================================================
-- Version 5: Mehrere Änderungen einer Person → eine Benachrichtigung
-- Zählt je Person und Kalender die Änderungen der letzten 30 Minuten (gleitend).
-- Nur die Server-Funktion „notify“ (service_role) liest und schreibt hier.
-- =====================================================================
create table if not exists public.notify_batches (
  actor       uuid not null,
  calendar_id uuid not null references public.calendars on delete cascade,
  ins         int not null default 0,
  upd         int not null default 0,
  del         int not null default 0,
  titles      text[] not null default '{}',
  last_at     timestamptz not null default now(),
  primary key (actor, calendar_id)
);
alter table public.notify_batches enable row level security;
revoke all on public.notify_batches from anon, authenticated;

create or replace function public.bump_notify_batch(p_actor uuid, p_cal uuid, p_ins int, p_upd int, p_del int, p_titles text[])
returns public.notify_batches language plpgsql security definer set search_path = '' as $$
declare r public.notify_batches;
begin
  insert into public.notify_batches as b (actor, calendar_id, ins, upd, del, titles, last_at)
  values (p_actor, p_cal, p_ins, p_upd, p_del, p_titles[1:5], now())
  on conflict (actor, calendar_id) do update set
    ins    = case when b.last_at > now() - interval '30 minutes' then b.ins + excluded.ins else excluded.ins end,
    upd    = case when b.last_at > now() - interval '30 minutes' then b.upd + excluded.upd else excluded.upd end,
    del    = case when b.last_at > now() - interval '30 minutes' then b.del + excluded.del else excluded.del end,
    titles = case when b.last_at > now() - interval '30 minutes'
                  then (select coalesce(array_agg(t order by o), '{}') from (select t, min(o) as o from unnest(excluded.titles || b.titles) with ordinality as x(t, o)
                        group by t order by min(o) limit 5) y) else excluded.titles end,
    last_at = now()
  returning * into r;
  delete from public.notify_batches where last_at < now() - interval '1 day';
  return r;
end $$;
revoke execute on function public.bump_notify_batch(uuid, uuid, int, int, int, text[]) from public, anon, authenticated;
grant execute on function public.bump_notify_batch(uuid, uuid, int, int, int, text[]) to service_role;

-- =====================================================================
-- Version 6: Logo an Terminen (Schlüssel wie LOGOS in app.js, '' = ohne)
-- =====================================================================
alter table public.events add column if not exists logo text not null default '';
alter table public.events drop constraint if exists events_logo_check;
alter table public.events add constraint events_logo_check
  check (logo in ('','urlaub','arbeit','geburtstag','ausflug','arzt','schule','sport','essen','feier','fahrt','einkaufen','haushalt'));
