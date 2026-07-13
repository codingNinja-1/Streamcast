-- Extend email_templates into a full, editable sequence: each row is a step with
-- its own trigger point + offset, looped over by enqueue_registration_emails below.
CREATE TABLE IF NOT EXISTS public.email_templates (
  kind text PRIMARY KEY,
  subject text NOT NULL,
  body text NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.email_templates ADD COLUMN IF NOT EXISTS label text;
ALTER TABLE public.email_templates ADD COLUMN IF NOT EXISTS trigger text NOT NULL DEFAULT 'before_start';
ALTER TABLE public.email_templates ADD COLUMN IF NOT EXISTS offset_seconds integer NOT NULL DEFAULT 0;
ALTER TABLE public.email_templates ADD COLUMN IF NOT EXISTS enabled boolean NOT NULL DEFAULT true;
ALTER TABLE public.email_templates ADD COLUMN IF NOT EXISTS sort_order integer NOT NULL DEFAULT 0;
ALTER TABLE public.email_templates ADD COLUMN IF NOT EXISTS auto_enqueue boolean NOT NULL DEFAULT true;
ALTER TABLE public.email_templates ADD COLUMN IF NOT EXISTS is_locked boolean NOT NULL DEFAULT false;

DO $$ BEGIN
  ALTER TABLE public.email_templates
    ADD CONSTRAINT email_templates_trigger_check
    CHECK (trigger IN ('on_register', 'before_start', 'after_start', 'after_end'));
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

ALTER TABLE public.email_templates ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Authenticated users can view email templates" ON public.email_templates;
DROP POLICY IF EXISTS "Authenticated users can update email templates" ON public.email_templates;
DROP POLICY IF EXISTS "Authenticated users can insert email templates" ON public.email_templates;
DROP POLICY IF EXISTS "Authenticated users can delete email templates" ON public.email_templates;

CREATE POLICY "Authenticated users can view email templates"
  ON public.email_templates FOR SELECT TO authenticated USING (true);
CREATE POLICY "Authenticated users can update email templates"
  ON public.email_templates FOR UPDATE TO authenticated USING (true) WITH CHECK (true);
CREATE POLICY "Authenticated users can insert email templates"
  ON public.email_templates FOR INSERT TO authenticated WITH CHECK (true);
CREATE POLICY "Authenticated users can delete email templates"
  ON public.email_templates FOR DELETE TO authenticated USING (NOT is_locked);

CREATE OR REPLACE FUNCTION public.prevent_locked_template_delete()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.is_locked THEN
    RAISE EXCEPTION 'This step is built-in and cannot be deleted';
  END IF;
  RETURN OLD;
END;
$$;

DROP TRIGGER IF EXISTS trg_prevent_locked_template_delete ON public.email_templates;
CREATE TRIGGER trg_prevent_locked_template_delete
  BEFORE DELETE ON public.email_templates
  FOR EACH ROW EXECUTE FUNCTION public.prevent_locked_template_delete();

-- Seed (or backfill) the 5 built-in steps with their trigger/offset metadata.
INSERT INTO public.email_templates (kind, label, subject, body, trigger, offset_seconds, sort_order, auto_enqueue, is_locked) VALUES
  ('confirmation', 'Confirmation', 'You''re registered for "{{webinar_title}}"',
   E'You''re confirmed for {{webinar_title}}.\n\nWhen: {{when}} ({{duration_min}} minutes)\n\nWe''ll send you reminders 24 hours and 1 hour before it starts.',
   'on_register', 0, 0, true, true),
  ('reminder_24h', '24-hour reminder', 'Tomorrow: "{{webinar_title}}"',
   E'Just a reminder — {{webinar_title}} starts in about 24 hours on {{when}}.\n\nSave the link below so you can jump in quickly.',
   'before_start', 86400, 10, true, false),
  ('reminder_1h', '1-hour reminder', 'Starting in 1 hour: "{{webinar_title}}"',
   E'{{webinar_title}} starts in 1 hour.\n\nGet ready — your join link is below.',
   'before_start', 3600, 20, true, false),
  ('live_now', 'Live now', 'We''re live now: "{{webinar_title}}"',
   E'{{webinar_title}} is live right now!\n\nClick below to join.',
   'after_start', 0, 30, false, true),
  ('follow_up', 'Follow-up', 'Thanks for joining "{{webinar_title}}"',
   E'Thanks for being part of {{webinar_title}}.\n\nIf you missed it, we''ll share a replay soon.',
   'after_end', 0, 40, false, true)
ON CONFLICT (kind) DO UPDATE SET
  label = EXCLUDED.label,
  trigger = EXCLUDED.trigger,
  offset_seconds = EXCLUDED.offset_seconds,
  sort_order = EXCLUDED.sort_order,
  auto_enqueue = EXCLUDED.auto_enqueue,
  is_locked = EXCLUDED.is_locked;

-- Rewrite enqueue_registration_emails to loop over every enabled, auto-enqueued
-- step instead of three hardcoded inserts — this is what makes the sequence editable.
CREATE OR REPLACE FUNCTION public.enqueue_registration_emails(_registration_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  r RECORD;
  starts_at timestamptz;
  step RECORD;
  step_send_at timestamptz;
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

  FOR step IN
    SELECT * FROM public.email_templates
    WHERE enabled = true AND auto_enqueue = true
    ORDER BY sort_order
  LOOP
    step_send_at := CASE step.trigger
      WHEN 'on_register' THEN now()
      WHEN 'before_start' THEN starts_at - (step.offset_seconds || ' seconds')::interval
      WHEN 'after_start' THEN starts_at + (step.offset_seconds || ' seconds')::interval
      ELSE NULL
    END;

    IF step_send_at IS NOT NULL AND (step.trigger = 'on_register' OR step_send_at > now()) THEN
      INSERT INTO public.email_jobs (kind, registration_id, send_at, webinar_id, occurrence_id, to_email, to_name)
      VALUES (step.kind, r.id, step_send_at, r.webinar_id, r.occurrence_id, r.email::text, r.name);
    END IF;
  END LOOP;
END;
$$;
