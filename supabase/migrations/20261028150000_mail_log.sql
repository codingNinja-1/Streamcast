-- Every email Convo sends outside the registrant queue (email_jobs), sent or
-- failed: new-registration alerts and follow-ups to hosts, Pro billing and
-- viewer-boost emails, admin alerts, Convo Bill, SMTP tests. The server writes
-- it (service role); admins can read it from the Admin page.
create table if not exists public.mail_log (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  category text not null,
  to_email text not null,
  user_id uuid references auth.users(id) on delete set null,
  subject text,
  ok boolean not null,
  error text,
  mailbox text
);

create index if not exists idx_mail_log_created on public.mail_log (created_at desc);
create index if not exists idx_mail_log_ok_created on public.mail_log (ok, created_at desc);

alter table public.mail_log enable row level security;
revoke all on public.mail_log from public, anon;
revoke insert, update, delete on public.mail_log from authenticated;
drop policy if exists "Admins read mail log" on public.mail_log;
create policy "Admins read mail log" on public.mail_log
  for select to authenticated using (public.has_role(auth.uid(), 'admin'));
