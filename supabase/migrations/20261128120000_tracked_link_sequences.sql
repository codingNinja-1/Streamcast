-- Email sequences per tracked link (admins only, on their own webinars).
--
-- An admin builds named sequences on the Emails page (copies of their normal
-- sequence they can then change) and saves tracked links on a webinar, each
-- with an optional sequence. Someone who registers through a link that has a
-- sequence gets that sequence instead of the host's normal one: its
-- confirmation, reminders, live-now and follow-up emails.
--
--   email_sequences        named sequence, owned by an admin
--   email_sequence_steps   its steps (same shape as email_templates)
--   tracked_links          a saved link: code, tags, optional sequence
--   registrations.tracked_link_id   which link someone registered through
--
-- enqueue_registration_emails and reschedule_registration_emails read the
-- link's steps when there is one; the email dispatcher does the same when it
-- renders an email, and skips an email the link's sequence doesn't have.

-- 1. Tables ------------------------------------------------------------------
create table if not exists public.email_sequences (
  id uuid primary key default gen_random_uuid(),
  host_id uuid not null references auth.users(id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 80),
  created_at timestamptz not null default now()
);
create index if not exists idx_email_sequences_host on public.email_sequences(host_id);

create table if not exists public.email_sequence_steps (
  id uuid primary key default gen_random_uuid(),
  sequence_id uuid not null references public.email_sequences(id) on delete cascade,
  kind text not null,
  label text,
  subject text not null,
  body text not null,
  trigger text not null default 'before_start' check (trigger in ('on_register', 'before_start', 'after_start', 'after_end')),
  offset_seconds integer not null default 0,
  enabled boolean not null default true,
  sort_order integer not null default 0,
  auto_enqueue boolean not null default true,
  is_locked boolean not null default false,
  updated_at timestamptz not null default now(),
  unique (sequence_id, kind)
);

