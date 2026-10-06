-- Follow-up ("nurture") emails to hosts who signed up but aren't on Pro.
-- Sent by the tick job; content lives in src/lib/nurture-emails.ts.

-- Admin switch. Off by default. nurture_started_at is set the first time it's
-- switched on: accounts older than that start the sequence from that moment
-- rather than being treated as already days into it.
alter table public.app_config
  add column if not exists nurture_enabled boolean not null default false,
  add column if not exists nurture_started_at timestamptz;

create or replace function public.update_nurture_enabled(_enabled boolean)
returns public.app_config
language plpgsql security definer set search_path = public as $$
declare _row public.app_config;
begin
  if not public.has_role(auth.uid(), 'admin') then
    raise exception 'Not authorized' using errcode = 'P0001';
  end if;
  update public.app_config set
    nurture_enabled = _enabled,
    nurture_started_at = case when _enabled then coalesce(nurture_started_at, now()) else nurture_started_at end,
    updated_at = now()
  where id = true
  returning * into _row;
  return _row;
end $$;
grant execute on function public.update_nurture_enabled(boolean) to authenticated;

-- One row per email sent. The unique key is the send claim: an overlapping
-- tick can't send the same step twice.
create table if not exists public.nurture_sends (
  user_id uuid not null references auth.users(id) on delete cascade,
  step int not null,
  sent_at timestamptz not null default now(),
  primary key (user_id, step)
);
alter table public.nurture_sends enable row level security;
drop policy if exists "nurture sends admin read" on public.nurture_sends;
create policy "nurture sends admin read" on public.nurture_sends for select
  using (public.has_role(auth.uid(), 'admin'));

-- People who unsubscribed from follow-up emails. Written by the unsubscribe
-- endpoint with the service role. Transactional emails are unaffected.
create table if not exists public.email_opt_outs (
  user_id uuid primary key references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);
alter table public.email_opt_outs enable row level security;
drop policy if exists "opt outs admin read" on public.email_opt_outs;
create policy "opt outs admin read" on public.email_opt_outs for select
  using (public.has_role(auth.uid(), 'admin'));
