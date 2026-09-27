-- Handouts: files a host attaches to a webinar for attendees to download.

-- Public bucket (downloads are meant to be shared with attendees).
insert into storage.buckets (id, name, public) values ('handouts', 'handouts', true)
on conflict (id) do nothing;

-- Any authenticated host may upload to / delete their own objects in the bucket.
-- (Read is public via the bucket.) Metadata ownership is enforced on the table.
drop policy if exists "handouts upload" on storage.objects;
create policy "handouts upload" on storage.objects for insert to authenticated
  with check (bucket_id = 'handouts');
drop policy if exists "handouts delete own" on storage.objects;
create policy "handouts delete own" on storage.objects for delete to authenticated
  using (bucket_id = 'handouts' and owner = auth.uid());

create table if not exists public.webinar_handouts (
  id uuid primary key default gen_random_uuid(),
  webinar_id uuid not null references public.webinars(id) on delete cascade,
  label text not null,
  file_path text not null,
  show_at_minutes int not null default 0,  -- minutes into the webinar before attendees see it (0 = from start)
  created_at timestamptz not null default now()
);
create index if not exists webinar_handouts_webinar_idx on public.webinar_handouts (webinar_id);

alter table public.webinar_handouts enable row level security;
-- Host manages handouts for their own webinars.
drop policy if exists "handouts host manage" on public.webinar_handouts;
create policy "handouts host manage" on public.webinar_handouts for all
  using (exists (select 1 from public.webinars w where w.id = webinar_id and w.host_id = auth.uid()))
  with check (exists (select 1 from public.webinars w where w.id = webinar_id and w.host_id = auth.uid()));
-- Attendees can read handouts for any non-draft webinar.
drop policy if exists "handouts public read" on public.webinar_handouts;
create policy "handouts public read" on public.webinar_handouts for select
  using (exists (select 1 from public.webinars w where w.id = webinar_id and w.status <> 'draft'));
