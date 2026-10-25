-- Host replies to attendee comments: a reply points at the message it answers.
-- Replies are ordinary chat messages, so they replay in later showings right
-- after the comment they answer, and show live in any open room.

alter table public.chat_messages
  add column if not exists reply_to_id bigint references public.chat_messages(id) on delete set null;

create index if not exists chat_messages_reply_to_idx
  on public.chat_messages (reply_to_id) where reply_to_id is not null;

-- post_chat_message gains an optional _reply_to_id. Dropped and recreated
-- (not overloaded) so PostgREST never has two candidates for the same call.
drop function if exists public.post_chat_message(uuid, text, text, int, text);

create function public.post_chat_message(
  _webinar_id uuid,
  _display_name text,
  _body text,
  _video_offset_seconds int default null,
  _join_token text default null,
  _reply_to_id bigint default null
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

  if _uid is null then
    if _join_token is null or not exists (
      select 1 from public.registrations r
      where r.webinar_id = _webinar_id and r.join_token = _join_token
    ) then
      raise exception 'Not authorized to chat';
    end if;
  end if;

  -- Only the webinar's host replies, and only to a message in this webinar.
  if _reply_to_id is not null then
    if _uid is null or not exists (select 1 from public.webinars w where w.id = _webinar_id and w.host_id = _uid) then
      raise exception 'Only the host can reply to messages';
    end if;
    if not exists (select 1 from public.chat_messages c where c.id = _reply_to_id and c.webinar_id = _webinar_id) then
      raise exception 'Message not found';
    end if;
  end if;

  perform public.check_rate_limit(
    'chat:' || _webinar_id::text || ':' || coalesce(_uid::text, _join_token, 'anon'),
    10, interval '10 seconds'
  );

  insert into public.chat_messages (webinar_id, user_id, display_name, body, video_offset_seconds, reply_to_id)
  values (_webinar_id, _uid, _name, _msg, _video_offset_seconds, _reply_to_id)
  returning id into _new_id;
  return _new_id;
end;
$$;

revoke execute on function public.post_chat_message(uuid, text, text, int, text, bigint) from public;
grant execute on function public.post_chat_message(uuid, text, text, int, text, bigint) to anon, authenticated;
