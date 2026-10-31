-- Automated webinars stop when Pro ends.
--
-- Automated (recurring) webinars are the Pro feature, but 20260909160000 only
-- blocked creating new ones: a host whose Pro ended kept their existing
-- automated webinar running for free, so there was no reason to renew.
-- Now, when a host with an automated webinar is no longer on Pro:
--   1. they're warned (the tick emails them) and the webinar keeps running
--      for 3 more days;
--   2. after that it's paused: no new sessions start, nobody new can
--      register, and reminders for sessions that won't run are dropped;
--   3. when they're on Pro again it resumes: sessions start again and the
--      registrants of upcoming sessions get their reminders back.
-- Admins' webinars are never paused.

alter table public.webinars
  add column if not exists automation_pause_warned_at timestamptz,
  add column if not exists automation_paused_at timestamptz;

-- Whether this host may run automated webinars right now.
create or replace function public.automation_allowed(_host_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.get_user_plan(_host_id) = 'pro' or public.has_role(_host_id, 'admin')
$$;

revoke execute on function public.automation_allowed(uuid) from public, anon, authenticated;

-- Called every minute by the tick. Returns what changed so the tick can tell
-- the hosts: 'warned' (pauses at pause_at), 'paused' or 'resumed'.
create or replace function public.sync_automation_pauses()
returns table(action text, webinar_id uuid, host_id uuid, title text, pause_at timestamptz)
language plpgsql
security definer
set search_path = public
as $$
declare
  grace constant interval := interval '3 days';
  w record;
  reg_id uuid;
begin
  -- Back on Pro (or renewed during the grace days): clear the warning and,
  -- if it was paused, start it again.
  for w in
    select x.id, x.host_id, x.title, x.automation_paused_at
    from public.webinars x
    where (x.automation_pause_warned_at is not null or x.automation_paused_at is not null)
      and (not x.is_automated or public.automation_allowed(x.host_id))
  loop
    update public.webinars
      set automation_pause_warned_at = null, automation_paused_at = null
      where id = w.id;
    if w.automation_paused_at is not null then
      perform public.generate_webinar_occurrences(w.id);
      for reg_id in
        select r.id from public.registrations r
        join public.webinar_occurrences o on o.id = r.occurrence_id
        where o.webinar_id = w.id and o.status = 'scheduled' and o.starts_at > now()
      loop
        perform public.reschedule_registration_emails(reg_id);
      end loop;
      action := 'resumed'; webinar_id := w.id; host_id := w.host_id; title := w.title; pause_at := null;
      return next;
    end if;
  end loop;

  -- Pro just ended: warn, and give them the grace days.
  for w in
    update public.webinars x
      set automation_pause_warned_at = now()
      where x.is_automated and x.status <> 'draft'
        and x.automation_pause_warned_at is null and x.automation_paused_at is null
        and not public.automation_allowed(x.host_id)
      returning x.id, x.host_id, x.title, x.automation_pause_warned_at
  loop
    action := 'warned'; webinar_id := w.id; host_id := w.host_id; title := w.title;
    pause_at := w.automation_pause_warned_at + grace;
    return next;
  end loop;

  -- Grace days are over: pause. Sessions already running finish normally.
  for w in
    update public.webinars x
      set automation_paused_at = now()
      where x.is_automated and x.automation_paused_at is null
        and x.automation_pause_warned_at <= now() - grace
        and not public.automation_allowed(x.host_id)
      returning x.id, x.host_id, x.title
  loop
    delete from public.email_jobs j
      using public.registrations r, public.webinar_occurrences o
      where j.registration_id = r.id and r.occurrence_id = o.id
        and o.webinar_id = w.id and o.starts_at > now() and j.sent_at is null;
    action := 'paused'; webinar_id := w.id; host_id := w.host_id; title := w.title; pause_at := null;
    return next;
  end loop;
end;
$$;

revoke execute on function public.sync_automation_pauses() from public, anon, authenticated;
grant execute on function public.sync_automation_pauses() to service_role;

-- Body is the 20261028170000 version; paused webinars' sessions don't start
-- (the sweep below marks them ended once their time has passed).
create or replace function public.start_due_occurrences()
returns uuid[]
language plpgsql
security definer
set search_path = public
as $function$
declare
  occ record;
  started uuid[] := '{}';
begin
  -- Start every in-window showing of an automated webinar; overlapping
  -- showings of the same webinar all go live.
  for occ in
    select wo.id
    from webinar_occurrences wo
    join webinars w on w.id = wo.webinar_id
    where wo.status = 'scheduled'
      and w.is_automated
      and w.automation_paused_at is null
      and wo.starts_at <= now()
      and wo.ends_at > now()
  loop
    perform start_occurrence(occ.id);
    started := started || occ.id;
  end loop;

  -- Showings whose entire window already passed never go live — mark them
  -- ended. Only rows with ends_at <= now(), so in-window overlaps are kept.
  update webinar_occurrences
  set status = 'ended'
  where status = 'scheduled' and ends_at <= now();

  return started;
end;
$function$;

-- Body is the 20261028170000 version plus the paused check.
create or replace function public.start_occurrence(_occurrence_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  _webinar_id uuid;
  _starts timestamptz;
begin
  update public.webinar_occurrences wo
    set status = 'live', live_started_at = wo.starts_at
    from public.webinars w
    where wo.id = _occurrence_id
      and w.id = wo.webinar_id
      and w.is_automated
      and w.automation_paused_at is null
      and wo.status = 'scheduled' and wo.starts_at <= now() and wo.ends_at > now()
    returning wo.webinar_id, wo.starts_at into _webinar_id, _starts;
  if _webinar_id is null then return; end if; -- not due, already started, paused or not automated

  update public.webinars
    set status = 'live', live_started_at = _starts, pay_button_enabled = false
    where id = _webinar_id;
end;
$$;

-- Body is the 20261025140000 version plus the paused check.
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

  select status, case when is_automated then automation_paused_at end into _w_status, _w_paused
    from public.webinars where id = _webinar_id;
  if _w_status is null then
    raise exception 'Webinar not found' using errcode = 'P0002';
  end if;
  if _w_status = 'draft' then
    raise exception 'Webinar is not open for registration' using errcode = 'P0001';
  end if;
  if _w_paused is not null then
    raise exception 'This webinar has no upcoming sessions right now. Check back soon.' using errcode = 'P0001';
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
