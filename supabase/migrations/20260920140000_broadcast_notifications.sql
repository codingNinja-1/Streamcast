-- Per-recipient notifications. A notification is visible to:
--   * the user in user_id (personal: "new registration on your webinar", "your
--     payment"), or
--   * everyone, when user_id is null and type = 'broadcast', or
--   * admins, when user_id is null and it's an admin-wide event (new signup,
--     platform payment).
-- Read state is tracked per user. Notifications still expire after 30 days.

alter table public.notifications add column if not exists user_id uuid references auth.users(id) on delete cascade;
create index if not exists notifications_user_idx on public.notifications (user_id, created_at desc);

-- Visibility policy (direct reads; the panel uses get_my_notifications below).
drop policy if exists "admins read notifications" on public.notifications;
drop policy if exists "read notifications" on public.notifications;
create policy "read notifications" on public.notifications for select using (
  user_id = auth.uid()
  or (user_id is null and type = 'broadcast')
  or (user_id is null and public.has_role(auth.uid(), 'admin'))
);

-- Per-user read state.
create table if not exists public.notification_reads (
  user_id uuid not null references auth.users(id) on delete cascade,
  notification_id uuid not null references public.notifications(id) on delete cascade,
  read_at timestamptz not null default now(),
  primary key (user_id, notification_id)
);
alter table public.notification_reads enable row level security;
drop policy if exists "own reads select" on public.notification_reads;
create policy "own reads select" on public.notification_reads for select using (auth.uid() = user_id);

-- Which notifications the current user may see (shared by the two functions).
create or replace function public.can_see_notification(_user_id uuid, _type text) returns boolean
language sql stable set search_path = public as $$
  select _user_id = auth.uid()
    or (_user_id is null and _type = 'broadcast')
    or (_user_id is null and public.has_role(auth.uid(), 'admin'));
$$;

create or replace function public.get_my_notifications()
returns table(id uuid, type text, title text, body text, created_at timestamptz, read boolean)
language sql security definer set search_path = public as $$
  select n.id, n.type, n.title, n.body, n.created_at,
    exists(select 1 from public.notification_reads r where r.user_id = auth.uid() and r.notification_id = n.id) as read
  from public.notifications n
  where n.expires_at > now() and public.can_see_notification(n.user_id, n.type)
  order by n.created_at desc
  limit 50;
$$;
grant execute on function public.get_my_notifications() to authenticated;

create or replace function public.mark_notifications_read(_ids uuid[] default null)
returns void language plpgsql security definer set search_path = public as $$
begin
  insert into public.notification_reads (user_id, notification_id)
  select auth.uid(), n.id from public.notifications n
  where n.expires_at > now() and public.can_see_notification(n.user_id, n.type)
    and (_ids is null or n.id = any(_ids))
    and not exists (select 1 from public.notification_reads r where r.user_id = auth.uid() and r.notification_id = n.id);
end $$;
grant execute on function public.mark_notifications_read(uuid[]) to authenticated;

-- Notify a webinar's host when someone registers (fires on the row insert done
-- inside register_for_webinar; re-registrations don't insert, so no dupes).
create or replace function public.notify_host_new_registration()
returns trigger language plpgsql security definer set search_path = public as $$
declare _host uuid; _title text;
begin
  begin
    select host_id, title into _host, _title from public.webinars where id = new.webinar_id;
    if _host is not null then
      insert into public.notifications (user_id, type, title, body, metadata, email_sent, email_sent_at)
      values (_host, 'registration', 'New registration',
        coalesce(new.name, new.email::text, 'Someone') || ' registered for "' || coalesce(_title, 'your webinar') || '"',
        jsonb_build_object('webinar_id', new.webinar_id, 'email', new.email), true, now());
    end if;
  exception when others then null;
  end;
  return new;
end $$;
drop trigger if exists on_registration_notify on public.registrations;
create trigger on_registration_notify
  after insert on public.registrations
  for each row execute function public.notify_host_new_registration();

-- Post a broadcast notification (to everyone) whenever an admin saves a new
-- banner message. email_sent=true so the admin emailer doesn't email it.
create or replace function public.update_app_config(
  _pro_price_naira integer default null,
  _referral_enabled boolean default null,
  _referral_threshold integer default null,
  _referral_reward_period text default null,
  _banner_enabled boolean default null,
  _banner_message text default null,
  _banner_variant text default null
) returns public.app_config
language plpgsql security definer set search_path = public as $$
declare _row public.app_config; _old_msg text;
begin
  if not public.has_role(auth.uid(), 'admin') then
    raise exception 'Not authorized' using errcode = 'P0001';
  end if;
  if _referral_reward_period is not null and _referral_reward_period not in ('week','month') then
    raise exception 'reward period must be week or month' using errcode = 'P0001';
  end if;
  if _banner_variant is not null and _banner_variant not in ('info','warning','success') then
    raise exception 'banner variant must be info, warning or success' using errcode = 'P0001';
  end if;

  select banner_message into _old_msg from public.app_config where id = true;

  update public.app_config set
    pro_price_naira        = coalesce(_pro_price_naira, pro_price_naira),
    referral_enabled       = coalesce(_referral_enabled, referral_enabled),
    referral_threshold     = coalesce(_referral_threshold, referral_threshold),
    referral_reward_period = coalesce(_referral_reward_period, referral_reward_period),
    banner_enabled         = coalesce(_banner_enabled, banner_enabled),
    banner_message         = coalesce(_banner_message, banner_message),
    banner_variant         = coalesce(_banner_variant, banner_variant),
    updated_at = now()
  where id = true
  returning * into _row;

  if _banner_message is not null and btrim(_banner_message) <> '' and _banner_message is distinct from _old_msg then
    insert into public.notifications (type, title, body, email_sent, email_sent_at)
    values ('broadcast', 'Announcement', btrim(_banner_message), true, now());
  end if;

  return _row;
end $$;
grant execute on function public.update_app_config(integer,boolean,integer,text,boolean,text,text) to authenticated;
