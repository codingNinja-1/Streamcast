-- Free-tier recordings auto-expire after 7 days. Excludes any recording
-- currently promoted as a webinar's live replay (promoteRecordingToReplay
-- sets webinars.mux_asset_id to match) so an active replay is never deleted
-- out from under a webinar.
create or replace function public.get_expired_free_recordings()
returns table(id uuid, mux_asset_id text, file_path text)
language sql stable security definer set search_path = public
as $$
  select r.id, r.mux_asset_id, r.file_path
  from public.recordings r
  join public.webinars w on w.id = r.webinar_id
  where r.created_at < now() - interval '7 days'
    and public.get_user_plan(w.host_id) = 'free'
    and not exists (
      select 1 from public.webinars w2
      where w2.mux_asset_id = r.mux_asset_id and r.mux_asset_id is not null
    )
$$;

grant execute on function public.get_expired_free_recordings() to service_role;
