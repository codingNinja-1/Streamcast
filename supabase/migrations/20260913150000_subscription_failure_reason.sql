-- Store Paystack's decline reason for a failed subscription payment, so the
-- admin payment-issues panel can show the real cause (e.g. "Insufficient
-- funds") instead of a generic message. Populated by the invoice.payment_failed
-- webhook and cleared on the next successful charge.
alter table public.subscriptions
  add column if not exists last_failure_reason text,
  add column if not exists last_failure_at timestamptz;
