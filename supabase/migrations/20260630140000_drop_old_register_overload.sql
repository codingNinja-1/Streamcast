-- The 4-arg register_for_webinar(_webinar_id, _email, _name, _occurrence_id) was added
-- via CREATE OR REPLACE alongside the original 3-arg version instead of replacing it
-- (different parameter lists count as different overloads in Postgres). PostgREST then
-- can't disambiguate calls that omit _occurrence_id, since both signatures match —
-- causing every "Could not choose the best candidate function" registration failure.
DROP FUNCTION IF EXISTS public.register_for_webinar(uuid, citext, text);
