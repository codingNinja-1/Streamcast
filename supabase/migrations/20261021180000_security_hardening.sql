-- Security hardening (audit of 21 Oct 2026). Nothing the browser sends is
-- trusted: server-only functions are closed to the public API, functions the
-- browser still calls check who is calling, and direct writes that skipped
-- the validated functions are removed.

-- 1. Server-only functions. Only our server (service role) may call these over
--    the API. They keep working when called from inside other database
--    functions, which run as the function owner.
--    - pop_due_email_jobs / mark_email_job: the reminder email queue (returned
--      registrants' emails, and could mark emails as sent so they never go out)
--    - get_user_id_by_email: told anyone whether an email has an account
--    - get_expired_free_recordings: listed other users' recording files
--    - qualify_referral / process_referral_rewards: handed out free Pro time
--    - enqueue_registration_emails: re-sent a registrant's emails
--    - start_due_occurrences / end_finished_occurrences: the scheduler's job
do $$
declare f record;
begin
  for f in
    select p.oid::regprocedure as sig
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = any (array[
      'pop_due_email_jobs', 'mark_email_job', 'get_user_id_by_email',
      'get_expired_free_recordings', 'qualify_referral', 'process_referral_rewards',
      'enqueue_registration_emails', 'start_due_occurrences', 'end_finished_occurrences'
    ])
  loop
    execute format('revoke execute on function %s from public, anon, authenticated', f.sig);
    execute format('grant execute on function %s to service_role', f.sig);
  end loop;
end $$;

-- 2. Ending a showing. Attendees' browsers end it when the video finishes, so
--    the public may only end one at (or within two minutes of) its scheduled
--    end. The host, an admin or our server can end it at any time. Before
--    this, anyone could end any live showing mid-pitch.
create or replace function public.end_occurrence(_occurrence_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  _webinar_id uuid;
  _ends_at timestamptz;
  _host uuid;
  _live_count int;
begin
  select o.webinar_id, o.ends_at, w.host_id into _webinar_id, _ends_at, _host
  from webinar_occurrences o join webinars w on w.id = o.webinar_id
  where o.id = _occurrence_id;
  if _webinar_id is null then return; end if;

  if coalesce(auth.role(), '') <> 'service_role'
     and auth.uid() is distinct from _host
     and not public.has_role(auth.uid(), 'admin')
     and _ends_at > now() + interval '2 minutes' then
    return; -- too early for anyone but the host; the scheduler ends it on time
  end if;

  update webinar_occurrences set status = 'ended' where id = _occurrence_id and status = 'live';
  select count(*) into _live_count from webinar_occurrences where webinar_id = _webinar_id and status = 'live';
  if _live_count = 0 then
    update webinars set status = 'scheduled', pay_button_enabled = false where id = _webinar_id and status = 'live';
  end if;
end;
$$;

-- 3. Starting a showing. Only a showing that is actually due can start, and
--    the webinar is only marked live when one did. Before this, anyone could
--    flip a webinar to "live" early and switch its Pay Now button off.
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
  update public.webinar_occurrences
    set status = 'live', live_started_at = starts_at
    where id = _occurrence_id and status = 'scheduled' and starts_at <= now() and ends_at > now()
    returning webinar_id, starts_at into _webinar_id, _starts;
  if _webinar_id is null then return; end if; -- not due, or already started

  update public.webinars
    set status = 'live', live_started_at = _starts, pay_button_enabled = false
    where id = _webinar_id;
end;
$$;

-- 4. Referrals are recorded for signed-in users only (anonymous calls used to
--    add junk rows).
create or replace function public.record_referral(_code text)
returns void language plpgsql security definer set search_path = public as $$
declare _referrer uuid;
begin
  if auth.uid() is null then return; end if;
  if _code is null or btrim(_code) = '' then return; end if;
  select id into _referrer from public.profiles where referral_code = upper(btrim(_code));
  if _referrer is null or _referrer = auth.uid() then return; end if;
  insert into public.referrals (referrer_id, referred_user_id)
    values (_referrer, auth.uid())
    on conflict (referred_user_id) do nothing;
end $$;

-- 5. Direct writes that skipped the validated functions.
--    Registrations go through register_for_webinar (validation, rate limits).
drop policy if exists "anyone can register for non-draft webinars" on public.registrations;

--    Chat goes through post_chat_message (join-token check, rate limit). Only
--    the host may insert directly, for the AI chat script they import.
drop policy if exists "post chat: auth user or valid registrant" on public.chat_messages;
create policy "host adds chat messages" on public.chat_messages
  for insert to authenticated
  with check (
    exists (select 1 from public.webinars w where w.id = chat_messages.webinar_id and w.host_id = auth.uid())
    and (user_id is null or user_id = auth.uid())
  );

--    Questions and polls aren't used by the app; close their open inserts.
drop policy if exists "ask: auth user or registrant" on public.questions;
drop policy if exists "vote: requires registration" on public.poll_votes;

-- 6. Simulated viewers are bought, never set by hand. Hosts could previously
--    edit the number on their own webinar for free. Purchases still work: they
--    go through add_simulated_viewers, which runs as the function owner.
create or replace function public.guard_simulated_viewers()
returns trigger language plpgsql as $$
begin
  if current_user in ('anon', 'authenticated')
     and coalesce(new.simulated_viewers, 0) is distinct from
         (case when tg_op = 'UPDATE' then coalesce(old.simulated_viewers, 0) else 0 end) then
    raise exception 'Simulated viewers can only be added by purchase.' using errcode = 'P0001';
  end if;
  return new;
end $$;
drop trigger if exists trg_guard_simulated_viewers on public.webinars;
create trigger trg_guard_simulated_viewers
  before insert or update of simulated_viewers on public.webinars
  for each row execute function public.guard_simulated_viewers();

-- 7. Storage. Handouts: only the webinar's host may upload into its folder,
--    25 MB max (as the app already says). Recordings are written by the server
--    only, so signed-in users can no longer upload or list files there.
update storage.buckets set file_size_limit = 26214400 where id = 'handouts';
drop policy if exists "handouts upload" on storage.objects;
create policy "handouts upload" on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'handouts'
    and exists (
      select 1 from public.webinars w
      where w.id::text = (storage.foldername(name))[1] and w.host_id = auth.uid()
    )
  );
drop policy if exists "authenticated_upload_recordings" on storage.objects;
drop policy if exists "authenticated_read_recordings" on storage.objects;
