-- A webinar switched from automated (daily showings) to a one-off session kept
-- its future showings. The scheduler started them anyway, and starting a
-- showing sets the webinar itself live with that showing's start time, so a
-- one-off webinar went live — and played its video — on the old daily
-- schedule, days before its real date.
--
-- 1. Showings only ever start for automated webinars.
-- 2. Switching a webinar to one-off ends its scheduled showings that nobody
--    registered for, and drops a start time left from an earlier showing.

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
      and wo.status = 'scheduled' and wo.starts_at <= now() and wo.ends_at > now()
    returning wo.webinar_id, wo.starts_at into _webinar_id, _starts;
  if _webinar_id is null then return; end if; -- not due, already started, or not automated

  update public.webinars
    set status = 'live', live_started_at = _starts, pay_button_enabled = false
    where id = _webinar_id;
end;
$$;

create or replace function public.tidy_showings_on_one_off()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.webinar_occurrences wo
    set status = 'ended'
    where wo.webinar_id = new.id
      and wo.status = 'scheduled'
      and not exists (select 1 from public.registrations r where r.occurrence_id = wo.id);
  if new.status <> 'live' then
    new.live_started_at := null;
  end if;
  return new;
end;
$$;

revoke execute on function public.tidy_showings_on_one_off() from public, anon, authenticated;

drop trigger if exists trg_tidy_showings_on_one_off on public.webinars;
create trigger trg_tidy_showings_on_one_off
  before update of is_automated on public.webinars
  for each row
  when (old.is_automated and not new.is_automated)
  execute function public.tidy_showings_on_one_off();

-- Already-switched webinars: drop the leftover start time unless live now.
update public.webinars
  set live_started_at = null
  where not is_automated and status <> 'live' and live_started_at is not null;
