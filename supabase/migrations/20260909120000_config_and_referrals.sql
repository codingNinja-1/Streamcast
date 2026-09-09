-- ============================================================================
-- App config (admin-editable) + reward-based referral system
-- ============================================================================

-- ---- Single-row app config: Pro price + referral program settings ----------
create table if not exists public.app_config (
  id boolean primary key default true,
  pro_price_naira integer not null default 5000 check (pro_price_naira >= 0),
  referral_enabled boolean not null default false,
  referral_threshold integer not null default 5 check (referral_threshold >= 1),
  referral_reward_period text not null default 'month' check (referral_reward_period in ('week','month')),
  updated_at timestamptz not null default now(),
  constraint app_config_singleton check (id = true)
);
insert into public.app_config (id) values (true) on conflict (id) do nothing;

alter table public.app_config enable row level security;
-- Price is shown on public pages, so the row is world-readable; writes go
-- through the admin-only RPC below (no direct UPDATE policy).
drop policy if exists "anyone can read app_config" on public.app_config;
create policy "anyone can read app_config" on public.app_config for select using (true);

create or replace function public.update_app_config(
  _pro_price_naira integer default null,
  _referral_enabled boolean default null,
  _referral_threshold integer default null,
  _referral_reward_period text default null
) returns public.app_config
language plpgsql security definer set search_path = public as $$
declare _row public.app_config;
begin
  if not public.has_role(auth.uid(), 'admin') then
    raise exception 'Not authorized' using errcode = 'P0001';
  end if;
  if _referral_reward_period is not null and _referral_reward_period not in ('week','month') then
    raise exception 'reward period must be week or month' using errcode = 'P0001';
  end if;
  update public.app_config set
    pro_price_naira        = coalesce(_pro_price_naira, pro_price_naira),
    referral_enabled       = coalesce(_referral_enabled, referral_enabled),
    referral_threshold     = coalesce(_referral_threshold, referral_threshold),
    referral_reward_period = coalesce(_referral_reward_period, referral_reward_period),
    updated_at = now()
  where id = true
  returning * into _row;
  return _row;
end $$;
grant execute on function public.update_app_config(integer,boolean,integer,text) to authenticated;

-- ---- Referral codes on profiles --------------------------------------------
alter table public.profiles add column if not exists referral_code text unique;
-- Backfill existing users with a short, URL-safe code.
update public.profiles
  set referral_code = upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8))
  where referral_code is null;
-- New profiles auto-get a code (handle_new_user doesn't set it → default fires).
alter table public.profiles
  alter column referral_code set default upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8));

-- ---- Referral tracking ------------------------------------------------------
create table if not exists public.referrals (
  id uuid primary key default gen_random_uuid(),
  referrer_id uuid not null references auth.users(id) on delete cascade,
  referred_user_id uuid not null unique references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  rewarded_at timestamptz,        -- set when this referral was consumed by a reward
  reward_batch uuid               -- groups the referrals consumed by one reward grant
);
create index if not exists referrals_referrer_idx on public.referrals(referrer_id);

alter table public.referrals enable row level security;
drop policy if exists "view own referrals" on public.referrals;
create policy "view own referrals" on public.referrals for select
  using (auth.uid() = referrer_id or public.has_role(auth.uid(), 'admin'));

-- Called by a freshly signed-up user with the referrer's code. SECURITY DEFINER
-- so it can insert despite RLS; guards against self-referral and double-count.
create or replace function public.record_referral(_code text)
returns void language plpgsql security definer set search_path = public as $$
declare _referrer uuid;
begin
  if _code is null or btrim(_code) = '' then return; end if;
  select id into _referrer from public.profiles where referral_code = upper(btrim(_code));
  if _referrer is null or _referrer = auth.uid() then return; end if;
  insert into public.referrals (referrer_id, referred_user_id)
    values (_referrer, auth.uid())
    on conflict (referred_user_id) do nothing;
  -- Try to grant a reward immediately (no-op while the program is disabled).
  perform public.process_referral_rewards(_referrer);
end $$;
grant execute on function public.record_referral(text) to authenticated;

-- The signed-in user's own referral code + counts (for the "refer & earn" card).
create or replace function public.get_referral_summary()
returns table(code text, total integer, rewarded integer, pending integer)
language sql security definer set search_path = public as $$
  select
    (select referral_code from public.profiles where id = auth.uid()),
    coalesce(count(*), 0)::int,
    coalesce(count(*) filter (where rewarded_at is not null), 0)::int,
    coalesce(count(*) filter (where rewarded_at is null), 0)::int
  from public.referrals where referrer_id = auth.uid();
$$;
grant execute on function public.get_referral_summary() to authenticated;

-- Grant free time for each full batch of `threshold` unrewarded referrals by
-- extending the referrer's subscription period. No-op when the program is off
-- or the referrer is below threshold / not a Pro subscriber.
create or replace function public.process_referral_rewards(_referrer uuid)
returns integer language plpgsql security definer set search_path = public as $$
declare
  _cfg public.app_config;
  _pending integer;
  _batches integer;
  _i integer;
  _batch uuid;
  _interval interval;
  _ids uuid[];
  _is_pro boolean;
begin
  select * into _cfg from public.app_config where id = true;
  if not coalesce(_cfg.referral_enabled, false) then return 0; end if;

  -- Only Pro subscribers earn the reward.
  select exists(
    select 1 from public.subscriptions
    where user_id = _referrer and status in ('active','non_renewing')
  ) into _is_pro;
  if not _is_pro then return 0; end if;

  select count(*) into _pending from public.referrals
    where referrer_id = _referrer and rewarded_at is null;
  _batches := floor(_pending / greatest(_cfg.referral_threshold, 1));
  if _batches < 1 then return 0; end if;

  _interval := case _cfg.referral_reward_period when 'week' then interval '7 days' else interval '1 month' end;

  for _i in 1.._batches loop
    _batch := gen_random_uuid();
    select array_agg(id) into _ids from (
      select id from public.referrals
      where referrer_id = _referrer and rewarded_at is null
      order by created_at asc limit _cfg.referral_threshold
    ) s;
    update public.referrals set rewarded_at = now(), reward_batch = _batch where id = any(_ids);
    update public.subscriptions
      set current_period_end = greatest(coalesce(current_period_end, now()), now()) + _interval
      where user_id = _referrer;
  end loop;
  return _batches;
end $$;
grant execute on function public.process_referral_rewards(uuid) to authenticated;
