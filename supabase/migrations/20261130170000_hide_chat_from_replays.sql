-- Real attendee messages replay in every later showing at the minute they were
-- sent. Some shouldn't ("I don't have that 30k" right after the offer, test
-- messages). The host can hide one from replays; it isn't deleted.

alter table public.chat_messages
  add column if not exists hidden_from_replay boolean not null default false;

-- Only this flag can change, and only by the webinar's host or an admin, so a
-- host can't rewrite what attendees said.
create or replace function public.set_chat_hidden_from_replay(_message_id bigint, _hidden boolean)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.chat_messages m
    set hidden_from_replay = coalesce(_hidden, false)
    where m.id = _message_id
      and (
        public.has_role(auth.uid(), 'admin')
        or exists (select 1 from public.webinars w where w.id = m.webinar_id and w.host_id = auth.uid())
      );
  if not found then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
end;
$$;
revoke execute on function public.set_chat_hidden_from_replay(bigint, boolean) from public, anon;
grant execute on function public.set_chat_hidden_from_replay(bigint, boolean) to authenticated;
