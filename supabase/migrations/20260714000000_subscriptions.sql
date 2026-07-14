-- Subscriptions: Free/Pro plan billing via Paystack.
create type public.subscription_status as enum
  ('active', 'non_renewing', 'attention', 'cancelled', 'expired');

create table public.subscriptions (
  id                          uuid primary key default gen_random_uuid(),
  user_id                     uuid not null unique references auth.users(id) on delete cascade,
  plan                        text not null default 'pro' check (plan in ('pro')),
  status                      public.subscription_status not null default 'active',
  paystack_customer_code      text,
  paystack_subscription_code  text,
  paystack_email_token        text,
  paystack_plan_code          text,
  current_period_end          timestamptz,
  cancel_at_period_end        boolean not null default false,
  last_transaction_reference  text,
  created_at                  timestamptz not null default now(),
  updated_at                  timestamptz not null default now()
);

alter table public.subscriptions enable row level security;

create policy "users can view own subscription"
  on public.subscriptions for select using (auth.uid() = user_id);
-- No insert/update/delete policies for authenticated users — all writes happen
-- via the service role (checkout init + Paystack webhook), same as email_jobs.

create index idx_subscriptions_user on public.subscriptions(user_id);
create index idx_subscriptions_status on public.subscriptions(status);
create unique index idx_subscriptions_paystack_sub_code on public.subscriptions(paystack_subscription_code)
  where paystack_subscription_code is not null;
create unique index idx_subscriptions_paystack_customer_code on public.subscriptions(paystack_customer_code)
  where paystack_customer_code is not null;

create trigger trg_subscriptions_updated before update on public.subscriptions
  for each row execute function public.set_updated_at();

-- Free tier = no row, or no row with an unexpired active/non_renewing status.
-- The date check makes expiry self-enforcing — no cron needs to flip status
-- when a period lapses; 'non_renewing' (host canceled) still counts as Pro
-- until current_period_end passes.
create or replace function public.get_user_plan(_user_id uuid)
returns text
language sql stable security definer set search_path = public
as $$
  select coalesce(
    (
      select 'pro' from public.subscriptions
      where user_id = _user_id
        and status in ('active', 'non_renewing')
        and (current_period_end is null or current_period_end > now())
      order by current_period_end desc nulls last
      limit 1
    ),
    'free'
  )
$$;

grant execute on function public.get_user_plan(uuid) to authenticated, anon;

-- Resolves a Paystack webhook payload's customer email back to a Supabase
-- user_id — needed because subscription.create/disable events carry
-- customer.email, not the metadata.user_id we set at checkout time.
create or replace function public.get_user_id_by_email(_email text)
returns uuid
language sql stable security definer set search_path = public
as $$
  select id from auth.users where email = _email limit 1
$$;

grant execute on function public.get_user_id_by_email(text) to service_role;
