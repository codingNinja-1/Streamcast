-- Accounts for Convo Bill (bill.everconvo.com), the free invoice generator.
-- Separate from Convo logins on purpose: these are not auth.users and give no
-- access to the Convo app. Visitors must have a confirmed account to download
-- or share an invoice.
--
-- Everything goes through the security-definer functions below; the tables
-- have RLS on and no policies, so the browser can't read or write them
-- directly. Passwords are bcrypt-hashed (pgcrypto). Tokens (email
-- confirmation, password reset, sessions) are random and stored only as
-- SHA-256 hashes. Emails are queued in bill_outbox and sent by the Convo app
-- (bill-mail.server.ts), which nulls the link once sent.

create table if not exists public.bill_users (
  id uuid primary key default gen_random_uuid(),
  email citext not null unique,
  name text,
  password_hash text not null,
  confirmed_at timestamptz,
  created_at timestamptz not null default now(),
  last_sign_in_at timestamptz
);

create table if not exists public.bill_tokens (
  token_hash text primary key,
  user_id uuid not null references public.bill_users(id) on delete cascade,
  kind text not null check (kind in ('confirm', 'reset', 'session')),
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);
create index if not exists bill_tokens_user_idx on public.bill_tokens (user_id, kind);

create table if not exists public.bill_outbox (
  id bigint generated always as identity primary key,
  to_email citext not null,
  to_name text,
  kind text not null check (kind in ('confirm', 'reset')),
  link text,
  created_at timestamptz not null default now(),
  sent_at timestamptz,
  error text
);
create index if not exists bill_outbox_unsent_idx on public.bill_outbox (created_at) where sent_at is null;

alter table public.bill_users enable row level security;
alter table public.bill_tokens enable row level security;
alter table public.bill_outbox enable row level security;

-- ---------------------------------------------------------------------------
-- Helpers (not callable from the browser)

create or replace function public._bill_hash(_token text)
returns text language sql immutable set search_path = public, extensions as $$
  select encode(extensions.digest(_token, 'sha256'), 'hex');
$$;

create or replace function public._bill_new_token(_user uuid, _kind text, _ttl interval)
returns text language plpgsql security definer set search_path = public, extensions as $$
declare _t text := encode(extensions.gen_random_bytes(32), 'hex');
begin
  insert into bill_tokens (token_hash, user_id, kind, expires_at) values (_bill_hash(_t), _user, _kind, now() + _ttl);
  return _t;
end $$;

-- Queue the confirmation email (one live confirm link per user).
create or replace function public._bill_send_confirm(_user uuid)
returns void language plpgsql security definer set search_path = public as $$
declare u record; _t text;
begin
  select * into u from bill_users where id = _user;
  delete from bill_tokens where user_id = _user and kind = 'confirm';
  _t := _bill_new_token(_user, 'confirm', interval '2 days');
  insert into bill_outbox (to_email, to_name, kind, link)
  values (u.email, u.name, 'confirm', 'https://bill.everconvo.com/?confirm=' || _t);
end $$;

-- A 60-day session for a confirmed user.
create or replace function public._bill_session(_user uuid)
returns table(session_token text, email text, name text)
language plpgsql security definer set search_path = public as $$
begin
  delete from bill_tokens where user_id = _user and kind = 'session' and expires_at < now();
  update bill_users set last_sign_in_at = now() where id = _user;
  return query select _bill_new_token(_user, 'session', interval '60 days'), u.email::text, u.name from bill_users u where u.id = _user;
end $$;

-- ---------------------------------------------------------------------------
-- Browser-facing functions

