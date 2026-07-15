-- Fix: the email-bomb threat uses MANY different emails, so a per-email rate
-- key doesn't stop it (each email is a distinct key). Re-key registration
-- limiting to per-IP (the attacker's real constraint) plus a per-webinar
-- backstop. IP comes from the PostgREST-forwarded x-forwarded-for header;
-- if unavailable we fall back to the per-webinar cap alone.

create or replace function public._client_ip()
returns text
language sql stable set search_path = public
as $$
  select nullif(btrim(split_part(
    coalesce(nullif(current_setting('request.headers', true), '')::json ->> 'x-forwarded-for', ''),
    ',', 1
  )), '')
$$;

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
  _ip text := public._client_ip();
begin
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

  -- Idempotent re-registration returns the existing token without consuming
  -- any rate budget.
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

  -- Per-webinar backstop, then per-IP (the main email-bomb defense).
  perform public.check_rate_limit('register:webinar:' || _webinar_id::text, 60, interval '1 hour');
  if _ip is not null then
    perform public.check_rate_limit('register:ip:' || _ip, 10, interval '1 hour');
  end if;

  insert into public.registrations (webinar_id, email, name, user_id, occurrence_id)
  values (_webinar_id, _email, _name, auth.uid(), _occurrence_id)
  returning registrations.id, registrations.join_token into _new_id, _new_token;

  perform public.enqueue_registration_emails(_new_id);

  registration_id := _new_id;
  join_token := _new_token;
  return next;
end;
$$;
