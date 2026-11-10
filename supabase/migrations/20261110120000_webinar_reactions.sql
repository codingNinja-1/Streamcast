-- Emoji reactions in the webinar room.
--
-- Attendees tap ❤️ 👍 🔥 👏 😂 😮 under the video. Each tap adds 1 to that
-- emoji's count for the session (an automated showing, or one run of a
-- one-off webinar), so someone joining later sees the totals so far. The
-- floating emoji other attendees see travels over a Realtime broadcast; this
-- table only keeps the counts. The room adds automatic reactions on top,
-- scaled to the webinar's simulated viewers (src/lib/simulated-reactions.ts).

create table if not exists public.webinar_reactions (
  webinar_id uuid not null references public.webinars(id) on delete cascade,
  -- The showing's occurrence id, or a one-off's live_started_at.
  session_key text not null,
  emoji text not null,
  count integer not null default 0,
  primary key (webinar_id, session_key, emoji)
);

alter table public.webinar_reactions enable row level security;

drop policy if exists "Anyone can read reaction counts" on public.webinar_reactions;
create policy "Anyone can read reaction counts"
  on public.webinar_reactions for select
  using (true);

grant select on public.webinar_reactions to anon, authenticated;

create or replace function public.add_reaction(_webinar_id uuid, _session_key text, _emoji text)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  _ip text := public._client_ip();
  _count integer;
begin
  if _emoji not in ('❤️', '👍', '🔥', '👏', '😂', '😮') then
    raise exception 'Unknown reaction' using errcode = 'P0001';
  end if;
  if _session_key is null or char_length(_session_key) > 64 then
    raise exception 'Invalid session' using errcode = 'P0001';
  end if;
  if not exists (select 1 from public.webinars where id = _webinar_id and status <> 'draft') then
    raise exception 'Webinar not found' using errcode = 'P0002';
  end if;

  -- Generous for a fast tapper, but stops a script from inflating counts.
  if _ip is not null then
    perform public.check_rate_limit('react:ip:' || _ip, 60, interval '1 minute');
  end if;
  perform public.check_rate_limit('react:webinar:' || _webinar_id::text, 3000, interval '1 minute');

  insert into public.webinar_reactions as r (webinar_id, session_key, emoji, count)
    values (_webinar_id, _session_key, _emoji, 1)
    on conflict (webinar_id, session_key, emoji) do update set count = r.count + 1
    returning r.count into _count;
  return _count;
end;
$$;

revoke execute on function public.add_reaction(uuid, text, text) from public;
grant execute on function public.add_reaction(uuid, text, text) to anon, authenticated;
