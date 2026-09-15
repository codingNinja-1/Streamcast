-- Cache the Mux-generated transcript on the webinar so it can be harvested in
-- the background (from upload) and shown instantly on request, instead of
-- re-fetching from Mux each time and making the host wait.
alter table public.webinars
  add column if not exists transcript_cues jsonb,
  add column if not exists transcript_status text;  -- null | 'preparing' | 'ready' | 'errored'
