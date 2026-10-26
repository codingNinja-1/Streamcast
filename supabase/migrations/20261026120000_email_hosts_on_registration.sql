-- Hosts get an email when someone registers. The trigger used to store the
-- notification as already emailed (the notification emailer only wrote to
-- admins). Now it's left un-emailed and runRegistrationEmails sends it to the
-- webinar's host; the admin emailer skips personal notifications.
create or replace function public.notify_host_new_registration()
returns trigger language plpgsql security definer set search_path = public as $$
declare _host uuid; _title text;
begin
  begin
    select host_id, title into _host, _title from public.webinars where id = new.webinar_id;
    if _host is not null then
      insert into public.notifications (user_id, type, title, body, metadata, email_sent)
      values (_host, 'registration', 'New registration',
        coalesce(new.name, new.email::text, 'Someone') || ' registered for "' || coalesce(_title, 'your webinar') || '"',
        jsonb_build_object('webinar_id', new.webinar_id, 'email', new.email), false);
    end if;
  exception when others then null;
  end;
  return new;
end $$;

revoke execute on function public.notify_host_new_registration() from public, anon, authenticated;
