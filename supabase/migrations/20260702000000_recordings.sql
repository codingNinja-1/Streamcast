-- Stores LiveKit egress recordings, backed by Supabase Storage → Mux VOD
create table if not exists public.recordings (
  id                  uuid primary key default gen_random_uuid(),
  webinar_id          uuid not null references public.webinars(id) on delete cascade,
  egress_id           text not null,
  file_path           text,           -- path inside the Supabase Storage bucket
  mux_asset_id        text,           -- set once Mux finishes processing
  mux_playback_id     text,           -- set once Mux asset is ready
  duration_seconds    integer,
  label               text,           -- optional host-set label
  started_at          timestamptz not null default now(),
  stopped_at          timestamptz,
  created_at          timestamptz not null default now()
);

alter table public.recordings enable row level security;

create policy "host_select_recordings" on public.recordings
  for select using (
    exists (select 1 from public.webinars w where w.id = recordings.webinar_id and w.host_id = auth.uid())
  );

create policy "host_insert_recordings" on public.recordings
  for insert with check (
    exists (select 1 from public.webinars w where w.id = recordings.webinar_id and w.host_id = auth.uid())
  );

create policy "host_update_recordings" on public.recordings
  for update using (
    exists (select 1 from public.webinars w where w.id = recordings.webinar_id and w.host_id = auth.uid())
  );

create policy "host_delete_recordings" on public.recordings
  for delete using (
    exists (select 1 from public.webinars w where w.id = recordings.webinar_id and w.host_id = auth.uid())
  );

create index recordings_webinar_id_idx on public.recordings(webinar_id);
