-- SMTP login editable from the Admin page. One row at most; when it's absent
-- the server falls back to the SMTP_* environment variables. Only the server
-- (service role) touches it: RLS is on with no policies, and browser roles
-- get no grants, so the password never reaches a client query.
create table if not exists public.smtp_settings (
  id boolean primary key default true check (id),
  host text not null,
  port int not null check (port between 1 and 65535),
  username text not null,
  password text not null,
  from_address text not null,
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users(id) on delete set null
);

alter table public.smtp_settings enable row level security;
revoke all on public.smtp_settings from public, anon, authenticated;