-- Sign up. Returns 'check_email' (a confirmation link was sent) or 'exists'
-- (a confirmed account has this email: sign in instead). An existing
-- unconfirmed account gets its password and name updated and a new link, so a
-- lost email is never a dead end.
create or replace function public.bill_sign_up(_email text, _password text, _name text default null)
returns text language plpgsql security definer set search_path = public, extensions as $$
declare _e citext := lower(btrim(_email)); _n text := nullif(btrim(_name), ''); u record; _ip text := public._client_ip();
begin
  if _e is null or char_length(_e::text) > 254 or _e::text !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
    raise exception 'Enter a valid email address' using errcode = 'P0001';
  end if;
  if _password is null or char_length(_password) < 8 or char_length(_password) > 200 then
    raise exception 'Use a password of at least 8 characters' using errcode = 'P0001';
  end if;
  if _n is not null and char_length(_n) > 120 then
    raise exception 'Name is too long' using errcode = 'P0001';
  end if;
  if _ip is not null then perform check_rate_limit('bill:signup:ip:' || _ip, 10, interval '1 hour'); end if;
  perform check_rate_limit('bill:signup:email:' || _e::text, 4, interval '1 hour');

  select * into u from bill_users where email = _e;
  if u.id is not null and u.confirmed_at is not null then
    return 'exists';
  end if;
  if u.id is null then
    insert into bill_users (email, name, password_hash) values (_e, _n, crypt(_password, gen_salt('bf', 10))) returning * into u;
  else
    update bill_users set password_hash = crypt(_password, gen_salt('bf', 10)), name = coalesce(_n, name) where id = u.id;
  end if;
  perform _bill_send_confirm(u.id);
  return 'check_email';
end $$;

-- Confirm from the emailed link; signs them in.
create or replace function public.bill_confirm(_token text)
returns table(session_token text, email text, name text)
language plpgsql security definer set search_path = public as $$
declare _uid uuid;
begin
  if _token is null or char_length(_token) <> 64 then raise exception 'This link is not valid' using errcode = 'P0001'; end if;
  delete from bill_tokens t where t.token_hash = _bill_hash(_token) and t.kind = 'confirm' and t.expires_at > now()
  returning t.user_id into _uid;
  if _uid is null then raise exception 'This link has expired or was already used. Sign in to get a new one.' using errcode = 'P0001'; end if;
  update bill_users set confirmed_at = coalesce(confirmed_at, now()) where id = _uid;
  return query select * from _bill_session(_uid);
end $$;

-- Sign in. Answers with a status rather than raising, because raising would
-- roll back the rate-limit counters (making password guessing free) and the
-- fresh confirmation email an unconfirmed account gets:
--   'ok' (with a session), 'wrong' (email or password), 'unconfirmed'.
create or replace function public.bill_sign_in(_email text, _password text)
returns table(status text, session_token text, email text, name text)
language plpgsql security definer set search_path = public, extensions as $$
declare _e citext := lower(btrim(_email)); u record; _ip text := public._client_ip();
begin
  if _ip is not null then perform check_rate_limit('bill:signin:ip:' || _ip, 30, interval '15 minutes'); end if;
  perform check_rate_limit('bill:signin:email:' || coalesce(_e::text, ''), 10, interval '15 minutes');
  select * into u from bill_users where bill_users.email = _e;
  if u.id is null or u.password_hash <> crypt(coalesce(_password, ''), u.password_hash) then
    return query select 'wrong'::text, null::text, null::text, null::text;
    return;
  end if;
  if u.confirmed_at is null then
    perform _bill_send_confirm(u.id);
    return query select 'unconfirmed'::text, null::text, u.email::text, u.name;
    return;
  end if;
  return query select 'ok'::text, s.session_token, s.email, s.name from _bill_session(u.id) s;
end $$;

-- Who is signed in (null row if the session is invalid or expired).
create or replace function public.bill_me(_session text)
returns table(email text, name text)
language sql security definer set search_path = public as $$
  select u.email::text, u.name from bill_tokens t join bill_users u on u.id = t.user_id
  where t.token_hash = _bill_hash(_session) and t.kind = 'session' and t.expires_at > now() and u.confirmed_at is not null;
$$;

create or replace function public.bill_sign_out(_session text)
returns void language sql security definer set search_path = public as $$
  delete from bill_tokens where token_hash = _bill_hash(_session) and kind = 'session';
$$;

-- Password reset: always answers the same, so it can't be used to find out
-- which emails have accounts.
create or replace function public.bill_request_reset(_email text)
returns text language plpgsql security definer set search_path = public as $$
declare _e citext := lower(btrim(_email)); u record; _t text; _ip text := public._client_ip();
begin
  if _ip is not null then perform check_rate_limit('bill:reset:ip:' || _ip, 10, interval '1 hour'); end if;
  select * into u from bill_users where email = _e;
  if u.id is not null then
    perform check_rate_limit('bill:reset:email:' || _e::text, 3, interval '1 hour');
    delete from bill_tokens where user_id = u.id and kind = 'reset';
    _t := _bill_new_token(u.id, 'reset', interval '1 hour');
    insert into bill_outbox (to_email, to_name, kind, link) values (u.email, u.name, 'reset', 'https://bill.everconvo.com/?reset=' || _t);
  end if;
  return 'check_email';
