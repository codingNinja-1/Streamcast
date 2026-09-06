-- Collect an optional phone number at registration. High-value for the
-- affiliate-marketer audience (WhatsApp follow-up), surfaced in the host's
-- registrant list and CSV export. Adds the column and threads _phone through
-- the SECURITY DEFINER register RPC.

alter table public.registrations add column if not exists phone text;

-- Drop the old 4-arg overload so PostgREST doesn't see two candidate functions.
drop function if exists public.register_for_webinar(uuid, citext, text, uuid);

create or replace function public.register_for_webinar(
  _webinar_id uuid,
  _email citext,
  _name text default null,
  _occurrence_id uuid default null,
  _phone text default null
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
  _phone_clean text := nullif(btrim(_phone), '');
begin
  if _email is null or char_length(_email::text) > 254 or position('@' in _email::text) = 0 then
    raise exception 'A valid email is required' using errcode = 'P0001';
  end if;
  if _name is not null and char_length(_name) > 120 then
    raise exception 'Name is too long' using errcode = 'P0001';
  end if;
  if _phone_clean is not null and char_length(_phone_clean) > 40 then
    raise exception 'Phone number is too long' using errcode = 'P0001';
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
    -- Backfill the phone if they left it blank the first time.
    if _phone_clean is not null then
      update public.registrations set phone = _phone_clean
      where id = _existing_id and (phone is null or phone = '');
    end if;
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

  insert into public.registrations (webinar_id, email, name, phone, user_id, occurrence_id)
  values (_webinar_id, _email, _name, _phone_clean, auth.uid(), _occurrence_id)
  returning registrations.id, registrations.join_token into _new_id, _new_token;

  perform public.enqueue_registration_emails(_new_id);

  registration_id := _new_id;
  join_token := _new_token;
  return next;
end;
$$;

-- Anonymous attendees register from the public page, so anon needs execute.
grant execute on function public.register_for_webinar(uuid, citext, text, uuid, text) to anon, authenticated;
