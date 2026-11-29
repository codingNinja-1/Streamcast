-- Send the "after the webinar ends" emails (the follow-up with the replay
-- link, and any custom after-end emails) when a session actually ends.
--
-- These were queued by start_occurrence until 20260716120000_concurrent_showings
-- rewrote it without that step, and enqueue_registration_emails never queues
-- after_end steps (it can't know when a session will end). So no follow-up
-- email has gone out since. This queues them on the live -> ended change of a
-- showing (automated) or of a one-off webinar, whichever code path ends it:
-- the schedule, the host leaving the room, or an admin ending the session.
-- Only sessions ending from now on: nothing is sent for past sessions.

create or replace function public.queue_after_end_emails(_webinar_id uuid, _occurrence_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.email_jobs (kind, registration_id, send_at, webinar_id, occurrence_id, to_email, to_name)
  select step.kind, r.id, now() + make_interval(secs => greatest(0, coalesce(step.offset_seconds, 0))),
         r.webinar_id, r.occurrence_id, r.email::text, r.name
  from public.registrations r
  join public.webinars w on w.id = r.webinar_id
  cross join lateral (select public.registration_sequence(r.id) as seq) s
  cross join lateral (
    -- The registrant's link sequence replaces the host's emails, as at registration.
    select t.kind, t.offset_seconds from public.email_templates t
      where s.seq is null and t.host_id = w.host_id and t.enabled and t.trigger = 'after_end'
    union all
    select q.kind, q.offset_seconds from public.email_sequence_steps q
      where s.seq is not null and q.sequence_id = s.seq and q.enabled and q.trigger = 'after_end'
  ) step
  where r.webinar_id = _webinar_id
    and r.occurrence_id is not distinct from _occurrence_id
    and not exists (
      select 1 from public.email_jobs j
      where j.registration_id = r.id and j.kind = step.kind and j.sent_at is null
    );
end;
$$;
revoke execute on function public.queue_after_end_emails(uuid, uuid) from public, anon, authenticated;

-- Automated webinars: a showing ends.
create or replace function public.trg_occurrence_ended_emails()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  perform public.queue_after_end_emails(new.webinar_id, new.id);
  return null;
end;
$$;

drop trigger if exists occurrence_ended_emails on public.webinar_occurrences;
create trigger occurrence_ended_emails
  after update of status on public.webinar_occurrences
  for each row
  when (old.status = 'live' and new.status = 'ended')
  execute function public.trg_occurrence_ended_emails();

-- One-off webinars: the webinar itself goes from live to ended.
create or replace function public.trg_webinar_ended_emails()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if not coalesce(new.is_automated, false) then
    perform public.queue_after_end_emails(new.id, null);
  end if;
  return null;
end;
$$;

drop trigger if exists webinar_ended_emails on public.webinars;
create trigger webinar_ended_emails
  after update of status on public.webinars
  for each row
  when (old.status = 'live' and new.status = 'ended')
  execute function public.trg_webinar_ended_emails();
