
-- 1. Fix search_path on set_updated_at
create or replace function public.set_updated_at()
returns trigger
language plpgsql
security invoker
set search_path = public
as $$ begin new.updated_at = now(); return new; end; $$;

-- 2. Revoke public execute on SECURITY DEFINER functions
revoke execute on function public.has_role(uuid, public.app_role) from public, anon, authenticated;
grant execute on function public.has_role(uuid, public.app_role) to authenticated;

revoke execute on function public.handle_new_user() from public, anon, authenticated;
-- handle_new_user is only invoked by the trigger; no grants needed

-- 3. Replace overly permissive policies
drop policy if exists "anyone can post chat for non-draft webinar" on public.chat_messages;
create policy "post chat: auth user or valid registrant"
  on public.chat_messages for insert
  with check (
    exists (select 1 from public.webinars w where w.id = webinar_id and w.status <> 'draft')
    and (
      auth.uid() is not null
      or exists (
        select 1 from public.registrations r
        where r.webinar_id = chat_messages.webinar_id
          and (user_id is null or r.user_id = user_id)
      )
    )
  );

drop policy if exists "anyone can ask" on public.questions;
create policy "ask: auth user or registrant"
  on public.questions for insert
  with check (
    exists (select 1 from public.webinars w where w.id = webinar_id and w.status <> 'draft')
    and (
      auth.uid() is not null
      or registration_id is not null
    )
  );

drop policy if exists "anyone can vote" on public.poll_votes;
create policy "vote: requires registration"
  on public.poll_votes for insert
  with check (
    registration_id is not null
    and exists (
      select 1 from public.polls p
      where p.id = poll_id and p.opened_at is not null and p.closed_at is null
    )
  );

-- email_jobs has no policies — keep it admin-only via service role; nothing to add
