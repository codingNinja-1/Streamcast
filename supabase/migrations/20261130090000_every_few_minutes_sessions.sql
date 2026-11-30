-- "Starts every few minutes" automated webinars: recurrence
-- { "type": "jit", "every": 5 }. Instead of a fixed list of times, a session
-- starts on the clock every N minutes (8:50, 8:55, 9:00…), and the
-- registration page / embed always offer the next one at least 2 minutes
-- away (src/lib/jit-sessions.ts). The scheduler calls
-- generate_webinar_occurrences every minute, which keeps the next ~35 minutes
-- of sessions ready and clears out old sessions nobody signed up for.

create or replace function public.generate_webinar_occurrences(_webinar_id uuid)
returns int
language plpgsql
security definer
set search_path = public
as $$
declare
  w record;
  rec_type text;
  tz text;
  d date;
  i int;
  t text;
  slot jsonb;
  starts_local timestamp;
  starts_at_tz timestamptz;
  inserted int := 0;
  horizon_days int := 14;
  every_min int;
begin
  select * into w from public.webinars where id = _webinar_id;
  if w is null or not w.is_automated or w.recurrence is null then
    return 0;
  end if;
  tz := coalesce(w.timezone, 'UTC');
  rec_type := w.recurrence->>'type';

  if rec_type = 'jit' then
    every_min := least(60, greatest(5, coalesce((w.recurrence->>'every')::int, 5)));
    starts_at_tz := to_timestamp(ceil(extract(epoch from now()) / (every_min * 60)) * every_min * 60);
    while starts_at_tz <= now() + interval '35 minutes' loop
      insert into public.webinar_occurrences (webinar_id, starts_at, ends_at)
      values (_webinar_id, starts_at_tz, starts_at_tz + (w.duration_min || ' minutes')::interval)
      on conflict (webinar_id, starts_at) do nothing;
      starts_at_tz := starts_at_tz + make_interval(mins => every_min);
    end loop;
    -- Hundreds of sessions a day: drop finished ones nobody registered for.
    delete from public.webinar_occurrences o
      where o.webinar_id = _webinar_id and o.status = 'ended' and o.ends_at < now() - interval '1 hour'
        and not exists (select 1 from public.registrations r where r.occurrence_id = o.id);
    return 0;
  end if;

  for i in 0..horizon_days loop
    d := (now() at time zone tz)::date + i;
    if rec_type in ('daily','multi') then
      for t in select jsonb_array_elements_text(w.recurrence->'times') loop
        starts_local := (d::text || ' ' || t || ':00')::timestamp;
        starts_at_tz := starts_local at time zone tz;
        if starts_at_tz > now() then
          insert into public.webinar_occurrences (webinar_id, starts_at, ends_at)
          values (_webinar_id, starts_at_tz, starts_at_tz + (w.duration_min || ' minutes')::interval)
          on conflict (webinar_id, starts_at) do nothing;
          get diagnostics inserted = row_count;
        end if;
      end loop;
    elsif rec_type = 'weekly' then
      for slot in select * from jsonb_array_elements(w.recurrence->'slots') loop
        if (slot->>'dow')::int = extract(dow from d)::int then
          starts_local := (d::text || ' ' || (slot->>'time') || ':00')::timestamp;
          starts_at_tz := starts_local at time zone tz;
          if starts_at_tz > now() then
            insert into public.webinar_occurrences (webinar_id, starts_at, ends_at)
            values (_webinar_id, starts_at_tz, starts_at_tz + (w.duration_min || ' minutes')::interval)
            on conflict (webinar_id, starts_at) do nothing;
          end if;
        end if;
      end loop;
    end if;
  end loop;

  return inserted;
end;
$$;
revoke execute on function public.generate_webinar_occurrences(uuid) from public, anon, authenticated;

-- Body is the 20261031150000 version plus the "jit" early return.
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

  -- Switching to "every few minutes" keeps sessions people already signed up
  -- for: they still run as booked, and new visitors get the next short slot.
  if w.recurrence->>'type' = 'jit' then
    perform public.generate_webinar_occurrences(w.id);
    update public.webinar_occurrences
      set ends_at = starts_at + (w.duration_min || ' minutes')::interval
      where webinar_id = w.id and status = 'scheduled' and starts_at > now();
    return;
  end if;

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
