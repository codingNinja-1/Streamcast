-- Recurring (automated) webinars are a Pro feature. Grandfathered free hosts
-- keep their existing automated webinar, but must NOT be able to ADD a video to
-- it without upgrading. Block, at the DB, setting/changing a Mux asset or
-- YouTube URL on an automated webinar owned by a non-Pro host. Removing (setting
-- to null) is always allowed.

create or replace function public.enforce_pro_for_automated_video()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.is_automated
     and public.get_user_plan(new.host_id) <> 'pro'
     and (
       (new.mux_asset_id is not null and new.mux_asset_id is distinct from old.mux_asset_id)
       or (new.youtube_url is not null and new.youtube_url is distinct from old.youtube_url)
     ) then
    raise exception 'Adding a video to a recurring webinar is a Pro feature. Upgrade to unlock.'
      using errcode = 'P0001';
  end if;
  return new;
end $$;

drop trigger if exists trg_pro_automated_video on public.webinars;
create trigger trg_pro_automated_video
  before update on public.webinars
  for each row when (new.is_automated is true)
  execute function public.enforce_pro_for_automated_video();
