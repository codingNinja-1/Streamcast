-- Recurring (automated) webinars are a Pro feature. Enforce at the DB level so
-- it can't be bypassed by hitting the API directly. Only blocks NEW automated
-- webinars and one-offs being switched to automated — existing automated
-- webinars owned by free users are grandfathered (edits still allowed).

create or replace function public.enforce_pro_for_automated()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.is_automated and public.get_user_plan(new.host_id) <> 'pro' then
    raise exception 'Recurring (automated) webinars are a Pro feature. Upgrade to unlock.'
      using errcode = 'P0001';
  end if;
  return new;
end $$;

drop trigger if exists trg_pro_automated_ins on public.webinars;
create trigger trg_pro_automated_ins
  before insert on public.webinars
  for each row when (new.is_automated is true)
  execute function public.enforce_pro_for_automated();

drop trigger if exists trg_pro_automated_upd on public.webinars;
create trigger trg_pro_automated_upd
  before update on public.webinars
  for each row when (new.is_automated is true and old.is_automated is distinct from true)
  execute function public.enforce_pro_for_automated();
