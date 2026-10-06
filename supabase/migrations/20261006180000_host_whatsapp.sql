-- Hosts' WhatsApp numbers, collected at sign-up and by a required prompt in
-- the dashboard. Kept out of public.profiles, which is world-readable.
-- consent_at records when the host agreed to be messaged on WhatsApp.

create table if not exists public.host_contacts (
  user_id uuid primary key references auth.users(id) on delete cascade,
  whatsapp text not null check (whatsapp ~ '^\+[1-9][0-9]{7,14}$'),
  consent_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.host_contacts enable row level security;
drop policy if exists "host contacts own or admin read" on public.host_contacts;
create policy "host contacts own or admin read" on public.host_contacts for select
  using (auth.uid() = user_id or public.has_role(auth.uid(), 'admin'));

-- Writes go through this function so the format check and consent stamp
-- can't be skipped. Expects E.164 (+2348031234567); the client normalises.
create or replace function public.set_my_whatsapp(_whatsapp text)
returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then
    raise exception 'Not signed in' using errcode = 'P0001';
  end if;
  if _whatsapp is null or _whatsapp !~ '^\+[1-9][0-9]{7,14}$' then
    raise exception 'Enter a valid WhatsApp number' using errcode = 'P0001';
  end if;
  insert into public.host_contacts (user_id, whatsapp, consent_at, updated_at)
  values (auth.uid(), _whatsapp, now(), now())
  on conflict (user_id) do update set whatsapp = excluded.whatsapp, updated_at = now();
end $$;
revoke execute on function public.set_my_whatsapp(text) from public, anon;
grant execute on function public.set_my_whatsapp(text) to authenticated;
