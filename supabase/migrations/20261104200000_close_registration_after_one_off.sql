-- Close registration once a one-off webinar is over.
--
-- register_for_webinar only refused drafts, so a one-off webinar kept taking
-- sign-ups (and sending confirmation emails) after it had ended. A one-off is
-- over when it's marked ended, or once its time has run out: the scheduled
-- start plus its duration, or the actual start plus its duration while it's
-- live (a late start keeps it open). live_started_at is only trusted while
-- live, since it can be left over from an earlier session. Registration
-- stays open during the session so latecomers can still join.
-- The registration pages apply the same rule (src/lib/registration-closed.ts).

create or replace function public.one_off_has_ended(w public.webinars)
returns boolean
language sql
stable
set search_path = public
as $$
  select coalesce(not w.is_automated and (
    w.status = 'ended'
    or now() > (case when w.status = 'live' and w.live_started_at is not null then w.live_started_at else w.scheduled_at end)
               + make_interval(mins => w.duration_min)
  ), false)
$$;

-- Body is the 20261101120000 version plus the ended check.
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
  _w_paused timestamptz;
  _w_ended boolean;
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

  select status, case when is_automated then automation_paused_at end, public.one_off_has_ended(w)
    into _w_status, _w_paused, _w_ended
    from public.webinars w where id = _webinar_id;
  if _w_status is null then
    raise exception 'Webinar not found' using errcode = 'P0002';
  end if;
  if _w_status = 'draft' then
    raise exception 'Webinar is not open for registration' using errcode = 'P0001';
  end if;
  if _w_paused is not null then
    raise exception 'This webinar has no upcoming sessions right now. Check back soon.' using errcode = 'P0001';
  end if;
  if _w_ended then
    raise exception 'This webinar has ended, so registration is closed.' using errcode = 'P0001';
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

  -- Already registered for ANOTHER session of this webinar: move them.
  select r.id, r.join_token into _existing_id, _existing_token
  from public.registrations r
  where r.webinar_id = _webinar_id and r.email = _email;

  if _existing_id is not null then
    perform public.check_rate_limit('register:move:' || _existing_id::text, 5, interval '1 hour');
    update public.registrations
    set occurrence_id = _occurrence_id,
        name = coalesce(nullif(btrim(_name), ''), name),
        phone = coalesce(_phone_clean, phone)
    where id = _existing_id;
    -- Reminders still queued for the old session would arrive at the wrong
    -- time; replace them with a fresh set for the new one.
    delete from public.email_jobs where email_jobs.registration_id = _existing_id and sent_at is null;
    perform public.enqueue_registration_emails(_existing_id);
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
grant execute on function public.register_for_webinar(uuid, citext, text, uuid, text) to anon, authenticated;
