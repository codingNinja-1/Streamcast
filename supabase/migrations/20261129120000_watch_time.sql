-- Who watched and for how long.
--
-- The webinar room and replay page report every ~30 seconds while a
-- registrant (opened through their personal link) is watching. One row per
-- registrant per session: the showing for automated webinars, the live run
-- for one-offs, or 'replay'. watch_seconds is time actually spent watching;
-- max_position is the furthest point in the video they reached, which the
-- dashboard turns into a drop-off chart.

create table if not exists public.watch_sessions (
  id uuid primary key default gen_random_uuid(),
  registration_id uuid not null references public.registrations(id) on delete cascade,
  webinar_id uuid not null references public.webinars(id) on delete cascade,
  session_key text not null,
  kind text not null check (kind in ('live', 'replay')),
  joined_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  watch_seconds integer not null default 0,
  max_position integer not null default 0,
  unique (registration_id, session_key, kind)
);
create index if not exists idx_watch_sessions_webinar on public.watch_sessions(webinar_id);

alter table public.watch_sessions enable row level security;

-- Hosts read their own webinars' watch data; admins read everything. Writes
-- only go through record_watch below.
drop policy if exists "Hosts read watch data for their webinars" on public.watch_sessions;
create policy "Hosts read watch data for their webinars" on public.watch_sessions
  for select to authenticated
  using (
    public.has_role(auth.uid(), 'admin')
    or exists (select 1 from public.webinars w where w.id = webinar_id and w.host_id = auth.uid())
  );

-- Called by the room/replay page. Seconds per call are capped, and can't
-- exceed the real time since the last report (plus a little slack), so a
-- tampered page can't inflate watch time.
create or replace function public.record_watch(
  _join_token text,
  _session_key text,
  _kind text,
  _seconds integer,
  _position integer
) returns void
language plpgsql security definer set search_path = public as $$
declare
  _reg record;
  _row record;
  _add integer;
begin
  if _join_token is null or char_length(_join_token) < 8
     or _session_key is null or char_length(_session_key) not between 1 and 80
     or _kind not in ('live', 'replay') then
    return;
  end if;
  select id, webinar_id into _reg from public.registrations where join_token = _join_token;
  if _reg is null then return; end if;

  _add := greatest(0, least(coalesce(_seconds, 0), 90));
  _position := greatest(0, least(coalesce(_position, 0), 86400));

  select id, last_seen_at into _row from public.watch_sessions
    where registration_id = _reg.id and session_key = _session_key and kind = _kind;

  if _row is null then
    insert into public.watch_sessions (registration_id, webinar_id, session_key, kind, watch_seconds, max_position)
    values (_reg.id, _reg.webinar_id, _session_key, _kind, least(_add, 60), _position)
    on conflict (registration_id, session_key, kind) do nothing;
  else
    _add := least(_add, greatest(0, ceil(extract(epoch from (now() - _row.last_seen_at)))::integer + 5));
    update public.watch_sessions
      set watch_seconds = watch_seconds + _add,
          max_position = greatest(max_position, _position),
          last_seen_at = now()
      where id = _row.id;
  end if;
end $$;
grant execute on function public.record_watch(text, text, text, integer, integer) to anon, authenticated;
