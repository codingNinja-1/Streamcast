-- Attach an uploaded video to its webinar even if the uploader leaves the page.
--
-- The Room tab used to save a new Mux video to the webinar only when the
-- uploader's browser saw Mux finish processing. Switching tabs or closing the
-- page while a long video processed left it on Mux but never attached. Now the
-- upload is recorded here when it starts, and the tick attaches it once Mux
-- is done (runPendingVideoUploads in mux.functions.ts).
alter table public.webinars
  add column if not exists mux_pending_upload_id text;
