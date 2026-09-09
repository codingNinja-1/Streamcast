-- A referral only counts toward a reward once the referred person becomes a
-- Pro subscriber (not merely signs up). We track `qualified_at` and mark it when
-- their subscription activates (called from the Paystack webhook).

alter table public.referrals add column if not exists qualified_at timestamptz;

-- Rewards now consume only QUALIFIED (referred user became Pro), unrewarded refs.
create or replace function public.process_referral_rewards(_referrer uuid)
returns integer language plpgsql security definer set search_path = public as $$
declare
  _cfg public.app_config; _pending integer; _batches integer; _i integer;
  _batch uuid; _interval interval; _ids uuid[]; _is_pro boolean;
begin
  select * into _cfg from public.app_config where id = true;
  if not coalesce(_cfg.referral_enabled, false) then return 0; end if;

  select exists(
    select 1 from public.subscriptions
    where user_id = _referrer and status in ('active','non_renewing')
  ) into _is_pro;
  if not _is_pro then return 0; end if;

  select count(*) into _pending from public.referrals
    where referrer_id = _referrer and qualified_at is not null and rewarded_at is null;
  _batches := floor(_pending / greatest(_cfg.referral_threshold, 1));
  if _batches < 1 then return 0; end if;

  _interval := case _cfg.referral_reward_period when 'week' then interval '7 days' else interval '1 month' end;

  for _i in 1.._batches loop
    _batch := gen_random_uuid();
    select array_agg(id) into _ids from (
      select id from public.referrals
      where referrer_id = _referrer and qualified_at is not null and rewarded_at is null
      order by qualified_at asc limit _cfg.referral_threshold
    ) s;
    update public.referrals set rewarded_at = now(), reward_batch = _batch where id = any(_ids);
    update public.subscriptions
      set current_period_end = greatest(coalesce(current_period_end, now()), now()) + _interval
      where user_id = _referrer;
  end loop;
  return _batches;
end $$;

-- Called when a user becomes Pro: qualifies their referral (if any) and tries
-- to reward the referrer. Runs from the webhook via the service role.
create or replace function public.qualify_referral(_referred uuid)
returns void language plpgsql security definer set search_path = public as $$
declare _referrer uuid;
begin
  update public.referrals
    set qualified_at = now()
    where referred_user_id = _referred and qualified_at is null
    returning referrer_id into _referrer;
  if _referrer is not null then
    perform public.process_referral_rewards(_referrer);
  end if;
end $$;
grant execute on function public.qualify_referral(uuid) to service_role, authenticated;

-- record_referral no longer rewards at signup (not qualified yet); it just logs.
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
end $$;

-- Summary: "pending" now means qualified-but-not-yet-rewarded (counts toward
-- the next reward); "total" is everyone referred (signed up).
-- Return type changed (added `qualified`), so drop the old signature first.
drop function if exists public.get_referral_summary();
create or replace function public.get_referral_summary()
returns table(code text, total integer, qualified integer, rewarded integer, pending integer)
language sql security definer set search_path = public as $$
  select
    (select referral_code from public.profiles where id = auth.uid()),
    coalesce(count(*), 0)::int,
    coalesce(count(*) filter (where qualified_at is not null), 0)::int,
    coalesce(count(*) filter (where rewarded_at is not null), 0)::int,
    coalesce(count(*) filter (where qualified_at is not null and rewarded_at is null), 0)::int
  from public.referrals where referrer_id = auth.uid();
$$;
grant execute on function public.get_referral_summary() to authenticated;
