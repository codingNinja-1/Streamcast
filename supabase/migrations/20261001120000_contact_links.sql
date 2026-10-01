-- Contact links shown on the dashboard's Contact us page. Admin-editable;
-- empty values hide that channel.
alter table public.app_config
  add column if not exists contact_whatsapp text not null default '',
  add column if not exists contact_instagram text not null default 'everconvo',
  add column if not exists contact_tiktok text not null default 'everconvo',
  add column if not exists contact_x text not null default 'everconvo',
  add column if not exists contact_email text not null default 'hello@everconvo.com';

-- Separate from update_app_config so its signature stays unchanged.
create or replace function public.update_contact_links(
  _whatsapp text default null,
  _instagram text default null,
  _tiktok text default null,
  _x text default null,
  _email text default null
) returns public.app_config
language plpgsql security definer set search_path = public as $$
declare _row public.app_config;
begin
  if not public.has_role(auth.uid(), 'admin') then
    raise exception 'Not authorized' using errcode = 'P0001';
  end if;
  update public.app_config set
    contact_whatsapp  = coalesce(btrim(_whatsapp), contact_whatsapp),
    contact_instagram = coalesce(btrim(ltrim(btrim(_instagram), '@')), contact_instagram),
    contact_tiktok    = coalesce(btrim(ltrim(btrim(_tiktok), '@')), contact_tiktok),
    contact_x         = coalesce(btrim(ltrim(btrim(_x), '@')), contact_x),
    contact_email     = coalesce(btrim(_email), contact_email),
    updated_at = now()
  where id = true
  returning * into _row;
  return _row;
end $$;
grant execute on function public.update_contact_links(text, text, text, text, text) to authenticated;
