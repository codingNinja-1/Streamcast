
REVOKE EXECUTE ON FUNCTION public.generate_webinar_occurrences(uuid) FROM anon, authenticated, public;
REVOKE EXECUTE ON FUNCTION public.start_due_occurrences() FROM anon, authenticated, public;
REVOKE EXECUTE ON FUNCTION public.end_finished_occurrences() FROM anon, authenticated, public;
REVOKE EXECUTE ON FUNCTION public.pop_due_email_jobs(int) FROM anon, authenticated, public;
REVOKE EXECUTE ON FUNCTION public.mark_email_job(uuid, boolean, text) FROM anon, authenticated, public;
REVOKE EXECUTE ON FUNCTION public.enqueue_registration_emails(uuid) FROM anon, authenticated, public;
