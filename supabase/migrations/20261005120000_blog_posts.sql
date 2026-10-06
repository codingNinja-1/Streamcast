-- Blog: admin-written posts shown at /blog. Body is Markdown.

create table if not exists public.blog_posts (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  title text not null,
  excerpt text not null default '',
  body text not null default '',
  cover_url text,
  status text not null default 'draft' check (status in ('draft','published')),
  published_at timestamptz,
  author_id uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists blog_posts_published_idx on public.blog_posts (published_at desc) where status = 'published';

alter table public.blog_posts enable row level security;
-- Anyone can read published posts; admins read and write everything.
drop policy if exists "blog public read" on public.blog_posts;
create policy "blog public read" on public.blog_posts for select
  using (status = 'published' or public.has_role(auth.uid(), 'admin'));
drop policy if exists "blog admin write" on public.blog_posts;
create policy "blog admin write" on public.blog_posts for all to authenticated
  using (public.has_role(auth.uid(), 'admin'))
  with check (public.has_role(auth.uid(), 'admin'));

-- Stamp updated_at, and published_at the first time a post goes live.
create or replace function public.blog_posts_touch()
returns trigger language plpgsql set search_path = public as $$
begin
  new.updated_at = now();
  if new.status = 'published' and new.published_at is null then
    new.published_at = now();
  end if;
  return new;
end $$;
drop trigger if exists blog_posts_touch on public.blog_posts;
create trigger blog_posts_touch before insert or update on public.blog_posts
  for each row execute function public.blog_posts_touch();

-- Public bucket for cover and inline images. Only admins upload or delete.
insert into storage.buckets (id, name, public) values ('blog', 'blog', true)
on conflict (id) do nothing;
drop policy if exists "blog images upload" on storage.objects;
create policy "blog images upload" on storage.objects for insert to authenticated
  with check (bucket_id = 'blog' and public.has_role(auth.uid(), 'admin'));
drop policy if exists "blog images delete" on storage.objects;
create policy "blog images delete" on storage.objects for delete to authenticated
  using (bucket_id = 'blog' and public.has_role(auth.uid(), 'admin'));
