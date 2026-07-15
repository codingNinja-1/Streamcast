-- Revenue ledger, written by the Paystack webhook on every successful charge.
-- Paystack's list-transactions API can't reliably attribute transactions to
-- this app (shared accounts mix in unrelated transactions), so we record our
-- own at charge.success time — exact, and covers auto-renewals.
create table public.billing_transactions (
  id              uuid primary key default gen_random_uuid(),
  reference       text not null unique,
  user_id         uuid references auth.users(id) on delete set null,
  customer_email  text,
  amount_kobo     integer not null,
  currency        text not null default 'NGN',
  channel         text,
  paid_at         timestamptz,
  created_at      timestamptz not null default now()
);

alter table public.billing_transactions enable row level security;

create policy "admins can view billing transactions"
  on public.billing_transactions for select
  using (public.has_role(auth.uid(), 'admin'));
-- Writes happen via the service role (webhook) only.

create index idx_billing_transactions_paid_at on public.billing_transactions(paid_at desc);
