-- Pay-by-transfer Pro: a one-off Paystack payment (any channel, incl. bank
-- transfer/USSD) that grants Pro for a fixed period with no auto-renewal.
-- 'card' rows are Paystack subscriptions; 'transfer' rows are prepaid periods
-- that the tick job reminds about and expires.
alter table public.subscriptions
  add column if not exists payment_method text not null default 'card'
    check (payment_method in ('card', 'transfer')),
  add column if not exists renewal_reminder_sent_at timestamptz;

create index if not exists idx_subscriptions_transfer_period
  on public.subscriptions(current_period_end)
  where payment_method = 'transfer';
