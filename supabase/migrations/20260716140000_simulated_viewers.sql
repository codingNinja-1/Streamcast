-- Simulated viewers: a paid, additive boost to the live viewer-count badge
-- (₦1000 per 100 viewers). Persisted per-webinar; every showing displays it
-- on top of the real presence count.
alter table public.webinars
  add column if not exists simulated_viewers integer not null default 0;

-- Atomic increment, called only from the Paystack webhook via the service role.
create or replace function public.add_simulated_viewers(_webinar_id uuid, _qty int)
returns void
language sql
security definer
set search_path = public
as $$
  update public.webinars
  set simulated_viewers = simulated_viewers + greatest(_qty, 0)
  where id = _webinar_id;
$$;

revoke execute on function public.add_simulated_viewers(uuid, int) from public, anon, authenticated;
grant execute on function public.add_simulated_viewers(uuid, int) to service_role;
