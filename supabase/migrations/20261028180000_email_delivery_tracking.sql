-- Delivery tracking from Amazon SES. Each send stores the ID SES gave the
-- email; SES then reports what happened to it (delivered, bounced, marked as
-- spam) through SNS to /api/public/hooks/ses-events, which fills these in.
--
-- delivery_status: 'delivered' | 'bounced' | 'complaint' | 'delayed'.
-- Null means no report yet (or the email didn't go through SES).

alter table public.email_jobs
  add column if not exists provider_message_id text,
  add column if not exists delivery_status text,
  add column if not exists delivery_detail text,
  add column if not exists delivery_at timestamptz;

alter table public.mail_log
  add column if not exists provider_message_id text,
  add column if not exists delivery_status text,
  add column if not exists delivery_detail text,
  add column if not exists delivery_at timestamptz;

create index if not exists idx_email_jobs_provider_message_id on public.email_jobs (provider_message_id) where provider_message_id is not null;
create index if not exists idx_mail_log_provider_message_id on public.mail_log (provider_message_id) where provider_message_id is not null;

-- Retrying failed host and admin emails from the Admin page: a failed send
-- keeps what's needed to send it again (html and send options), and the row
-- is stamped when it's retried (the retry is logged as a new row).
alter table public.mail_log
  add column if not exists resend jsonb,
  add column if not exists retried_at timestamptz;
