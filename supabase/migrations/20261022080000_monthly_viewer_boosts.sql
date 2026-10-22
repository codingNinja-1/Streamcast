-- Viewer boosts become monthly: each purchase adds viewers for 30 days.
--
-- Before: a purchase added to webinars.simulated_viewers permanently.
-- Now: every purchase is a row in viewer_boosts with its own end date, and
-- webinars.simulated_viewers is the cached total of boosts still running (the
-- live room keeps reading that column unchanged). The /tick job refreshes the
-- totals and emails hosts before and when a boost ends.

create table if not exists public.viewer_boosts (
  id uuid primary key default gen_random_uuid(),
  webinar_id uuid not null references public.webinars(id) on delete cascade,
  host_id uuid not null,
  quantity integer not null check (quantity > 0),
  starts_at timestamptz not null default now(),
  expires_at timestamptz not null,
  -- 'purchase' (paid, 30 days) or 'legacy' (bought before boosts were monthly).
  source text not null default 'purchase' check (source in ('purchase', 'legacy')),
  reminder_sent_at timestamptz,
  ended_notified_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists viewer_boosts_webinar_expires_idx on public.viewer_boosts (webinar_id, expires_at);
create index if not exists viewer_boosts_expires_idx on public.viewer_boosts (expires_at);

alter table public.viewer_boosts enable row level security;

-- Hosts see their own boosts (and admins all); nobody writes from the browser.
drop policy if exists "Hosts read own viewer boosts" on public.viewer_boosts;
create policy "Hosts read own viewer boosts" on public.viewer_boosts
  for select to authenticated
  using (host_id = auth.uid() or public.has_role(auth.uid(), 'admin'));

-- Recompute the cached total for one webinar, or for every webinar whose total
-- is out of date (boost started or ended). Returns how many rows changed.
create or replace function public.refresh_simulated_viewers(_webinar_id uuid default null)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  changed integer;
begin
  with active as (
    select vb.webinar_id, sum(vb.quantity)::int as total
    from viewer_boosts vb
    where vb.starts_at <= now() and vb.expires_at > now()
      and (_webinar_id is null or vb.webinar_id = _webinar_id)
    group by vb.webinar_id
  )
  update webinars w
  set simulated_viewers = coalesce(a.total, 0)
  from (
    select w2.id, a2.total
    from webinars w2
    left join active a2 on a2.webinar_id = w2.id
    where (_webinar_id is null or w2.id = _webinar_id)
      and (w2.simulated_viewers <> 0 or a2.total is not null)
  ) a
  where w.id = a.id and w.simulated_viewers is distinct from coalesce(a.total, 0);
  get diagnostics changed = row_count;
  return changed;
end;
$$;

-- A paid purchase: viewers for the next 30 days. Same name and arguments as
-- before, so the Paystack webhook and the return-from-checkout check keep
-- working unchanged (both already guard against crediting a payment twice).
create or replace function public.add_simulated_viewers(_webinar_id uuid, _qty int)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if _qty is null or _qty <= 0 then return; end if;
  insert into viewer_boosts (webinar_id, host_id, quantity, expires_at, source)
  select w.id, w.host_id, _qty, now() + interval '30 days', 'purchase'
  from webinars w where w.id = _webinar_id;
  perform refresh_simulated_viewers(_webinar_id);
end;
$$;

-- Boosts bought before this change were sold as permanent: they keep running
-- for 10 more days from today, then end like any other boost.
insert into public.viewer_boosts (webinar_id, host_id, quantity, starts_at, expires_at, source)
select w.id, w.host_id, w.simulated_viewers, w.created_at, now() + interval '10 days', 'legacy'
from public.webinars w
where w.simulated_viewers > 0
  and not exists (select 1 from public.viewer_boosts vb where vb.webinar_id = w.id and vb.source = 'legacy');

revoke execute on function public.add_simulated_viewers(uuid, int) from public, anon, authenticated;
revoke execute on function public.refresh_simulated_viewers(uuid) from public, anon, authenticated;
grant execute on function public.add_simulated_viewers(uuid, int) to service_role;
grant execute on function public.refresh_simulated_viewers(uuid) to service_role;
