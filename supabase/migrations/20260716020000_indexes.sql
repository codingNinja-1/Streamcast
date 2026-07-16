-- Performance: indexes for hot query paths the audit flagged as missing.

-- Ensure the replay-chat column exists (present in the live DB but never
-- captured in a repo migration — add defensively for fresh environments).
alter table public.chat_messages add column if not exists video_offset_seconds int;

-- Replay chat reveals messages by offset within a webinar.
create index if not exists idx_chat_webinar_offset
  on public.chat_messages(webinar_id, video_offset_seconds);

-- The dispatcher and admin views look up email jobs by registration.
create index if not exists idx_email_jobs_registration
  on public.email_jobs(registration_id);
