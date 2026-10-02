-- Where each registration came from (UTM tags, ad click IDs or the referring
-- site), so hosts can see which of their links and ads bring signups.
alter table public.registrations
  add column if not exists source text,
  add column if not exists utm_medium text,
  add column if not exists utm_campaign text,
  add column if not exists utm_content text;

-- Set by the registration page right after register_for_webinar, using the
-- join token it was just given. Kept separate so the registration RPC's
-- signature (and every existing caller) is untouched. First touch only.
create or replace function public.set_registration_source(
  _join_token text,
  _source text default null,
  _medium text default null,
  _campaign text default null,
  _content text default null
) returns void
language plpgsql security definer set search_path = public as $$
begin
  if _join_token is null or char_length(_join_token) < 8 then
    return;
  end if;
  update public.registrations set
    source       = left(nullif(btrim(_source), ''), 80),
    utm_medium   = left(nullif(btrim(_medium), ''), 80),
    utm_campaign = left(nullif(btrim(_campaign), ''), 120),
    utm_content  = left(nullif(btrim(_content), ''), 120)
  where join_token = _join_token and source is null;
end $$;
grant execute on function public.set_registration_source(text, text, text, text, text) to anon, authenticated;
