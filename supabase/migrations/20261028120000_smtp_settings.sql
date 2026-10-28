-- SMTP logins editable from the Admin page, one row per mailbox: 'main'
-- (hello@: confirmations and reminders) and 'nurture' (the personal mailbox
-- follow-up emails come from). A mailbox with no row falls back to the SMTP_*
-- environment variables. Only the server (service role) touches it: RLS is on
-- with no policies, and browser roles get no grants, so passwords never reach
-- a client query.
create table if not exists public.smtp_settings (
  account text primary key check (account in ('main', 'nurture')),
  host text not null,
  port int not null check (port between 1 and 65535),
  username text not null,
  password text not null,
  from_address text, -- main only; follow-ups are sent as the mailbox itself
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users(id) on delete set null
);

alter table public.smtp_settings enable row level security;
revoke all on public.smtp_settings from public, anon, authenticated;
