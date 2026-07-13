
-- 1. Webinars: recurrence support
ALTER TABLE public.webinars
  ADD COLUMN IF NOT EXISTS is_automated boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS recurrence jsonb,
  ADD COLUMN IF NOT EXISTS timezone text NOT NULL DEFAULT 'UTC';

-- 2. webinar_occurrences
CREATE TABLE IF NOT EXISTS public.webinar_occurrences (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  webinar_id uuid NOT NULL REFERENCES public.webinars(id) ON DELETE CASCADE,
  starts_at timestamptz NOT NULL,
  ends_at timestamptz NOT NULL,
  status text NOT NULL DEFAULT 'scheduled' CHECK (status IN ('scheduled','live','ended')),
  live_started_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (webinar_id, starts_at)
);
CREATE INDEX IF NOT EXISTS idx_occ_webinar ON public.webinar_occurrences(webinar_id);
CREATE INDEX IF NOT EXISTS idx_occ_starts ON public.webinar_occurrences(starts_at);

ALTER TABLE public.webinar_occurrences ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "view occurrences for non-draft" ON public.webinar_occurrences;
CREATE POLICY "view occurrences for non-draft"
ON public.webinar_occurrences FOR SELECT
USING (EXISTS (SELECT 1 FROM public.webinars w WHERE w.id = webinar_id AND (w.status <> 'draft' OR w.host_id = auth.uid())));

DROP POLICY IF EXISTS "host manages occurrences" ON public.webinar_occurrences;
CREATE POLICY "host manages occurrences"
ON public.webinar_occurrences FOR ALL
USING (EXISTS (SELECT 1 FROM public.webinars w WHERE w.id = webinar_id AND w.host_id = auth.uid()))
WITH CHECK (EXISTS (SELECT 1 FROM public.webinars w WHERE w.id = webinar_id AND w.host_id = auth.uid()));

-- 3. Registrations: occurrence link
ALTER TABLE public.registrations
  ADD COLUMN IF NOT EXISTS occurrence_id uuid REFERENCES public.webinar_occurrences(id) ON DELETE SET NULL;

-- Drop old uniqueness on (webinar_id, email) if any conflict; keep registrations open for multiple slots
-- (No prior unique constraint declared in schema, so nothing to drop.)
CREATE INDEX IF NOT EXISTS idx_reg_occurrence ON public.registrations(occurrence_id);

-- 4. email_jobs: extend
ALTER TABLE public.email_jobs
  ADD COLUMN IF NOT EXISTS webinar_id uuid,
  ADD COLUMN IF NOT EXISTS occurrence_id uuid,
  ADD COLUMN IF NOT EXISTS to_email text,
  ADD COLUMN IF NOT EXISTS to_name text,
  ADD COLUMN IF NOT EXISTS attempts int NOT NULL DEFAULT 0;

ALTER TABLE public.email_jobs ENABLE ROW LEVEL SECURITY;
-- (No policies — service role bypasses RLS; nothing else needs access.)

CREATE INDEX IF NOT EXISTS idx_email_jobs_due ON public.email_jobs(send_at) WHERE sent_at IS NULL;

-- 5. Generate occurrences for an automated webinar (next 14 days)
CREATE OR REPLACE FUNCTION public.generate_webinar_occurrences(_webinar_id uuid)
RETURNS int
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  w RECORD;
  rec_type text;
  tz text;
  d date;
  i int;
  t text;
  slot jsonb;
  starts_local timestamp;
  starts_at_tz timestamptz;
  inserted int := 0;
  horizon_days int := 14;
