-- Support: a sub-admin for staff who follow up with users.
--
-- Support sees the admin Overview, the Users list (with WhatsApp links), the
-- list of webinars and email delivery, all read-only and served by server
-- functions with the service role. They get no row-level access to other
-- hosts' data, so they can't open anyone's webinar, and none of the admin
-- perks (has_role(..., 'admin') checks stay admin-only). Only an admin can
-- give or take the role.

alter type public.app_role add value if not exists 'support';

-- plpgsql so the new enum value is only used when this runs, not when it's
-- created in the same transaction as the alter type above.
create or replace function public.set_support_role(_user_id uuid, _on boolean)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.has_role(auth.uid(), 'admin') then
    raise exception 'Only admins can change roles' using errcode = 'P0001';
  end if;
  if _on then
    insert into public.user_roles (user_id, role) values (_user_id, 'support')
      on conflict (user_id, role) do nothing;
  else
    delete from public.user_roles where user_id = _user_id and role = 'support';
  end if;
end;
$$;

revoke execute on function public.set_support_role(uuid, boolean) from public, anon;
grant execute on function public.set_support_role(uuid, boolean) to authenticated;
