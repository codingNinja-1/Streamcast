-- Token-gated chat posting. The direct-insert RLS path can't authorize anon
-- attendees (they can't read registrations to prove they're registered), so
-- attendee chat was effectively blocked. This SECURITY DEFINER RPC authorizes
-- via the join_token, binds user_id server-side (callers can't spoof it), and
-- enforces length limits — serving identity + input-validation hardening in one.
create or replace function public.post_chat_message(
  _webinar_id uuid,
  _display_name text,
  _body text,
  _video_offset_seconds int default null,
  _join_token text default null
)
returns bigint
language plpgsql security definer set search_path = public
as $$
declare
  _uid uuid := auth.uid();
  _name text := btrim(_display_name);
  _msg text := btrim(_body);
  _new_id bigint;
begin
  if not exists (select 1 from public.webinars w where w.id = _webinar_id and w.status <> 'draft') then
    raise exception 'Webinar not open';
  end if;
  if _msg = '' or char_length(_msg) > 500 then
    raise exception 'Message must be 1-500 characters';
  end if;
  if _name = '' or char_length(_name) > 60 then
    raise exception 'Name must be 1-60 characters';
  end if;

  -- Authed users post as themselves; anon must present a valid join token.
  if _uid is null then
    if _join_token is null or not exists (
      select 1 from public.registrations r
      where r.webinar_id = _webinar_id and r.join_token = _join_token
    ) then
      raise exception 'Not authorized to chat';
    end if;
  end if;

  insert into public.chat_messages (webinar_id, user_id, display_name, body, video_offset_seconds)
  values (_webinar_id, _uid, _name, _msg, _video_offset_seconds)
  returning id into _new_id;
  return _new_id;
end;
$$;

revoke execute on function public.post_chat_message(uuid, text, text, int, text) from public;
grant execute on function public.post_chat_message(uuid, text, text, int, text) to anon, authenticated;
