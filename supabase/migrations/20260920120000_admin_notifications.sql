-- Admin notification centre: in-app notifications (new signups, payments, …)
-- that also get emailed to admins, and auto-expire after 30 days.

create table if not exists public.notifications (
  id uuid primary key default gen_random_uuid(),
  type text not null,                 -- 'new_user' | 'payment' | ...
  title text not null,
  body text,
  metadata jsonb,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default (now() + interval '30 days'),
  read_at timestamptz,
  email_sent boolean not null default false,
  email_sent_at timestamptz
);
create index if not exists notifications_created_idx on public.notifications (created_at desc);

alter table public.notifications enable row level security;
drop policy if exists "admins read notifications" on public.notifications;
create policy "admins read notifications" on public.notifications for select
  using (public.has_role(auth.uid(), 'admin'));
drop policy if exists "admins update notifications" on public.notifications;
create policy "admins update notifications" on public.notifications for update
  using (public.has_role(auth.uid(), 'admin')) with check (public.has_role(auth.uid(), 'admin'));

-- Fire an in-app notification whenever a new auth user is created. Wrapped so a
-- notification failure can never block signup.
create or replace function public.notify_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  begin
    insert into public.notifications (type, title, body, metadata)
    values ('new_user', 'New signup', coalesce(new.email, 'A new user signed up'),
            jsonb_build_object('user_id', new.id, 'email', new.email));
  exception when others then null;
  end;
  return new;
end $$;
drop trigger if exists on_auth_user_created_notify on auth.users;
create trigger on_auth_user_created_notify
  after insert on auth.users
  for each row execute function public.notify_new_user();

-- Mark notifications read (all, or a specific set). Admin only.
create or replace function public.mark_notifications_read(_ids uuid[] default null)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.has_role(auth.uid(), 'admin') then
    raise exception 'Not authorized' using errcode = 'P0001';
  end if;
  update public.notifications set read_at = now()
    where read_at is null and (_ids is null or id = any(_ids));
end $$;
grant execute on function public.mark_notifications_read(uuid[]) to authenticated;
