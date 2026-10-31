-- Reminders follow the session for automated webinars too.
--
-- Changing an automated webinar's schedule (its times, days, time zone or
-- length) used to only add sessions at the new times: every session already
-- scheduled at the old times stayed, with its registrants and their reminders.
-- Now a schedule change moves people:
--   1. sessions are generated for the new schedule;
--   2. each future session that's no longer on the schedule hands its
--      registrants to the new session on the same day at the nearest time (or
--      the next new session if that day no longer runs), and is ended;
--   3. each moved registrant's emails are recalculated from the host's
--      sequence, as for one-off webinars (20261031120000).
-- A session whose start time is edited directly also takes its registrants'
-- emails with it. Live and finished sessions are never touched.

-- Recalculates one registrant's time-based emails from the host's sequence and
-- their session's start (their showing, or the webinar's own time for one-off
-- webinars): queued emails move (or are dropped once their time has passed),
-- and emails already sent for an earlier time are queued again when the new
-- time is still ahead. Confirmations and custom emails are left alone.
create or replace function public.reschedule_registration_emails(_registration_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  r record;
  starts timestamptz;
  step record;
  desired timestamptz;
begin
  select reg.id, reg.email, reg.name, reg.webinar_id, reg.occurrence_id, w.host_id, w.scheduled_at
    into r
    from public.registrations reg
    join public.webinars w on w.id = reg.webinar_id
    where reg.id = _registration_id;
  if r is null then return; end if;

  if r.occurrence_id is not null then
    select o.starts_at into starts from public.webinar_occurrences o where o.id = r.occurrence_id;
  else
    starts := r.scheduled_at;
  end if;
  if starts is null then return; end if;

  for step in
    select kind, trigger, offset_seconds from public.email_templates
    where host_id = r.host_id and enabled and auto_enqueue and trigger in ('before_start', 'after_start')
  loop
    desired := case step.trigger
      when 'before_start' then starts - (step.offset_seconds || ' seconds')::interval
      else starts + (step.offset_seconds || ' seconds')::interval
    end;

    if desired <= now() then
      delete from public.email_jobs
        where registration_id = r.id and kind = step.kind and sent_at is null;
      continue;
    end if;

    update public.email_jobs
      set send_at = desired, attempts = 0, error = null, occurrence_id = r.occurrence_id
      where registration_id = r.id and kind = step.kind and sent_at is null;

    if not found and not exists (
      select 1 from public.email_jobs
      where registration_id = r.id and kind = step.kind and sent_at is not null and send_at = desired
    ) then
      insert into public.email_jobs (kind, registration_id, send_at, webinar_id, occurrence_id, to_email, to_name)
      values (step.kind, r.id, desired, r.webinar_id, r.occurrence_id, r.email::text, r.name);
    end if;
  end loop;
end;
$$;

revoke execute on function public.reschedule_registration_emails(uuid) from public, anon, authenticated;

-- One-off webinars (trigger from 20261031120000): every registrant.
create or replace function public.reschedule_webinar_emails(_webinar_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  reg_id uuid;
begin
  if not exists (select 1 from public.webinars where id = _webinar_id and not is_automated and scheduled_at is not null) then
    return;
  end if;
  for reg_id in select id from public.registrations where webinar_id = _webinar_id and occurrence_id is null loop
    perform public.reschedule_registration_emails(reg_id);
  end loop;
end;
$$;

-- The start times an automated webinar's schedule produces over the same
-- 14-day horizon generate_webinar_occurrences uses (future ones only).
create or replace function public.webinar_schedule_starts(_webinar_id uuid)
returns setof timestamptz
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  w record;
  tz text;
  d date;
  i int;
  t text;
  slot jsonb;
  s timestamptz;
begin
  select * into w from public.webinars where id = _webinar_id;
  if w is null or not w.is_automated or w.recurrence is null then return; end if;
  tz := coalesce(w.timezone, 'UTC');
  for i in 0..14 loop
    d := (now() at time zone tz)::date + i;
    if w.recurrence->>'type' in ('daily', 'multi') then
      for t in select jsonb_array_elements_text(w.recurrence->'times') loop
        s := ((d::text || ' ' || t || ':00')::timestamp) at time zone tz;
        if s > now() then return next s; end if;
      end loop;
    elsif w.recurrence->>'type' = 'weekly' then
      for slot in select * from jsonb_array_elements(w.recurrence->'slots') loop
        if (slot->>'dow')::int = extract(dow from d)::int then
          s := ((d::text || ' ' || (slot->>'time') || ':00')::timestamp) at time zone tz;
          if s > now() then return next s; end if;
        end if;
      end loop;
    end if;
  end loop;
end;
$$;

revoke execute on function public.webinar_schedule_starts(uuid) from public, anon, authenticated;

create or replace function public.apply_webinar_schedule_change(_webinar_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  w record;
  tz text;
  o record;
  target record;
  reg_id uuid;
  wanted timestamptz[];
begin
  select * into w from public.webinars where id = _webinar_id;
  if w is null or not w.is_automated then return; end if;
  tz := coalesce(w.timezone, 'UTC');

  wanted := array(select public.webinar_schedule_starts(w.id));

  -- A session this function ended earlier comes back if the schedule does.
  update public.webinar_occurrences
    set status = 'scheduled'
    where webinar_id = w.id and status = 'ended' and live_started_at is null
      and starts_at = any(wanted);
  perform public.generate_webinar_occurrences(w.id);
  -- A new length applies to every session still to come.
  update public.webinar_occurrences
    set ends_at = starts_at + (w.duration_min || ' minutes')::interval
    where webinar_id = w.id and status = 'scheduled' and starts_at > now();

  for o in
    select id, starts_at from public.webinar_occurrences
    where webinar_id = w.id and status = 'scheduled' and starts_at > now()
      and not (starts_at = any(wanted))
    order by starts_at
  loop
    -- Same local day, nearest new time; else the next new session after it.
    select t.id, t.starts_at into target
      from public.webinar_occurrences t
      where t.webinar_id = w.id and t.status = 'scheduled' and t.starts_at = any(wanted)
        and (t.starts_at at time zone tz)::date = (o.starts_at at time zone tz)::date
      order by abs(extract(epoch from t.starts_at - o.starts_at))
      limit 1;
    if target is null then
      select t.id, t.starts_at into target
        from public.webinar_occurrences t
        where t.webinar_id = w.id and t.status = 'scheduled' and t.starts_at = any(wanted)
          and t.starts_at > o.starts_at
        order by t.starts_at
        limit 1;
    end if;
    if target is null then
      continue; -- nothing to move people to: keep the session as it is
    end if;

    for reg_id in
      update public.registrations set occurrence_id = target.id where occurrence_id = o.id returning id
    loop
      perform public.reschedule_registration_emails(reg_id);
    end loop;
    update public.webinar_occurrences set status = 'ended' where id = o.id;
  end loop;
end;
$$;

revoke execute on function public.apply_webinar_schedule_change(uuid) from public, anon, authenticated;

create or replace function public.apply_schedule_change_on_update()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  perform public.apply_webinar_schedule_change(new.id);
  return new;
end;
$$;

revoke execute on function public.apply_schedule_change_on_update() from public, anon, authenticated;

drop trigger if exists trg_apply_schedule_change on public.webinars;
create trigger trg_apply_schedule_change
  after update of recurrence, timezone, duration_min, is_automated on public.webinars
  for each row
  when (new.is_automated and (
    old.recurrence is distinct from new.recurrence
    or old.timezone is distinct from new.timezone
    or old.duration_min is distinct from new.duration_min
    or not old.is_automated))
  execute function public.apply_schedule_change_on_update();

-- A session whose start time is edited directly takes its registrants'
-- emails with it.
create or replace function public.reschedule_occurrence_emails()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  reg_id uuid;
begin
  for reg_id in select id from public.registrations where occurrence_id = new.id loop
    perform public.reschedule_registration_emails(reg_id);
  end loop;
  return new;
end;
$$;

revoke execute on function public.reschedule_occurrence_emails() from public, anon, authenticated;

drop trigger if exists trg_reschedule_occurrence_emails on public.webinar_occurrences;
create trigger trg_reschedule_occurrence_emails
  after update of starts_at on public.webinar_occurrences
  for each row
  when (new.starts_at is distinct from old.starts_at and new.status = 'scheduled')
  execute function public.reschedule_occurrence_emails();
