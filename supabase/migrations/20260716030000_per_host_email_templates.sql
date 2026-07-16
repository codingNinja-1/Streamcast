-- Per-host email templates. Previously email_templates was a single global
-- set (PK = kind) that ANY authenticated host could edit, changing the emails
-- every tenant sends. Now each host owns their own copy; the original rows
-- (host_id NULL) become shared defaults each host is seeded from on demand.

-- 1. Schema: add host_id and move to a surrogate PK so a kind can repeat per host.
alter table public.email_templates
  add column if not exists host_id uuid references auth.users(id) on delete cascade;

do $$
declare _pk text;
begin
  if not exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'email_templates' and column_name = 'id'
  ) then
    alter table public.email_templates add column id uuid not null default gen_random_uuid();
  end if;

  select constraint_name into _pk from information_schema.table_constraints
    where table_schema = 'public' and table_name = 'email_templates' and constraint_type = 'PRIMARY KEY'
    limit 1;
  if _pk is not null then
    execute 'alter table public.email_templates drop constraint ' || quote_ident(_pk);
  end if;
  alter table public.email_templates add constraint email_templates_pkey primary key (id);
end $$;

create unique index if not exists email_templates_host_kind
  on public.email_templates(host_id, kind) where host_id is not null;
create unique index if not exists email_templates_default_kind
  on public.email_templates(kind) where host_id is null;
create index if not exists idx_email_templates_host on public.email_templates(host_id);

-- 2. RLS: hosts read the shared defaults + their own rows; write only their own.
drop policy if exists "Authenticated users can view email templates" on public.email_templates;
drop policy if exists "Authenticated users can update email templates" on public.email_templates;
drop policy if exists "Authenticated users can insert email templates" on public.email_templates;
drop policy if exists "Authenticated users can delete email templates" on public.email_templates;

create policy "view own or default templates" on public.email_templates for select to authenticated
  using (host_id is null or host_id = auth.uid());
create policy "insert own templates" on public.email_templates for insert to authenticated
  with check (host_id = auth.uid());
create policy "update own templates" on public.email_templates for update to authenticated
  using (host_id = auth.uid()) with check (host_id = auth.uid());
create policy "delete own templates" on public.email_templates for delete to authenticated
  using (host_id = auth.uid() and not is_locked);

-- 3. Copy the NULL defaults into per-host rows the first time a host needs them.
create or replace function public.seed_email_templates_for_host(_host uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if _host is null then return; end if;
  if exists (select 1 from public.email_templates where host_id = _host) then return; end if;
  insert into public.email_templates (host_id, kind, label, subject, body, trigger, offset_seconds, enabled, sort_order, auto_enqueue, is_locked)
  select _host, kind, label, subject, body, trigger, offset_seconds, enabled, sort_order, auto_enqueue, is_locked
  from public.email_templates where host_id is null;
end $$;
revoke execute on function public.seed_email_templates_for_host(uuid) from public, anon;
grant execute on function public.seed_email_templates_for_host(uuid) to authenticated, service_role;

-- 4. enqueue over the webinar host's own sequence (seeding it if needed).
create or replace function public.enqueue_registration_emails(_registration_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  r record; starts_at timestamptz; step record; step_send_at timestamptz; _host uuid;
begin
  select reg.*, w.host_id as w_host_id into r
  from public.registrations reg
  join public.webinars w on w.id = reg.webinar_id
  where reg.id = _registration_id;
  if r is null then return; end if;
  _host := r.w_host_id;
  perform public.seed_email_templates_for_host(_host);

  if r.occurrence_id is not null then
    select o.starts_at into starts_at from public.webinar_occurrences o where o.id = r.occurrence_id;
  else
    select w.scheduled_at into starts_at from public.webinars w where w.id = r.webinar_id;
  end if;

  for step in
    select * from public.email_templates
    where host_id = _host and enabled = true and auto_enqueue = true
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
