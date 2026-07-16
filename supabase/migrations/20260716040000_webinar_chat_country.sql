-- Per-webinar audience country for AI simulated chat name generation.
-- Null / 'International mix' => a diverse global mix of names.
alter table public.webinars add column if not exists chat_country text;
