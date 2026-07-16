-- Concurrent showings for automated webinars.
--
-- The deployed start_due_occurrences() silently killed overlapping showings of
-- the same webinar: it started only ONE occurrence per webinar per tick
-- (DISTINCT ON), skipped any start while another was live (a one-live guard),
-- and then marked every other due occurrence 'ended' — so an overlapping
-- showing went scheduled -> ended without ever going live.
--
-- This lets the same evergreen webinar run overlapping showings concurrently.
-- The end side (end_occurrence / end_finished_occurrences) is already
-- concurrency-correct and the client already plays each attendee's own
-- occurrence, so only start_due_occurrences and get_current_live_occurrence
-- change. The other occurrence functions are included verbatim to bring them
-- into the repo (they were created outside migrations).

-- Core fix: start every in-window occurrence; only end fully-past ones.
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
  -- Start EVERY occurrence currently within its window — overlapping showings
  -- of the same webinar all go live (no DISTINCT ON, no one-live guard).
  for occ in
    select wo.id
    from webinar_occurrences wo
    where wo.status = 'scheduled'
      and wo.starts_at <= now()
      and wo.ends_at > now()
  loop
    perform start_occurrence(occ.id);
    started := started || occ.id;
  end loop;

  -- Occurrences whose entire window already passed (e.g. the scheduler was
  -- down) never go live — mark them ended. Crucially this only touches rows
  -- where ends_at <= now(), so in-window overlaps above are never destroyed.
  update webinar_occurrences
  set status = 'ended'
  where status = 'scheduled' and ends_at <= now();

  return started;
end;
$function$;

-- Fix: status = live (unquoted identifier) -> status = 'live'. Returns the
-- most-recently-started live occurrence so the RPC stays .maybeSingle()-safe
-- when several showings are live at once.
create or replace function public.get_current_live_occurrence(_webinar_id uuid)
returns table(id uuid, starts_at timestamptz, ends_at timestamptz, status text, live_started_at timestamptz)
language plpgsql
security definer
set search_path = public
as $function$
begin
  return query
  select wo.id, wo.starts_at, wo.ends_at, wo.status::text, wo.live_started_at
  from webinar_occurrences wo
  where wo.webinar_id = _webinar_id and wo.status = 'live'
  order by wo.starts_at desc
  limit 1;
end;
$function$;

-- ---------------------------------------------------------------------------
-- Below: existing production logic, unchanged — included so the repo finally
-- reflects what's deployed (these were created outside the migration history).
-- ---------------------------------------------------------------------------

create or replace function public.start_occurrence(_occurrence_id uuid)
returns void
language plpgsql
security definer
as $function$
declare
  _webinar_id uuid;
begin
  select webinar_id into _webinar_id from webinar_occurrences where id = _occurrence_id;
  update public.webinar_occurrences
    set status = 'live', live_started_at = starts_at
    where id = _occurrence_id and status = 'scheduled' and starts_at <= now();
  update public.webinars
    set status = 'live',
        live_started_at = (select starts_at from webinar_occurrences where id = _occurrence_id),
        pay_button_enabled = false
    where id = _webinar_id;
end;
$function$;

create or replace function public.end_occurrence(_occurrence_id uuid)
returns void
language plpgsql
security definer
as $function$
declare
  _webinar_id uuid;
  _live_count int;
begin
  select webinar_id into _webinar_id from webinar_occurrences where id = _occurrence_id;
  update webinar_occurrences set status = 'ended' where id = _occurrence_id and status = 'live';
  select count(*) into _live_count from webinar_occurrences where webinar_id = _webinar_id and status = 'live';
  if _live_count = 0 then
    update webinars set status = 'scheduled', pay_button_enabled = false where id = _webinar_id and status = 'live';
  end if;
end;
$function$;

create or replace function public.end_finished_occurrences()
returns integer
language plpgsql
security definer
as $function$
declare
  occ record;
  cnt integer := 0;
begin
  for occ in select id from webinar_occurrences where status = 'live' and ends_at <= now() loop
    perform end_occurrence(occ.id);
    cnt := cnt + 1;
  end loop;
  return cnt;
end;
$function$;

create or replace function public.get_occurrence_by_join_token(_join_token text)
returns table(id uuid, starts_at timestamptz, ends_at timestamptz, status text, live_started_at timestamptz)
language plpgsql
security definer
as $function$
begin
  return query
  select wo.id, wo.starts_at, wo.ends_at, wo.status::text, wo.live_started_at
  from public.registrations r
  join public.webinar_occurrences wo on wo.id = r.occurrence_id
  where r.join_token = _join_token;
end;
$function$;
