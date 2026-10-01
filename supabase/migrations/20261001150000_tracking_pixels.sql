-- Ad tracking pixels.
-- 1) Hosts (Pro) attach their own Meta / TikTok pixel to a webinar; it loads on
--    that webinar's registration page, embed form, live room and replay.
-- 2) Convo's own marketing pixels live in app_config (admin-editable).
-- IDs are format-checked here because the client injects them into script URLs.

alter table public.webinars
  add column if not exists meta_pixel_id text,
  add column if not exists tiktok_pixel_id text;

do $$ begin
  alter table public.webinars
    add constraint webinars_meta_pixel_chk check (meta_pixel_id is null or meta_pixel_id ~ '^[0-9]{6,20}$');
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.webinars
    add constraint webinars_tiktok_pixel_chk check (tiktok_pixel_id is null or tiktok_pixel_id ~ '^[A-Z0-9]{10,40}$');
exception when duplicate_object then null; end $$;

-- Setting or changing a pixel requires Pro (clearing one is always allowed).
create or replace function public.enforce_pro_for_pixels()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if public.get_user_plan(new.host_id) <> 'pro' then
    raise exception 'Tracking pixels are a Pro feature. Upgrade to unlock.' using errcode = 'P0001';
  end if;
  return new;
end $$;

drop trigger if exists trg_pro_pixels_ins on public.webinars;
create trigger trg_pro_pixels_ins
  before insert on public.webinars
  for each row when (new.meta_pixel_id is not null or new.tiktok_pixel_id is not null)
  execute function public.enforce_pro_for_pixels();

drop trigger if exists trg_pro_pixels_upd on public.webinars;
create trigger trg_pro_pixels_upd
  before update on public.webinars
  for each row when (
    (new.meta_pixel_id is not null and new.meta_pixel_id is distinct from old.meta_pixel_id)
    or (new.tiktok_pixel_id is not null and new.tiktok_pixel_id is distinct from old.tiktok_pixel_id)
  )
  execute function public.enforce_pro_for_pixels();

-- Public pages read pixels through this, so a host whose Pro has lapsed stops
-- firing them without anyone having to clear the fields.
create or replace function public.get_webinar_pixels(_slug text)
returns table (meta_pixel_id text, tiktok_pixel_id text)
language sql stable security definer set search_path = public as $$
  select w.meta_pixel_id, w.tiktok_pixel_id
  from public.webinars w
  where w.slug = _slug
    and w.status <> 'draft'
    and public.get_user_plan(w.host_id) = 'pro'
$$;
grant execute on function public.get_webinar_pixels(text) to anon, authenticated;

-- Convo's own marketing pixels (homepage, signup, Pro purchase).
alter table public.app_config
  add column if not exists meta_pixel_id text not null default '',
  add column if not exists tiktok_pixel_id text not null default '';

create or replace function public.update_marketing_pixels(
  _meta_pixel_id text default null,
  _tiktok_pixel_id text default null
) returns public.app_config
language plpgsql security definer set search_path = public as $$
declare _row public.app_config;
begin
  if not public.has_role(auth.uid(), 'admin') then
    raise exception 'Not authorized' using errcode = 'P0001';
  end if;
  if _meta_pixel_id is not null and btrim(_meta_pixel_id) <> '' and btrim(_meta_pixel_id) !~ '^[0-9]{6,20}$' then
    raise exception 'Meta Pixel ID should be digits only' using errcode = 'P0001';
  end if;
  if _tiktok_pixel_id is not null and btrim(_tiktok_pixel_id) <> '' and upper(btrim(_tiktok_pixel_id)) !~ '^[A-Z0-9]{10,40}$' then
    raise exception 'TikTok Pixel ID should be letters and digits only' using errcode = 'P0001';
  end if;
  update public.app_config set
    meta_pixel_id   = coalesce(btrim(_meta_pixel_id), meta_pixel_id),
    tiktok_pixel_id = coalesce(upper(btrim(_tiktok_pixel_id)), tiktok_pixel_id),
    updated_at = now()
  where id = true
  returning * into _row;
  return _row;
end $$;
grant execute on function public.update_marketing_pixels(text, text) to authenticated;
