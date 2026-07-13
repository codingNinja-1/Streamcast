
create or replace function public.register_for_webinar(
  _webinar_id uuid,
  _email citext,
  _name text default null
) returns table(registration_id uuid, join_token text)
language plpgsql
security definer
set search_path = public
as $$
declare
  _w_status webinar_status;
  _existing_id uuid;
  _existing_token text;
  _new_id uuid;
  _new_token text;
begin
  select status into _w_status from public.webinars where id = _webinar_id;
  if _w_status is null then
    raise exception 'Webinar not found' using errcode = 'P0002';
  end if;
  if _w_status = 'draft' then
    raise exception 'Webinar is not open for registration' using errcode = 'P0001';
  end if;

  select id, join_token into _existing_id, _existing_token
  from public.registrations
  where webinar_id = _webinar_id and email = _email;

  if _existing_id is not null then
    registration_id := _existing_id;
    join_token := _existing_token;
    return next;
    return;
  end if;

  insert into public.registrations (webinar_id, email, name, user_id)
  values (_webinar_id, _email, _name, auth.uid())
  returning id, join_token into _new_id, _new_token;

  registration_id := _new_id;
  join_token := _new_token;
  return next;
end;
$$;

revoke all on function public.register_for_webinar(uuid, citext, text) from public;
grant execute on function public.register_for_webinar(uuid, citext, text) to anon, authenticated;