BEGIN
  SELECT * INTO w FROM public.webinars WHERE id = _webinar_id;
  IF w IS NULL OR NOT w.is_automated OR w.recurrence IS NULL THEN
    RETURN 0;
  END IF;
  tz := COALESCE(w.timezone, 'UTC');
  rec_type := w.recurrence->>'type';

  FOR i IN 0..horizon_days LOOP
    d := (now() AT TIME ZONE tz)::date + i;
    IF rec_type IN ('daily','multi') THEN
      FOR t IN SELECT jsonb_array_elements_text(w.recurrence->'times') LOOP
        starts_local := (d::text || ' ' || t || ':00')::timestamp;
        starts_at_tz := starts_local AT TIME ZONE tz;
        IF starts_at_tz > now() THEN
          INSERT INTO public.webinar_occurrences (webinar_id, starts_at, ends_at)
          VALUES (_webinar_id, starts_at_tz, starts_at_tz + (w.duration_min || ' minutes')::interval)
          ON CONFLICT (webinar_id, starts_at) DO NOTHING;
          GET DIAGNOSTICS inserted = ROW_COUNT;
        END IF;
      END LOOP;
    ELSIF rec_type = 'weekly' THEN
      FOR slot IN SELECT * FROM jsonb_array_elements(w.recurrence->'slots') LOOP
        IF (slot->>'dow')::int = EXTRACT(DOW FROM d)::int THEN
          starts_local := (d::text || ' ' || (slot->>'time') || ':00')::timestamp;
          starts_at_tz := starts_local AT TIME ZONE tz;
          IF starts_at_tz > now() THEN
            INSERT INTO public.webinar_occurrences (webinar_id, starts_at, ends_at)
            VALUES (_webinar_id, starts_at_tz, starts_at_tz + (w.duration_min || ' minutes')::interval)
            ON CONFLICT (webinar_id, starts_at) DO NOTHING;
          END IF;
        END IF;
      END LOOP;
    END IF;
  END LOOP;

  RETURN inserted;
END;
$$;

