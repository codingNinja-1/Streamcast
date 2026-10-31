-- Moving a one-off webinar's start time left its registrants' reminders on
-- the old schedule: a webinar moved from 31 Oct to 1 Nov still sent "starts in
-- 1 hour" on 31 Oct. Now, when scheduled_at changes, every registrant's
-- time-based emails are recalculated from the host's sequence, the same way
-- enqueue_registration_emails sets them at registration:
--   * a queued email moves to its new time, or is dropped if that time has
--     passed (a "starts in 24 hours" email is wrong once the start is closer);
--   * an email already sent for the old time is queued again for the new time
--     when that's still ahead, so people get a reminder with the right date.
-- Confirmations (on_register) and one-off custom emails are left alone.
-- Automated webinars keep their own per-showing times and aren't touched.

create or replace function public.reschedule_webinar_emails(_webinar_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  w record;
  r record;
  step record;
  desired timestamptz;
begin
  select id, host_id, scheduled_at, is_automated into w from public.webinars where id = _webinar_id;
  if w is null or w.is_automated or w.scheduled_at is null then return; end if;

  for step in
    select kind, trigger, offset_seconds from public.email_templates
    where host_id = w.host_id and enabled and auto_enqueue and trigger in ('before_start', 'after_start')
  loop
    for r in
      select id, email, name from public.registrations
      where webinar_id = w.id and occurrence_id is null
    loop
      desired := case step.trigger
        when 'before_start' then w.scheduled_at - (step.offset_seconds || ' seconds')::interval
        else w.scheduled_at + (step.offset_seconds || ' seconds')::interval
      end;

      if desired <= now() then
        delete from public.email_jobs
          where registration_id = r.id and kind = step.kind and sent_at is null;
        continue;
      end if;

      update public.email_jobs
        set send_at = desired, attempts = 0, error = null
        where registration_id = r.id and kind = step.kind and sent_at is null;

      if not found and not exists (
        select 1 from public.email_jobs
        where registration_id = r.id and kind = step.kind and sent_at is not null and send_at = desired
      ) then
        insert into public.email_jobs (kind, registration_id, send_at, webinar_id, occurrence_id, to_email, to_name)
        values (step.kind, r.id, desired, w.id, null, r.email::text, r.name);
      end if;
    end loop;
  end loop;
end;
$$;

revoke execute on function public.reschedule_webinar_emails(uuid) from public, anon, authenticated;

create or replace function public.reschedule_emails_on_time_change()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  perform public.reschedule_webinar_emails(new.id);
  return new;
end;
$$;

revoke execute on function public.reschedule_emails_on_time_change() from public, anon, authenticated;

drop trigger if exists trg_reschedule_emails_on_time_change on public.webinars;
create trigger trg_reschedule_emails_on_time_change
  after update of scheduled_at on public.webinars
  for each row
  when (new.scheduled_at is distinct from old.scheduled_at and not new.is_automated)
  execute function public.reschedule_emails_on_time_change();