end $$;

-- Set a new password from the reset link; confirms the email (they proved
-- they own it) and signs them in. Other sessions are signed out.
create or replace function public.bill_reset_password(_token text, _password text)
returns table(session_token text, email text, name text)
language plpgsql security definer set search_path = public, extensions as $$
declare _uid uuid;
begin
  if _password is null or char_length(_password) < 8 or char_length(_password) > 200 then
    raise exception 'Use a password of at least 8 characters' using errcode = 'P0001';
  end if;
  if _token is null or char_length(_token) <> 64 then raise exception 'This link is not valid' using errcode = 'P0001'; end if;
  delete from bill_tokens t where t.token_hash = _bill_hash(_token) and t.kind = 'reset' and t.expires_at > now()
  returning t.user_id into _uid;
  if _uid is null then raise exception 'This link has expired. Ask for a new one.' using errcode = 'P0001'; end if;
  update bill_users set password_hash = crypt(_password, gen_salt('bf', 10)), confirmed_at = coalesce(confirmed_at, now()) where id = _uid;
  delete from bill_tokens where user_id = _uid and kind = 'session';
  return query select * from _bill_session(_uid);
end $$;

-- Grants: only the browser-facing functions are callable by visitors.
revoke execute on function public._bill_hash(text) from public, anon, authenticated;
revoke execute on function public._bill_new_token(uuid, text, interval) from public, anon, authenticated;
revoke execute on function public._bill_send_confirm(uuid) from public, anon, authenticated;
revoke execute on function public._bill_session(uuid) from public, anon, authenticated;
revoke execute on function public.bill_sign_up(text, text, text) from public;
revoke execute on function public.bill_confirm(text) from public;
revoke execute on function public.bill_sign_in(text, text) from public;
revoke execute on function public.bill_me(text) from public;
revoke execute on function public.bill_sign_out(text) from public;
revoke execute on function public.bill_request_reset(text) from public;
revoke execute on function public.bill_reset_password(text, text) from public;
grant execute on function public.bill_sign_up(text, text, text) to anon, authenticated;
grant execute on function public.bill_confirm(text) to anon, authenticated;
grant execute on function public.bill_sign_in(text, text) to anon, authenticated;
grant execute on function public.bill_me(text) to anon, authenticated;
grant execute on function public.bill_sign_out(text) to anon, authenticated;
grant execute on function public.bill_request_reset(text) to anon, authenticated;
grant execute on function public.bill_reset_password(text, text) to anon, authenticated;

-- ---------------------------------------------------------------------------
-- Saved invoices ("My invoices") and the business profile (details, logo,
-- bank, colour) that comes back when they sign in on another device.
-- Every function takes the session token and only touches that user's rows.

