-- Fills mail_log with host and admin emails sent before it existed, rebuilt
-- from the records each emailer already keeps. Only emails that went out can
-- be rebuilt (failures weren't stored), so every row is ok = true except Convo
-- Bill, which kept its errors. Rows are marked mailbox = 'history'. Safe to
-- run more than once: a row already copied is skipped.
with history as (
  -- New-registration alerts: the tick emails each host everything since the
  -- last run as one email and stamps those notifications with the same
  -- email_sent_at. Notifications stamped at insert (gap under a second, the
  -- old trigger) or over 6 hours late (skipped as stale) were never emailed.
  select
    'registration_alert'::text as category,
    u.email::text as to_email,
    g.user_id,
    case
      when g.n = 1 then 'New registration' || coalesce(' for "' || w.title || '"', '')
      else g.n || ' new registrations' || coalesce(' for "' || w.title || '"', '')
    end as subject,
    true as ok,
    null::text as error,
    g.sent_at as created_at
  from (
    select
      n.user_id,
      n.email_sent_at as sent_at,
      count(*) as n,
      case when count(distinct n.metadata->>'webinar_id') = 1 then min(n.metadata->>'webinar_id') end as webinar_id
    from public.notifications n
    where n.type = 'registration'
      and n.user_id is not null
      and n.email_sent
      and n.email_sent_at is not null
      and n.email_sent_at - n.created_at between interval '1 second' and interval '6 hours'
    group by n.user_id, n.email_sent_at
  ) g
  join auth.users u on u.id = g.user_id
  left join public.webinars w on w.id::text = g.webinar_id

  union all

  -- Admin alerts (new signups, transfer payments): one email per admin.
  select
    'admin_alert', u.email::text, u.id,
    '🔔 Convo: ' || n.title,
    true, null, coalesce(n.email_sent_at, n.created_at)
  from public.notifications n
  cross join public.user_roles r
  join auth.users u on u.id = r.user_id
  where n.user_id is null
    and n.email_sent
    and n.type in ('new_user', 'payment')
    and r.role = 'admin'

  union all

  -- Pro by transfer: the renewal reminder and the "has ended" email each come
  -- with a matching personal notification.
  select
    'pro_billing', u.email::text, n.user_id,
    case n.title when 'Your Pro ends soon' then 'Your Convo Pro ends soon' else 'Your Convo Pro has ended' end,
    true, null, n.created_at
  from public.notifications n
  join auth.users u on u.id = n.user_id
  where n.type = 'payment'
    and n.title in ('Your Pro ends soon', 'Your Pro has ended')

  union all

  -- Follow-ups: nurture_sends keeps a row per email that went out (a failed
  -- send deletes its row so the tick tries again).
  select
    'follow_up', u.email::text, s.user_id,
    coalesce(t.subject, 'Follow-up email ' || s.step),
    true, null, s.sent_at
  from public.nurture_sends s
  join auth.users u on u.id = s.user_id
  left join public.nurture_templates t on t.step = s.step

  union all

  -- Convo Bill confirmation and password-reset emails, with their errors.
  select
    'bill', b.to_email, null::uuid,
    case b.kind when 'reset' then 'Reset your Convo Bill password' else 'Confirm your email to download your invoice' end,
    b.error is null, b.error, b.sent_at
  from public.bill_outbox b
  where b.sent_at is not null
)
insert into public.mail_log (category, to_email, user_id, subject, ok, error, mailbox, created_at)
select h.category, h.to_email, h.user_id, h.subject, h.ok, h.error, 'history', h.created_at
from history h
where h.to_email is not null
  and not exists (
    select 1 from public.mail_log m
    where m.mailbox = 'history'
      and m.category = h.category
      and m.to_email = h.to_email
      and m.created_at = h.created_at
  );
