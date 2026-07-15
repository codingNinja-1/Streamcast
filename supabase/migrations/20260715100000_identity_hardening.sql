-- Identity hardening: stop users spoofing another user's id in chat, cap
-- chat field lengths server-side, and make plan lookups self-only.

-- 1. chat_messages: a signed-in user may only post as themselves (user_id =
--    auth.uid()); anonymous attendees still post with user_id NULL. Previously
--    any authed user could set an arbitrary user_id (impersonation).
drop policy if exists "post chat: auth user or valid registrant" on public.chat_messages;
create policy "post chat: auth user or valid registrant"
  on public.chat_messages for insert
  with check (
    exists (select 1 from public.webinars w where w.id = webinar_id and w.status <> 'draft')
    and (user_id is null or user_id = auth.uid())
    and (
      auth.uid() is not null
      or exists (
        select 1 from public.registrations r
        where r.webinar_id = chat_messages.webinar_id
      )
    )
  );

-- 2. Server-side length caps (client maxLength is not authoritative).
alter table public.chat_messages
  add constraint chat_messages_body_len check (char_length(body) <= 500) not valid;
alter table public.chat_messages
  add constraint chat_messages_name_len check (char_length(display_name) <= 60) not valid;

-- 3. Plan lookups become self-only for clients. get_user_plan(uuid) stays for
--    trusted server use (service role) but is revoked from anon/authenticated,
--    so nobody can enumerate another user's Pro/Free status.
revoke execute on function public.get_user_plan(uuid) from public, anon, authenticated;
grant execute on function public.get_user_plan(uuid) to service_role;

create or replace function public.get_current_user_plan()
returns text
language sql stable security definer set search_path = public
as $$
  select public.get_user_plan(auth.uid())
$$;

revoke execute on function public.get_current_user_plan() from public, anon;
grant execute on function public.get_current_user_plan() to authenticated;