create table if not exists public.tracked_links (
  id uuid primary key default gen_random_uuid(),
  webinar_id uuid not null references public.webinars(id) on delete cascade,
  code text not null unique check (code ~ '^[a-z0-9]{6,16}$'),
  label text not null check (char_length(btrim(label)) between 1 and 80),
  source text not null,
  medium text,
  campaign text,
  sequence_id uuid references public.email_sequences(id) on delete set null,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists idx_tracked_links_webinar on public.tracked_links(webinar_id);

alter table public.registrations
  add column if not exists tracked_link_id uuid references public.tracked_links(id) on delete set null;

-- 2. Access: admins, on their own sequences and their own webinars -------------
alter table public.email_sequences enable row level security;
alter table public.email_sequence_steps enable row level security;
alter table public.tracked_links enable row level security;

drop policy if exists "Admins manage their sequences" on public.email_sequences;
create policy "Admins manage their sequences" on public.email_sequences
  for all to authenticated
  using (host_id = auth.uid() and public.has_role(auth.uid(), 'admin'))
  with check (host_id = auth.uid() and public.has_role(auth.uid(), 'admin'));

drop policy if exists "Admins manage their sequence steps" on public.email_sequence_steps;
create policy "Admins manage their sequence steps" on public.email_sequence_steps
  for all to authenticated
  using (public.has_role(auth.uid(), 'admin') and exists (
    select 1 from public.email_sequences s where s.id = sequence_id and s.host_id = auth.uid()))
  with check (public.has_role(auth.uid(), 'admin') and exists (
    select 1 from public.email_sequences s where s.id = sequence_id and s.host_id = auth.uid()));

drop policy if exists "Admins manage links on their webinars" on public.tracked_links;
create policy "Admins manage links on their webinars" on public.tracked_links
  for all to authenticated
  using (public.has_role(auth.uid(), 'admin') and exists (
    select 1 from public.webinars w where w.id = webinar_id and w.host_id = auth.uid()))
  with check (public.has_role(auth.uid(), 'admin')
    and exists (select 1 from public.webinars w where w.id = webinar_id and w.host_id = auth.uid())
    and (sequence_id is null or exists (
      select 1 from public.email_sequences s where s.id = sequence_id and s.host_id = auth.uid())));

-- 3. New sequence = a copy of the admin's normal sequence ----------------------
create or replace function public.create_email_sequence(_name text)
returns uuid
language plpgsql security definer set search_path = public as $$
declare _id uuid;
begin
  if auth.uid() is null or not public.has_role(auth.uid(), 'admin') then
    raise exception 'Only admins can create email sequences';
  end if;
  perform public.seed_email_templates_for_host(auth.uid());
  insert into public.email_sequences (host_id, name) values (auth.uid(), btrim(_name)) returning id into _id;
  insert into public.email_sequence_steps (sequence_id, kind, label, subject, body, trigger, offset_seconds, enabled, sort_order, auto_enqueue, is_locked)
  select _id, kind, label, subject, body, trigger, offset_seconds, enabled, sort_order, auto_enqueue, is_locked
  from public.email_templates where host_id = auth.uid();
  return _id;
end $$;
revoke execute on function public.create_email_sequence(text) from public, anon;
grant execute on function public.create_email_sequence(text) to authenticated;

-- 4. Which sequence a registration follows (null = the host's normal one) ------
create or replace function public.registration_sequence(_registration_id uuid)
returns uuid
language sql stable security definer set search_path = public as $$
  select l.sequence_id
  from public.registrations r
  join public.tracked_links l on l.id = r.tracked_link_id
  where r.id = _registration_id
$$;
revoke execute on function public.registration_sequence(uuid) from public, anon, authenticated;

-- 5. Queue emails from the link's sequence when there is one --------------------
create or replace function public.enqueue_registration_emails(_registration_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  r record; starts_at timestamptz; step record; step_send_at timestamptz; _host uuid; _seq uuid;
begin
  select reg.*, w.host_id as w_host_id into r
  from public.registrations reg
  join public.webinars w on w.id = reg.webinar_id
  where reg.id = _registration_id;
  if r is null then return; end if;
  _host := r.w_host_id;
  perform public.seed_email_templates_for_host(_host);
  _seq := public.registration_sequence(r.id);

  if r.occurrence_id is not null then
    select o.starts_at into starts_at from public.webinar_occurrences o where o.id = r.occurrence_id;
  else
    select w.scheduled_at into starts_at from public.webinars w where w.id = r.webinar_id;
  end if;

  for step in
    select t.kind, t.trigger, t.offset_seconds, t.sort_order from public.email_templates t
      where _seq is null and t.host_id = _host and t.enabled = true and t.auto_enqueue = true
    union all
    select s.kind, s.trigger, s.offset_seconds, s.sort_order from public.email_sequence_steps s
      where _seq is not null and s.sequence_id = _seq and s.enabled = true and s.auto_enqueue = true
    order by sort_order
  loop
    step_send_at := case step.trigger
      when 'on_register' then now()
      when 'before_start' then starts_at - (step.offset_seconds || ' seconds')::interval
      when 'after_start' then starts_at + (step.offset_seconds || ' seconds')::interval
      else null end;
    if step_send_at is not null and (step.trigger = 'on_register' or step_send_at > now()) then
      insert into public.email_jobs (kind, registration_id, send_at, webinar_id, occurrence_id, to_email, to_name)
      values (step.kind, r.id, step_send_at, r.webinar_id, r.occurrence_id, r.email::text, r.name);
    end if;
  end loop;
end $$;

-- 6. Rescheduling follows the same sequence ------------------------------------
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
  _seq uuid;
begin
  select reg.id, reg.email, reg.name, reg.webinar_id, reg.occurrence_id, w.host_id, w.scheduled_at
    into r
    from public.registrations reg
    join public.webinars w on w.id = reg.webinar_id
    where reg.id = _registration_id;
  if r is null then return; end if;
  _seq := public.registration_sequence(r.id);

  if r.occurrence_id is not null then
    select o.starts_at into starts from public.webinar_occurrences o where o.id = r.occurrence_id;
  else
    starts := r.scheduled_at;
  end if;
  if starts is null then return; end if;

  for step in
    select t.kind, t.trigger, t.offset_seconds from public.email_templates t
      where _seq is null and t.host_id = r.host_id and t.enabled and t.auto_enqueue and t.trigger in ('before_start', 'after_start')
    union all
    select s.kind, s.trigger, s.offset_seconds from public.email_sequence_steps s
      where _seq is not null and s.sequence_id = _seq and s.enabled and s.auto_enqueue and s.trigger in ('before_start', 'after_start')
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

-- 7. Called by the registration page right after registering, with the link
-- code from the URL (?l=...). First link wins. If the link has a sequence, the
-- normal emails just queued are swapped for the link's.
create or replace function public.apply_tracked_link(_join_token text, _code text)
returns void
language plpgsql security definer set search_path = public as $$
declare
  _reg record; _link record; _sent boolean;
begin
  if _join_token is null or char_length(_join_token) < 8 or _code is null or _code !~ '^[a-z0-9]{6,16}$' then
    return;
  end if;
  select id, webinar_id, tracked_link_id into _reg from public.registrations where join_token = _join_token;
  if _reg is null or _reg.tracked_link_id is not null then return; end if;
  select id, webinar_id, sequence_id into _link from public.tracked_links where code = _code;
  if _link is null or _link.webinar_id <> _reg.webinar_id then return; end if;

  update public.registrations set tracked_link_id = _link.id where id = _reg.id;

  if _link.sequence_id is not null then
    select exists (select 1 from public.email_jobs where registration_id = _reg.id and sent_at is not null) into _sent;
    delete from public.email_jobs where registration_id = _reg.id and sent_at is null;
    perform public.enqueue_registration_emails(_reg.id);
    -- Rare: the normal confirmation already went out. Don't send a second one.
    if _sent then
      delete from public.email_jobs where registration_id = _reg.id and sent_at is null and send_at <= now();
    end if;
  end if;
end $$;
grant execute on function public.apply_tracked_link(text, text) to anon, authenticated;
