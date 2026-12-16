-- Korijeni: Schutz und Sicherung. Einmal im Supabase SQL Editor ausfuehren.
-- VORHER: das Wort  MEIN-GEHEIMER-SCHLUESSEL  unten durch einen eigenen langen Schluessel ersetzen.

-- 1) Admin-Schluessel (nur auf dem Server, nie in der App)
alter table public.tree add column if not exists admin_key text;
create schema if not exists private;
create table if not exists private.secrets (k text primary key, v text not null);
insert into private.secrets (k, v) values ('admin', 'MEIN-GEHEIMER-SCHLUESSEL')
  on conflict (k) do update set v = excluded.v;

-- 2) Versionssicherung: jede Aenderung legt vorher eine Kopie ab (die letzten 60)
create table if not exists public.tree_history (
  id bigserial primary key,
  saved_at timestamptz not null default now(),
  data jsonb not null
);
alter table public.tree_history enable row level security;   -- keine Regeln = niemand von aussen

-- 3) Waechter: Loeschen nur mit Admin-Schluessel, jede Aenderung wird gesichert
create or replace function public.tree_guard() returns trigger
language plpgsql security definer set search_path = public, private as $$
declare
  ok boolean := new.admin_key is not null
                and new.admin_key = (select v from private.secrets where k = 'admin');
begin
  if coalesce(jsonb_array_length(new.data->'people'),0) < coalesce(jsonb_array_length(old.data->'people'),0)
     and not ok then
    raise exception 'Brisanje osoba je dopušteno samo administratoru.';
  end if;
  if coalesce(jsonb_array_length(new.data->'mem'),0) < coalesce(jsonb_array_length(old.data->'mem'),0)
     and not ok then
    raise exception 'Brisanje uspomena je dopušteno samo administratoru.';
  end if;
  insert into public.tree_history(data) values (old.data);
  delete from public.tree_history where id < (select max(id) - 60 from public.tree_history);
  new.admin_key := null;
  return new;
end $$;

drop trigger if exists tree_guard on public.tree;
create trigger tree_guard before update on public.tree
  for each row execute function public.tree_guard();

-- 4) Fotospeicher fuer Uspomene (oeffentlich lesbar, jeder darf hochladen, niemand von aussen loeschen)
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('foto', 'foto', true, 2097152, array['image/jpeg'])
on conflict (id) do nothing;
drop policy if exists "korijeni upload" on storage.objects;
create policy "korijeni upload" on storage.objects
  for insert to anon, authenticated with check (bucket_id = 'foto');
