-- Lets the (anonymous) replay page check a registrant's join_token without
-- exposing the registrations table, which is host-readable only under RLS.
create or replace function public.validate_registration_token(_webinar_id uuid, _token text)
returns boolean
language sql stable security definer set search_path = public
as $$
  select exists (
    select 1 from public.registrations
    where webinar_id = _webinar_id and join_token = _token
  )
$$;

grant execute on function public.validate_registration_token(uuid, text) to anon, authenticated;
