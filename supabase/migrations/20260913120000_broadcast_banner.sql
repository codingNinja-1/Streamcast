-- Admin broadcast banner: a message shown to all logged-in users.
alter table public.app_config
  add column if not exists banner_enabled boolean not null default false,
  add column if not exists banner_message text not null default '',
  add column if not exists banner_variant text not null default 'info';

-- Guard the variant values (add only if missing, so re-runs don't error).
do $$ begin
  alter table public.app_config
    add constraint app_config_banner_variant_chk check (banner_variant in ('info','warning','success'));
exception when duplicate_object then null; end $$;

-- Extend the admin config updater with the banner fields. Return type is
-- unchanged, but the argument list grows, so drop the old signature first.
drop function if exists public.update_app_config(integer,boolean,integer,text);
create or replace function public.update_app_config(
  _pro_price_naira integer default null,
  _referral_enabled boolean default null,
  _referral_threshold integer default null,
  _referral_reward_period text default null,
  _banner_enabled boolean default null,
  _banner_message text default null,
  _banner_variant text default null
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
  if _banner_variant is not null and _banner_variant not in ('info','warning','success') then
    raise exception 'banner variant must be info, warning or success' using errcode = 'P0001';
  end if;
  update public.app_config set
    pro_price_naira        = coalesce(_pro_price_naira, pro_price_naira),
    referral_enabled       = coalesce(_referral_enabled, referral_enabled),
    referral_threshold     = coalesce(_referral_threshold, referral_threshold),
    referral_reward_period = coalesce(_referral_reward_period, referral_reward_period),
    banner_enabled         = coalesce(_banner_enabled, banner_enabled),
    banner_message         = coalesce(_banner_message, banner_message),
    banner_variant         = coalesce(_banner_variant, banner_variant),
    updated_at = now()
  where id = true
  returning * into _row;
  return _row;
end $$;
grant execute on function public.update_app_config(integer,boolean,integer,text,boolean,text,text) to authenticated;
