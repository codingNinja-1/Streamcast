-- Lock so a slow /tick run can't overlap the next minute's run.
-- Without it, two overlapping ticks could pop the same unsent email_jobs
-- (pop_due_email_jobs only locks rows for its own transaction) and send
-- duplicate emails. Idempotent: safe to re-run.

CREATE TABLE IF NOT EXISTS public.cron_locks (
  name text PRIMARY KEY,
  locked_until timestamptz NOT NULL
);

ALTER TABLE public.cron_locks ENABLE ROW LEVEL SECURITY;
-- (No policies — only the service role touches this table.)

-- Returns true if the caller now holds the lock, false if someone else does.
-- An expired lock (holder crashed / was killed) is taken over.
CREATE OR REPLACE FUNCTION public.try_acquire_cron_lock(_name text, _ttl_seconds int)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  got text;
BEGIN
  INSERT INTO public.cron_locks (name, locked_until)
  VALUES (_name, now() + make_interval(secs => _ttl_seconds))
  ON CONFLICT (name) DO UPDATE
    SET locked_until = EXCLUDED.locked_until
    WHERE public.cron_locks.locked_until < now()
  RETURNING name INTO got;
  RETURN got IS NOT NULL;
END;
$$;

CREATE OR REPLACE FUNCTION public.release_cron_lock(_name text)
RETURNS void
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  DELETE FROM public.cron_locks WHERE name = _name;
$$;

REVOKE EXECUTE ON FUNCTION public.try_acquire_cron_lock(text, int) FROM anon, authenticated, public;
REVOKE EXECUTE ON FUNCTION public.release_cron_lock(text) FROM anon, authenticated, public;