-- 6. Enqueue emails for a registration
CREATE OR REPLACE FUNCTION public.enqueue_registration_emails(_registration_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  r RECORD;
  starts_at timestamptz;
BEGIN
  SELECT reg.*, w.id AS w_id
  INTO r
  FROM public.registrations reg
  JOIN public.webinars w ON w.id = reg.webinar_id
  WHERE reg.id = _registration_id;
  IF r IS NULL THEN RETURN; END IF;

  IF r.occurrence_id IS NOT NULL THEN
    SELECT o.starts_at INTO starts_at FROM public.webinar_occurrences o WHERE o.id = r.occurrence_id;
  ELSE
    SELECT w.scheduled_at INTO starts_at FROM public.webinars w WHERE w.id = r.webinar_id;
  END IF;

  -- Confirmation: send immediately
  INSERT INTO public.email_jobs (kind, registration_id, send_at, webinar_id, occurrence_id, to_email, to_name)
  VALUES ('confirmation', r.id, now(), r.webinar_id, r.occurrence_id, r.email::text, r.name);

  -- 24h reminder
  IF starts_at - interval '24 hours' > now() THEN
    INSERT INTO public.email_jobs (kind, registration_id, send_at, webinar_id, occurrence_id, to_email, to_name)
    VALUES ('reminder_24h', r.id, starts_at - interval '24 hours', r.webinar_id, r.occurrence_id, r.email::text, r.name);
  END IF;

  -- 1h reminder
  IF starts_at - interval '1 hour' > now() THEN
    INSERT INTO public.email_jobs (kind, registration_id, send_at, webinar_id, occurrence_id, to_email, to_name)
    VALUES ('reminder_1h', r.id, starts_at - interval '1 hour', r.webinar_id, r.occurrence_id, r.email::text, r.name);
  END IF;
END;
$$;

-- 7. Updated register_for_webinar with occurrence support
CREATE OR REPLACE FUNCTION public.register_for_webinar(
  _webinar_id uuid,
  _email citext,
  _name text DEFAULT NULL,
  _occurrence_id uuid DEFAULT NULL
)
RETURNS TABLE(registration_id uuid, join_token text)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _w_status webinar_status;
  _existing_id uuid;
  _existing_token text;
  _new_id uuid;
  _new_token text;
BEGIN
  SELECT status INTO _w_status FROM public.webinars WHERE id = _webinar_id;
  IF _w_status IS NULL THEN
    RAISE EXCEPTION 'Webinar not found' USING errcode = 'P0002';
  END IF;
  IF _w_status = 'draft' THEN
    RAISE EXCEPTION 'Webinar is not open for registration' USING errcode = 'P0001';
  END IF;

  -- For automated webinars, occurrence is required
  IF _occurrence_id IS NOT NULL THEN
    SELECT r.id, r.join_token INTO _existing_id, _existing_token
    FROM public.registrations r
    WHERE r.webinar_id = _webinar_id AND r.email = _email AND r.occurrence_id = _occurrence_id;
  ELSE
    SELECT r.id, r.join_token INTO _existing_id, _existing_token
    FROM public.registrations r
    WHERE r.webinar_id = _webinar_id AND r.email = _email AND r.occurrence_id IS NULL;
  END IF;

  IF _existing_id IS NOT NULL THEN
    registration_id := _existing_id;
    join_token := _existing_token;
    RETURN NEXT;
    RETURN;
  END IF;

  INSERT INTO public.registrations (webinar_id, email, name, user_id, occurrence_id)
  VALUES (_webinar_id, _email, _name, auth.uid(), _occurrence_id)
  RETURNING registrations.id, registrations.join_token INTO _new_id, _new_token;

  PERFORM public.enqueue_registration_emails(_new_id);

  registration_id := _new_id;
  join_token := _new_token;
  RETURN NEXT;
END;
$$;

-- 8. Scheduler helpers
CREATE OR REPLACE FUNCTION public.start_due_occurrences()
RETURNS TABLE(occurrence_id uuid, webinar_id uuid)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  RETURN QUERY
  WITH due AS (
    UPDATE public.webinar_occurrences o
    SET status = 'live', live_started_at = now()
    WHERE o.status = 'scheduled' AND o.starts_at <= now() AND o.ends_at > now()
    RETURNING o.id, o.webinar_id, o.ends_at, o.starts_at
  ),
  marked AS (
    UPDATE public.webinars w
    SET status = 'live', live_started_at = COALESCE(w.live_started_at, now())
    FROM due
    WHERE w.id = due.webinar_id
    RETURNING w.id
  ),
  live_now_jobs AS (
    INSERT INTO public.email_jobs (kind, registration_id, send_at, webinar_id, occurrence_id, to_email, to_name)
    SELECT 'live_now', r.id, now(), r.webinar_id, r.occurrence_id, r.email::text, r.name
    FROM public.registrations r
    JOIN due ON due.id = r.occurrence_id
    RETURNING 1
  ),
  followup_jobs AS (
    INSERT INTO public.email_jobs (kind, registration_id, send_at, webinar_id, occurrence_id, to_email, to_name)
    SELECT 'follow_up', r.id, due.ends_at, r.webinar_id, r.occurrence_id, r.email::text, r.name
    FROM public.registrations r
    JOIN due ON due.id = r.occurrence_id
    RETURNING 1
  )
  SELECT due.id, due.webinar_id FROM due;
END;
$$;

CREATE OR REPLACE FUNCTION public.end_finished_occurrences()
RETURNS int
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  n int;
BEGIN
  WITH ended AS (
    UPDATE public.webinar_occurrences o
    SET status = 'ended'
    WHERE o.status = 'live' AND o.ends_at <= now()
    RETURNING o.id, o.webinar_id
  ),
  back_to_scheduled AS (
    UPDATE public.webinars w
    SET status = 'scheduled'
    WHERE w.is_automated = true AND w.id IN (SELECT webinar_id FROM ended)
      AND NOT EXISTS (
        SELECT 1 FROM public.webinar_occurrences o2
        WHERE o2.webinar_id = w.id AND o2.status = 'live'
      )
    RETURNING 1
  )
  SELECT count(*) INTO n FROM ended;
  RETURN COALESCE(n,0);
END;
$$;

-- 9. Pop due email jobs (used by dispatcher cron)
CREATE OR REPLACE FUNCTION public.pop_due_email_jobs(_limit int DEFAULT 25)
RETURNS TABLE (
  id uuid,
  kind text,
  to_email text,
  to_name text,
  webinar_id uuid,
  occurrence_id uuid,
  registration_id uuid
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  RETURN QUERY
  WITH picked AS (
    SELECT j.id FROM public.email_jobs j
    WHERE j.sent_at IS NULL AND j.send_at <= now() AND j.attempts < 5
    ORDER BY j.send_at ASC
    LIMIT _limit
    FOR UPDATE SKIP LOCKED
  ),
  bumped AS (
    UPDATE public.email_jobs j
    SET attempts = j.attempts + 1
    WHERE j.id IN (SELECT id FROM picked)
    RETURNING j.id, j.kind, j.to_email, j.to_name, j.webinar_id, j.occurrence_id, j.registration_id
  )
  SELECT * FROM bumped;
END;
$$;

CREATE OR REPLACE FUNCTION public.mark_email_job(_id uuid, _ok boolean, _error text DEFAULT NULL)
RETURNS void
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  UPDATE public.email_jobs
  SET sent_at = CASE WHEN _ok THEN now() ELSE sent_at END,
      error = CASE WHEN _ok THEN NULL ELSE _error END
  WHERE id = _id;
$$;
