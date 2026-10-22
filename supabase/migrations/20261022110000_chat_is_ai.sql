-- Mark AI-generated chat explicitly. Until now "AI" was inferred from
-- user_id IS NULL, but attendees without an account also post with no user
-- (post_chat_message), so replacing or clearing a webinar's AI chat deleted
-- real attendee messages too.
alter table public.chat_messages
  add column if not exists is_ai boolean not null default false;

-- Existing AI chat was saved in one insert per generation, so every row of a
-- batch shares its created_at; attendee posts arrive one at a time.
update public.chat_messages c
set is_ai = true
from (
  select webinar_id, created_at
  from public.chat_messages
  where user_id is null
  group by webinar_id, created_at
  having count(*) > 1
) b
where c.webinar_id = b.webinar_id and c.created_at = b.created_at and c.user_id is null and not c.is_ai;
