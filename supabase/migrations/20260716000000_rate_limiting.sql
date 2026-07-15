-- Postgres-based rate limiting (no external infra). A shared events table +
-- a helper that self-cleans per key, counts recent hits, and raises past the
-- threshold. Applied first to register_for_webinar — the top abuse target,
-- since anon registration enqueues emails (email-bomb / SMTP-cost DoS).

-- Server-side cap on webinar text fields (client maxLength isn't authoritative;
-- a host could POST directly). NOT VALID skips checking pre-existing rows.
alter table public.webinars
  add constraint webinars_title_len check (char_length(title) <= 200) not valid;
alter table public.webinars
  add constraint webinars_description_len check (description is null or char_length(description) <= 5000) not valid;

create table if not exists public.rate_events (
  key         text not null,
  created_at  timestamptz not null default now()
);
create index if not exists idx_rate_events_key_time on public.rate_events(key, created_at);
alter table public.rate_events enable row level security;
-- No policies: only SECURITY DEFINER functions (service context) touch this.

create or replace function public.check_rate_limit(_key text, _max int, _window interval)
returns void
language plpgsql security definer set search_path = public
as $$
declare
  _count int;
begin
  delete from public.rate_events
    where key = _key and created_at < now() - _window;
  select count(*) into _count from public.rate_events where key = _key;
  if _count >= _max then
    raise exception 'Rate limit exceeded. Please try again later.' using errcode = 'P0001';
  end if;
  insert into public.rate_events (key) values (_key);
end;
$$;
revoke execute on function public.check_rate_limit(text, int, interval) from public, anon, authenticated;

-- Recreate register_for_webinar with input caps + a 3-per-hour cap per
-- (email, webinar). Body otherwise identical to the existing 4-arg version.
create or replace function public.register_for_webinar(
  _webinar_id uuid,
  _email citext,
  _name text default null,
  _occurrence_id uuid default null
)
returns table(registration_id uuid, join_token text)
language plpgsql
security definer
set search_path = public
as $$
declare
  _w_status webinar_status;
  _existing_id uuid;
  _existing_token text;
  _new_id uuid;
  _new_token text;
begin
  -- Input validation
  if _email is null or char_length(_email::text) > 254 or position('@' in _email::text) = 0 then
    raise exception 'A valid email is required' using errcode = 'P0001';
  end if;
  if _name is not null and char_length(_name) > 120 then
    raise exception 'Name is too long' using errcode = 'P0001';
  end if;

  select status into _w_status from public.webinars where id = _webinar_id;
  if _w_status is null then
    raise exception 'Webinar not found' using errcode = 'P0002';
  end if;
  if _w_status = 'draft' then
    raise exception 'Webinar is not open for registration' using errcode = 'P0001';
  end if;

  -- Rate limit: at most 3 fresh registrations per email+webinar per hour.
  -- (Idempotent re-registration returns early below, so repeat clicks by a
  -- genuine registrant don't consume the budget.)
  if _occurrence_id is not null then
    select r.id, r.join_token into _existing_id, _existing_token
    from public.registrations r
    where r.webinar_id = _webinar_id and r.email = _email and r.occurrence_id = _occurrence_id;
  else
    select r.id, r.join_token into _existing_id, _existing_token
    from public.registrations r
    where r.webinar_id = _webinar_id and r.email = _email and r.occurrence_id is null;
  end if;

  if _existing_id is not null then
    registration_id := _existing_id;
    join_token := _existing_token;
    return next;
    return;
  end if;

  perform public.check_rate_limit('register:' || _webinar_id::text || ':' || lower(_email::text), 3, interval '1 hour');

  insert into public.registrations (webinar_id, email, name, user_id, occurrence_id)
  values (_webinar_id, _email, _name, auth.uid(), _occurrence_id)
  returning registrations.id, registrations.join_token into _new_id, _new_token;

  perform public.enqueue_registration_emails(_new_id);

  registration_id := _new_id;
  join_token := _new_token;
  return next;
end;
$$;

-- Add a chat rate limit (10 messages / 10s) keyed by the poster's identity
-- (auth uid, else join token) + webinar. Recreated identically to the prior
-- migration otherwise.
create or replace function public.post_chat_message(
  _webinar_id uuid,
  _display_name text,
  _body text,
  _video_offset_seconds int default null,
  _join_token text default null
)
returns bigint
language plpgsql security definer set search_path = public
as $$
declare
  _uid uuid := auth.uid();
  _name text := btrim(_display_name);
  _msg text := btrim(_body);
  _new_id bigint;
begin
  if not exists (select 1 from public.webinars w where w.id = _webinar_id and w.status <> 'draft') then
    raise exception 'Webinar not open';
  end if;
  if _msg = '' or char_length(_msg) > 500 then
    raise exception 'Message must be 1-500 characters';
  end if;
  if _name = '' or char_length(_name) > 60 then
    raise exception 'Name must be 1-60 characters';
  end if;

  if _uid is null then
    if _join_token is null or not exists (
      select 1 from public.registrations r
      where r.webinar_id = _webinar_id and r.join_token = _join_token
    ) then
      raise exception 'Not authorized to chat';
    end if;
  end if;

  perform public.check_rate_limit(
    'chat:' || _webinar_id::text || ':' || coalesce(_uid::text, _join_token, 'anon'),
    10, interval '10 seconds'
  );

  insert into public.chat_messages (webinar_id, user_id, display_name, body, video_offset_seconds)
  values (_webinar_id, _uid, _name, _msg, _video_offset_seconds)
  returning id into _new_id;
  return _new_id;
end;
$$;
revoke execute on function public.post_chat_message(uuid, text, text, int, text) from public;
grant execute on function public.post_chat_message(uuid, text, text, int, text) to anon, authenticated;