create table if not exists public.bill_invoices (
  id uuid primary key,                      -- generated in the browser, one per invoice
  user_id uuid not null references public.bill_users(id) on delete cascade,
  number text,
  client_name text,
  total numeric,
  currency text,
  issue_date date,
  data jsonb not null,                      -- the whole invoice, without the logo
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists bill_invoices_user_idx on public.bill_invoices (user_id, updated_at desc);

create table if not exists public.bill_profiles (
  user_id uuid primary key references public.bill_users(id) on delete cascade,
  data jsonb not null,
  updated_at timestamptz not null default now()
);

alter table public.bill_invoices enable row level security;
alter table public.bill_profiles enable row level security;

create or replace function public._bill_user(_session text)
returns uuid language plpgsql security definer set search_path = public as $$
declare _uid uuid;
begin
  select t.user_id into _uid from bill_tokens t join bill_users u on u.id = t.user_id
  where t.token_hash = _bill_hash(coalesce(_session, '')) and t.kind = 'session' and t.expires_at > now() and u.confirmed_at is not null;
  if _uid is null then raise exception 'Your session has ended. Sign in again.' using errcode = 'P0001'; end if;
  return _uid;
end $$;

-- Save (or update) an invoice; called after each download or share.
create or replace function public.bill_save_invoice(_session text, _id uuid, _data jsonb, _total numeric)
returns void language plpgsql security definer set search_path = public as $$
declare _uid uuid := _bill_user(_session); _issue date;
begin
  if _id is null or _data is null or jsonb_typeof(_data) <> 'object' then raise exception 'Nothing to save' using errcode = 'P0001'; end if;
  if octet_length(_data::text) > 200000 then raise exception 'This invoice is too large to save' using errcode = 'P0001'; end if;
  perform check_rate_limit('bill:save:' || _uid::text, 120, interval '1 hour');
  if (select count(*) from bill_invoices where user_id = _uid) >= 5000
     and not exists (select 1 from bill_invoices where id = _id) then
    raise exception 'You have reached the limit of saved invoices. Delete some to save more.' using errcode = 'P0001';
  end if;
  begin _issue := (_data->'meta'->>'issue')::date; exception when others then _issue := null; end;
  insert into bill_invoices (id, user_id, number, client_name, total, currency, issue_date, data)
  values (_id, _uid, left(_data->'meta'->>'number', 60), left(_data->'client'->>'name', 120), _total, left(_data->'meta'->>'currency', 3), _issue, _data)
  on conflict (id) do update
    set number = excluded.number, client_name = excluded.client_name, total = excluded.total,
        currency = excluded.currency, issue_date = excluded.issue_date, data = excluded.data, updated_at = now()
    where bill_invoices.user_id = _uid;      -- someone else's id is never overwritten
end $$;

create or replace function public.bill_list_invoices(_session text)
returns table(id uuid, number text, client_name text, total numeric, currency text, issue_date date, updated_at timestamptz)
language plpgsql security definer set search_path = public as $$
declare _uid uuid := _bill_user(_session);
begin
  return query select i.id, i.number, i.client_name, i.total, i.currency, i.issue_date, i.updated_at
  from bill_invoices i where i.user_id = _uid order by i.updated_at desc limit 500;
end $$;

create or replace function public.bill_get_invoice(_session text, _id uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare _uid uuid := _bill_user(_session); _d jsonb;
begin
  select i.data into _d from bill_invoices i where i.id = _id and i.user_id = _uid;
  if _d is null then raise exception 'Invoice not found' using errcode = 'P0001'; end if;
  return _d;
end $$;

create or replace function public.bill_delete_invoice(_session text, _id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare _uid uuid := _bill_user(_session);
begin
  delete from bill_invoices where id = _id and user_id = _uid;
end $$;

create or replace function public.bill_save_profile(_session text, _data jsonb)
returns void language plpgsql security definer set search_path = public as $$
declare _uid uuid := _bill_user(_session);
begin
  if _data is null or jsonb_typeof(_data) <> 'object' then raise exception 'Nothing to save' using errcode = 'P0001'; end if;
  if octet_length(_data::text) > 1500000 then raise exception 'Your logo is too large to save' using errcode = 'P0001'; end if;
  insert into bill_profiles (user_id, data) values (_uid, _data)
  on conflict (user_id) do update set data = excluded.data, updated_at = now();
end $$;

create or replace function public.bill_get_profile(_session text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare _uid uuid := _bill_user(_session);
begin
  return (select p.data from bill_profiles p where p.user_id = _uid);
end $$;

revoke execute on function public._bill_user(text) from public, anon, authenticated;
revoke execute on function public.bill_save_invoice(text, uuid, jsonb, numeric) from public;
revoke execute on function public.bill_list_invoices(text) from public;
revoke execute on function public.bill_get_invoice(text, uuid) from public;
revoke execute on function public.bill_delete_invoice(text, uuid) from public;
revoke execute on function public.bill_save_profile(text, jsonb) from public;
revoke execute on function public.bill_get_profile(text) from public;
grant execute on function public.bill_save_invoice(text, uuid, jsonb, numeric) to anon, authenticated;
grant execute on function public.bill_list_invoices(text) to anon, authenticated;
grant execute on function public.bill_get_invoice(text, uuid) to anon, authenticated;
grant execute on function public.bill_delete_invoice(text, uuid) to anon, authenticated;
grant execute on function public.bill_save_profile(text, jsonb) to anon, authenticated;
grant execute on function public.bill_get_profile(text) to anon, authenticated;
